// Service Worker v1.0.6 (Floating panel + Scheduled Presensi Reminder + Hybrid AI Generator)
// Reminder improvement: when a MagangHub PWA window is open, the OS reminder is posted
// from the PWA tab itself (Web Notification API). Clicking it navigates the PWA in-place
// to Riwayat and recreates its window in the foreground — on macOS the app window cannot
// be raised via chrome.windows (shim identity), so a replacement window is created instead.
import {
  getSettings,
  saveSettings,
  getCurriculum,
  saveCurriculum,
  getHistory,
  addHistory,
  saveLastGenerated,
  getReminderState,
  saveReminderState,
  resolveTopicForDate,
  getTodayISO
} from '../shared/storage.js';
import { generateMonevReport, rewriteMonevField, testAIConnection } from '../shared/generator.js';

const REMINDER_ALARM_NAME = 'monev-presensi-reminder';
const REMINDER_NOTIFICATION_ID = 'monev-presensi-notif';
const REMINDER_URL = 'https://monev.maganghub.kemnaker.go.id/dashboard/riwayat';
const MAGANGHUB_HOST_RE = /^https:\/\/([a-z0-9-]+\.)?maganghub\.kemnaker\.go\.id(\/|$)/i;

function parseTimeHHMM(timeStr) {
  const match = String(timeStr || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { hours: 16, minutes: 30 };
  const hours = Math.min(23, Math.max(0, Number(match[1])));
  const minutes = Math.min(59, Math.max(0, Number(match[2])));
  return { hours, minutes };
}

function isValidReminderDay(dateObj, daysMode) {
  if (daysMode === 'daily') return true;
  const dow = dateObj.getDay();
  return dow !== 0 && dow !== 6;
}

function computeNextReminderTimestamp(timeStr, daysMode, skipToday = false) {
  const { hours, minutes } = parseTimeHHMM(timeStr);
  const now = new Date();
  const candidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hours,
    minutes,
    0,
    0
  );

  if (skipToday || candidate.getTime() <= now.getTime() + 5000) {
    candidate.setDate(candidate.getDate() + 1);
  }

  let guard = 0;
  while (!isValidReminderDay(candidate, daysMode) && guard < 8) {
    candidate.setDate(candidate.getDate() + 1);
    guard += 1;
  }

  return candidate.getTime();
}

async function clearReminderBadge() {
  try {
    await chrome.action.setBadgeText({ text: '' });
  } catch {
    // Ignore badge API errors
  }
  await saveReminderState({ pendingBadge: false });
}

async function setReminderBadge() {
  try {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  } catch {
    // Ignore badge API errors
  }
  await saveReminderState({ pendingBadge: true });
}

async function openOrFocusRiwayatTab(senderTab = null) {
  // Navigate the originating tab in-place whenever the action comes from a
  // MagangHub tab (PWA app window or regular browser tab), so the user never
  // gets a duplicate Riwayat tab spawned next to the page they clicked from.
  if (senderTab?.id && MAGANGHUB_HOST_RE.test(senderTab.url || '')) {
    console.log('[monev] riwayat: in-place from sender tab', senderTab.url);
    const alreadyOnRiwayat = (senderTab.url || '').startsWith(REMINDER_URL);
    await chrome.tabs.update(
      senderTab.id,
      alreadyOnRiwayat ? { active: true } : { url: REMINDER_URL, active: true }
    );
    await clearReminderBadge();
    return;
  }

  // Find an existing Riwayat tab inside a normal browser window (avoiding hidden PWA shims)
  const normalWindows = await chrome.windows.getAll({
    populate: true,
    windowTypes: ['normal']
  });
  let existingNormalTab = null;
  for (const win of normalWindows) {
    const match = win.tabs?.find((t) => (t.url || '').startsWith(REMINDER_URL));
    if (match) {
      existingNormalTab = match;
      break;
    }
  }

  if (existingNormalTab?.id) {
    console.log('[monev] riwayat: focusing existing browser tab', existingNormalTab.id);
    try {
      await chrome.windows.update(existingNormalTab.windowId, { focused: true });
    } catch {
      // Ignore if window cannot be focused
    }
    await chrome.tabs.update(existingNormalTab.id, { active: true });
  } else {
    // No browser tab hosts the Riwayat page yet. Prefer navigating an open
    // MagangHub PWA (app) window in-place instead of spawning a new tab
    // inside Brave Browser.app.
    if (await focusMagangHubAppWindow()) {
      await clearReminderBadge();
      return;
    }

    console.log('[monev] riwayat: no PWA window, spawning new browser tab');
    const targetWindow = normalWindows.find((w) => w.focused) || normalWindows[0];
    if (targetWindow?.id) {
      try {
        await chrome.windows.update(targetWindow.id, { focused: true });
      } catch {
        // Ignore if window cannot be focused
      }
      await chrome.tabs.create({
        windowId: targetWindow.id,
        url: REMINDER_URL,
        active: true
      });
    } else {
      await chrome.tabs.create({ url: REMINDER_URL, active: true });
    }
  }

  await clearReminderBadge();
}

/**
 * Finds an open MagangHub PWA window (windowTypes 'app'), preferring the focused one.
 * Returns { window, tab } or null when no app window is showing MagangHub.
 */
async function findMagangHubAppWindow() {
  let appWindows;
  try {
    appWindows = await chrome.windows.getAll({ populate: true, windowTypes: ['app'] });
  } catch {
    return null;
  }

  let fallback = null;
  for (const win of appWindows) {
    const tab =
      win.tabs?.find((t) => t.active && MAGANGHUB_HOST_RE.test(t.url || '')) ||
      win.tabs?.find((t) => MAGANGHUB_HOST_RE.test(t.url || ''));
    if (!tab?.id) continue;
    if (win.focused) {
      return { window: win, tab };
    }
    if (!fallback) {
      fallback = { window: win, tab };
    }
  }
  return fallback;
}

/**
 * Navigates an open MagangHub PWA window in-place to the Riwayat page and tries
 * to raise it. Returns true when the PWA window absorbed the navigation, so
 * callers can skip spawning a duplicate browser tab.
 */
async function focusMagangHubAppWindow() {
  const target = await findMagangHubAppWindow();
  if (!target) {
    console.log('[monev] no MagangHub app window open');
    return false;
  }

  try {
    if (target.window.state === 'minimized') {
      await chrome.windows.update(target.window.id, { state: 'normal' });
    }
  } catch {
    // Continue even if the window cannot be restored
  }

  const alreadyOnRiwayat = (target.tab.url || '').startsWith(REMINDER_URL);
  try {
    await chrome.tabs.update(
      target.tab.id,
      alreadyOnRiwayat ? { active: true } : { url: REMINDER_URL, active: true }
    );
  } catch (err) {
    console.log('[monev] app window tab update failed:', err?.message);
    return false;
  }

  const raised = await raiseOrRecreateAppWindow(target.window.id);
  console.log('[monev] PWA window navigated to Riwayat, raised =', raised);
  return true;
}

function isMacPlatform() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const platform = nav?.platform || nav?.userAgentData?.platform || '';
  const userAgent = nav?.userAgent || '';
  return /mac/i.test(platform) || /mac os x/i.test(userAgent);
}

/**
 * Escalating raise for (PWA) windows:
 * - Windows/Linux: direct focus → minimize/restore cycle → Dock attention
 *   bounce → (if still failing) close and recreate the app window.
 * - macOS: app windows live under their own app identity (Brave Browser
 *   Apps shim). Neither windows.update({focused}) nor page-level window.focus()
 *   can activate that app, and the windows API keeps reporting focused:true
 *   regardless — so every check below would "pass" while nothing visibly
 *   changes. Recreate the app window up front instead: a freshly created app
 *   window reliably opens in the foreground.
 * Returns true when the window ended up in the foreground.
 */
async function raiseOrRecreateAppWindow(winId, url = REMINDER_URL) {
  if (isMacPlatform()) {
    return recreateAppWindow(winId, url);
  }

  const settled = await raiseWindow(winId);
  if (settled) return true;
  return recreateAppWindow(winId, url);
}

/**
 * Creates a replacement window (force-navigated to `url` because
 * windows.create may open it with the PWA's start URL or empty), then closes
 * the stale window. The create runs before the remove so a failed create
 * never loses the original window.
 *
 * Note: windows.create only accepts type 'normal' | 'popup' | 'panel' — the
 * 'app' type is read-only (reported by getAll) and cannot be created, so
 * 'popup' (the closest app-like creatable type) is used here.
 */
async function recreateAppWindow(winId, url) {
  try {
    const newWin = await chrome.windows.create({ type: 'popup', url, focused: true });
    const newTab = newWin?.tabs?.find((t) => t.active) || newWin?.tabs?.[0];
    if (newTab?.id) {
      await chrome.tabs.update(newTab.id, { url });
    }
    await chrome.windows.remove(winId);
    console.log('[monev] app window recreated', {
      newWindowId: newWin?.id,
      newType: newWin?.type,
      newWidth: newWin?.width,
      newHeight: newWin?.height
    });
    return true;
  } catch (err) {
    console.log('[monev] app window recreate failed:', err?.message);
    return false;
  }
}

async function isWindowFocused(winId) {
  try {
    const win = await chrome.windows.get(winId);
    return Boolean(win.focused);
  } catch {
    return false;
  }
}

/**
 * Direct focus, then a minimize/restore cycle, then a Dock attention bounce.
 * Returns true as soon as the window reports focused.
 */
async function raiseWindow(winId) {
  // macOS app activation after a notification click can lag; give it time
  // before each verification so we don't escalate (or recreate) too eagerly.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

  try {
    await chrome.windows.update(winId, { focused: true });
  } catch {
    // Ignore and verify below
  }
  await settle();
  if (await isWindowFocused(winId)) return true;

  try {
    await chrome.windows.update(winId, { state: 'minimized' });
    await settle();
    await chrome.windows.update(winId, { state: 'normal', focused: true });
    await settle();
  } catch {
    // Ignore and verify below
  }
  if (await isWindowFocused(winId)) return true;

  try {
    await chrome.windows.update(winId, { drawAttention: true });
  } catch {
    // Ignore
  }
  return false;
}

async function showSystemReminderNotification() {
  const permissionLevel = await new Promise((resolve) => {
    chrome.notifications.getPermissionLevel((level) => resolve(level || 'granted'));
  });

  if (permissionLevel === 'denied') {
    throw new Error(
      'Izin notifikasi ekstensi sedang diblokir di Brave. Aktifkan notifikasi Brave terlebih dahulu.'
    );
  }

  const notifId = `${REMINDER_NOTIFICATION_ID}-${Date.now()}`;
  return new Promise((resolve, reject) => {
    chrome.notifications.create(
      notifId,
      {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
        title: 'Pengingat Presensi Monev MagangHub',
        message: 'Waktunya cek presensi & isi laporan harian. Klik untuk membuka halaman Riwayat.'
      },
      (createdId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(createdId || notifId);
      }
    );
  });
}

// ---------------------------------------------------------------------------
// PWA-attributed reminder notification
//
// chrome.notifications (posted by the service worker) always belongs to the
// browser app, so on macOS clicking it activates "Brave Browser.app" and
// focuses a normal browser window — even while a MagangHub PWA window is open.
// Posting the reminder as a Web Notification from inside the PWA tab instead
// keeps the click handling in the PWA context: its onclick handler navigates
// the PWA in-place to Riwayat and asks the service worker to bring the window
// forward. Raising an app window via chrome.windows does not work reliably on
// macOS (the window lives under the PWA app shim's identity), so the service
// worker recreates the window — a replacement window always opens in front.
// ---------------------------------------------------------------------------

let cachedReminderIconDataUrl = null;

/**
 * icon-48.png as a data URL so the Web Notification icon always resolves from
 * the page context (memoized; the SW re-computes it after restarts).
 */
async function getReminderIconDataUrl() {
  if (cachedReminderIconDataUrl) return cachedReminderIconDataUrl;

  const fallbackUrl = chrome.runtime.getURL('icons/icon-48.png');
  try {
    const response = await fetch(fallbackUrl);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    cachedReminderIconDataUrl = `data:image/png;base64,${btoa(binary)}`;
    return cachedReminderIconDataUrl;
  } catch {
    return fallbackUrl;
  }
}

/**
 * Injected into the PWA tab (isolated world): ensures the MagangHub origin has
 * notification permission, then posts the reminder as a Web Notification owned
 * by the PWA window. Resolves { ok, reason } so the service worker can fall
 * back to chrome.notifications when the PWA path is unavailable.
 */
function pwaReminderNotification(opts) {
  return new Promise((resolve) => {
    try {
      if (typeof Notification === 'undefined') {
        resolve({ ok: false, reason: 'unsupported' });
        return;
      }

      const show = () => {
        const notif = new Notification(opts.title, {
          body: opts.message,
          icon: opts.iconUrl,
          tag: 'monev-presensi-reminder'
        });

        notif.onclick = () => {
          // User activation from the notification click: raise this window.
          try {
            window.focus();
          } catch {
            // Ignore if the window cannot be raised
          }

          // Ask the service worker to raise this window (macOS often needs the
          // extra windows.update attempts) and clear the pending badge.
          try {
            chrome.runtime
              .sendMessage({ type: 'PWA_NOTIFICATION_CLICKED' })
              .catch(() => {});
          } catch {
            // Ignore messaging errors (SW may be restarting)
          }

          // Navigate in-place inside the PWA unless Riwayat is already shown.
          const targetPath = new URL(opts.riwayatUrl).pathname;
          if (!window.location.pathname.startsWith(targetPath)) {
            window.location.assign(opts.riwayatUrl);
          }
        };

        // onshow confirms the notification actually rendered. If the OS
        // suppresses it (e.g., per-app notification settings on macOS),
        // report not-shown so the service worker falls back to
        // chrome.notifications instead of silently delivering nothing.
        let shown = false;
        notif.onshow = () => {
          shown = true;
        };
        setTimeout(() => {
          resolve({ ok: shown, reason: shown ? null : 'not-shown' });
        }, 1500);
      };

      if (Notification.permission === 'granted') {
        show();
        return;
      }
      if (Notification.permission === 'denied') {
        resolve({ ok: false, reason: 'denied' });
        return;
      }

      // Permission not decided yet: ask once (raced against a short timeout so
      // the reminder still fires when the prompt is ignored).
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, reason: 'permission-pending' });
        }
      }, 8000);

      Notification.requestPermission()
        .then((perm) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (perm === 'granted') {
            show();
          } else {
            resolve({ ok: false, reason: perm || 'default' });
          }
        })
        .catch(() => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ ok: false, reason: 'permission-prompt-failed' });
        });
    } catch (err) {
      resolve({ ok: false, reason: err?.message || 'error' });
    }
  });
}

/**
 * Injected into any MagangHub tab: silently pre-requests Web Notification
 * permission so the first scheduled reminder can use the PWA-attributed path.
 */
function pwaRequestNotificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.requestPermission().catch(() => 'default');
}

/**
 * Attempts to deliver the OS reminder from the open MagangHub PWA window.
 * Returns the injected script's outcome { ok, reason } so the service worker
 * can log it and fall back to chrome.notifications when unavailable.
 */
async function showPwaAttributedNotification(tabId) {
  try {
    const iconUrl = await getReminderIconDataUrl();
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: pwaReminderNotification,
      args: [
        {
          title: 'Pengingat Presensi Monev MagangHub',
          message:
            'Waktunya cek presensi & isi laporan harian. Klik untuk membuka halaman Riwayat.',
          iconUrl,
          riwayatUrl: REMINDER_URL
        }
      ]
    });
    const outcome = results?.[0]?.result || { ok: false, reason: 'no-result' };
    console.log('[monev] PWA notification outcome:', outcome);
    return outcome;
  } catch (err) {
    console.log('[monev] PWA notification inject failed:', err?.message);
    return { ok: false, reason: err?.message || 'inject-failed' };
  }
}

/**
 * Best-effort: when the user saves reminder settings, request Web Notification
 * permission on an open MagangHub tab so the PWA-attributed path works from
 * the very first alarm. Fire-and-forget.
 */
function prewarmPwaNotificationPermission(settings) {
  if (!settings?.reminderEnabled) return;
  const channel = settings.reminderChannel || 'both';
  if (channel !== 'system' && channel !== 'both') return;

  (async () => {
    try {
      let tabId = null;
      const appTarget = await findMagangHubAppWindow();
      if (appTarget) {
        tabId = appTarget.tab.id;
      } else {
        const windows = await chrome.windows.getAll({ populate: true });
        for (const win of windows) {
          const tab = win.tabs?.find((t) => MAGANGHUB_HOST_RE.test(t.url || ''));
          if (tab?.id) {
            tabId = tab.id;
            break;
          }
        }
      }
      if (!tabId) return;

      await chrome.scripting.executeScript({
        target: { tabId },
        func: pwaRequestNotificationPermission
      });
    } catch {
      // Best-effort only
    }
  })();
}

async function showFloatingReminderToast({ openTabOnRestrictedFallback = true } = {}) {
  await setReminderBadge();

  try {
    const windows = await chrome.windows.getAll({
      populate: true,
      windowTypes: ['normal', 'app']
    });
    const targetWindow = windows.find((w) => w.focused) || windows[0];
    const activeTab = targetWindow?.tabs?.find((t) => t.active);

    if (activeTab?.id && /^https?:\/\//i.test(activeTab.url || '')) {
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content/reminder-toast.js']
      });
      return { delivered: 'in-tab' };
    }
  } catch {
    // Active tab is restricted or host permission was not granted
  }

  if (openTabOnRestrictedFallback) {
    await openOrFocusRiwayatTab();
    return { delivered: 'fallback-tab' };
  }

  return { delivered: 'skipped-restricted' };
}

async function syncReminderAlarm(settings, { allowTodayIfFuture = false } = {}) {
  await chrome.alarms.clear(REMINDER_ALARM_NAME);

  if (!settings.reminderEnabled) {
    await clearReminderBadge();
    return { scheduled: false, nextAt: null };
  }

  const state = await getReminderState();
  const today = getTodayISO();
  let skipToday = state.lastTriggeredDate === today;

  if (allowTodayIfFuture && skipToday) {
    const { hours, minutes } = parseTimeHHMM(settings.reminderTime);
    const todayTarget = new Date();
    todayTarget.setHours(hours, minutes, 0, 0);
    if (todayTarget.getTime() > Date.now() + 5000) {
      await saveReminderState({ lastTriggeredDate: '' });
      skipToday = false;
    }
  }

  const when = computeNextReminderTimestamp(
    settings.reminderTime,
    settings.reminderDays,
    skipToday
  );
  await chrome.alarms.create(REMINDER_ALARM_NAME, { when });
  return { scheduled: true, nextAt: when };
}

async function triggerPresensiReminder(settings, { isTest = false } = {}) {
  const channel = settings.reminderChannel || 'both';

  if (!isTest) {
    if (!settings.reminderEnabled) return { channel, delivered: 'disabled' };
    const now = new Date();
    if (!isValidReminderDay(now, settings.reminderDays)) {
      await syncReminderAlarm(settings);
      return { channel, delivered: 'skipped-day' };
    }

    const today = getTodayISO();
    const state = await getReminderState();
    if (state.lastTriggeredDate === today) {
      await syncReminderAlarm(settings);
      return { channel, delivered: 'already-triggered' };
    }

    await saveReminderState({ lastTriggeredDate: today });
  }

  let tabResult = null;
  let systemSent = false;
  let systemDeliveredViaPwa = false;

  const wantsSystemNotification = channel === 'system' || channel === 'both';
  if (wantsSystemNotification) {
    // Preferred path: post the OS reminder from inside the MagangHub PWA window
    // so the click is attributed to the PWA app (macOS) instead of spawning a
    // plain browser tab. Falls back to chrome.notifications below.
    const appTarget = await findMagangHubAppWindow();
    let pwaOutcome = null;
    if (appTarget) {
      if (appTarget.window.state === 'minimized') {
        try {
          await chrome.windows.update(appTarget.window.id, { state: 'normal' });
        } catch {
          // Continue even if the window cannot be restored
        }
      }
      pwaOutcome = await showPwaAttributedNotification(appTarget.tab.id);
    }
    systemDeliveredViaPwa = Boolean(pwaOutcome?.ok);
    console.log('[monev] reminder trigger', {
      channel,
      appWindow: appTarget
        ? {
            id: appTarget.window.id,
            type: appTarget.window.type,
            state: appTarget.window.state,
            focused: appTarget.window.focused,
            tabUrl: appTarget.tab.url
          }
        : null,
      pwaOutcome
    });
  }

  if (channel === 'system') {
    await setReminderBadge();
    if (!systemDeliveredViaPwa) {
      await showSystemReminderNotification();
    }
    systemSent = true;
  } else if (channel === 'both') {
    if (!systemDeliveredViaPwa) {
      await showSystemReminderNotification();
    }
    systemSent = true;
    tabResult = await showFloatingReminderToast({
      openTabOnRestrictedFallback: false
    });
  } else {
    tabResult = await showFloatingReminderToast({
      openTabOnRestrictedFallback: true
    });
  }

  if (!isTest) {
    await syncReminderAlarm(settings);
  }
  return {
    channel,
    delivered: tabResult?.delivered || (systemSent ? 'system' : ''),
    systemSent,
    pwaDelivered: systemDeliveredViaPwa
  };
}

async function checkMissedReminderOnStartup() {
  const settings = await getSettings();
  if (!settings.reminderEnabled) {
    await syncReminderAlarm(settings);
    return;
  }

  const now = new Date();
  const today = getTodayISO();
  const state = await getReminderState();

  if (isValidReminderDay(now, settings.reminderDays) && state.lastTriggeredDate !== today) {
    const { hours, minutes } = parseTimeHHMM(settings.reminderTime);
    const scheduledToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hours,
      minutes,
      0,
      0
    );

    if (now.getTime() >= scheduledToday.getTime()) {
      await triggerPresensiReminder(settings);
      return;
    }
  }

  await syncReminderAlarm(settings);
}

async function reconnectMagangHubTabs() {
  const tabs = await chrome.tabs.query({ url: 'https://*.maganghub.kemnaker.go.id/*' });
  await Promise.allSettled(tabs.filter((tab) => tab.id != null).map(async (tab) => {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_STATUS' });
      if (response?.ok) return;
    } catch {
      // Content script is unavailable after an extension reload.
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => { window.__monevMagangHubInjected = null; }
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/content.js']
    });
  }));
}

// Top-level lifecycle listeners
chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  const saved = await saveSettings(settings);
  await Promise.all([syncReminderAlarm(saved), reconnectMagangHubTabs().catch(() => {})]);
});

chrome.runtime.onStartup.addListener(async () => {
  await checkMissedReminderOnStartup();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm?.name !== REMINDER_ALARM_NAME) return;
  const settings = await getSettings();
  await triggerPresensiReminder(settings);
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (!notificationId?.startsWith(REMINDER_NOTIFICATION_ID)) return;
  console.log('[monev] chrome notification clicked → opening Riwayat');
  await openOrFocusRiwayatTab(null);
  try {
    await chrome.notifications.clear(notificationId);
  } catch {
    // Ignore if already dismissed by OS
  }
});

// Auto pre-warm: ask for Web Notification permission the first time a MagangHub
// tab loads (while reminders are enabled) so the PWA-attributed reminder path
// is available without the user having to save settings first.
const permissionAskedTabs = new Set();

async function ensureSiteNotificationPermission(tab) {
  if (!tab?.id || permissionAskedTabs.has(tab.id)) return;
  if (!MAGANGHUB_HOST_RE.test(tab.url || '')) return;
  permissionAskedTabs.add(tab.id);

  try {
    const settings = await getSettings();
    if (!settings.reminderEnabled) return; // Don't prompt before reminder setup
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pwaRequestNotificationPermission
    });
  } catch {
    // Best-effort only
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  ensureSiteNotificationPermission(tab);
});

chrome.tabs.onCreated.addListener((tab) => {
  ensureSiteNotificationPermission(tab);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  permissionAskedTabs.delete(tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  if (!tab?.url?.startsWith(REMINDER_URL)) return;
  const state = await getReminderState();
  if (state.pendingBadge) {
    await clearReminderBadge();
  }
});

// Toggle rounded floating panel on the active tab when clicking the extension icon.
// Falls back to a standalone popup window on restricted browser pages (chrome://, brave://, etc.).
chrome.action.onClicked.addListener(async (tab) => {
  if (tab?.id) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/floating-panel.js']
      });
      return;
    } catch {
      // Restricted page (e.g., brave://, chrome://, Chrome Web Store) — open fallback window
    }
  }

  await chrome.windows.create({
    url: chrome.runtime.getURL('popup/popup.html?standalone=1'),
    type: 'popup',
    width: 416,
    height: 640
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_FULL_STATE': {
          const [settings, curriculum, history] = await Promise.all([
            getSettings(),
            getCurriculum(),
            getHistory()
          ]);
          const date = message.date || getTodayISO();
          const resolved = resolveTopicForDate(curriculum, settings.startDate, date);
          sendResponse({
            ok: true,
            settings,
            curriculum,
            historyCount: history.length,
            resolved,
            date
          });
          break;
        }

        case 'GENERATE_REPORT': {
          const [settings, curriculum, history] = await Promise.all([
            getSettings(),
            getCurriculum(),
            getHistory()
          ]);

          const date = message.date || getTodayISO();
          const resolved = resolveTopicForDate(curriculum, settings.startDate, date);
          let topicItem = null;
          const dayNumber = resolved.dayNumber;

          if (message.topicId && curriculum.length > 0) {
            const idx = curriculum.findIndex((c) => c.id === message.topicId);
            if (idx >= 0) {
              topicItem = curriculum[idx];
            }
          }

          if (!topicItem && message.customTopic) {
            topicItem = {
              id: 'custom',
              label: 'Topik Kustom',
              topic: message.customTopic,
              details: ''
            };
          }

          if (!topicItem) {
            topicItem = resolved.item;
          }

          const report = await generateMonevReport({
            settings,
            topicItem,
            date,
            dayNumber,
            variation: Number(message.variation) || 0,
            userNote: message.userNote || '',
            history
          });

          const payload = {
            ...report,
            date,
            dayNumber,
            topicId: topicItem?.id || '',
            topicLabel: topicItem?.label || ''
          };

          await Promise.all([
            addHistory({
              date,
              topic: report.topicUsed,
              uraian: report.uraian,
              pembelajaran: report.pembelajaran,
              kendala: report.kendala,
              engine: report.engine
            }),
            saveLastGenerated(payload)
          ]);

          sendResponse({ ok: true, report: payload });
          break;
        }

        case 'REWRITE_FIELD': {
          const [settings, curriculum] = await Promise.all([getSettings(), getCurriculum()]);
          const date = message.date || getTodayISO();
          const topicItem = curriculum.find((item) => item.id === message.topicId) ||
            resolveTopicForDate(curriculum, settings.startDate, date).item;
          const text = await rewriteMonevField({
            settings,
            topicItem,
            date,
            field: message.field,
            action: message.action,
            text: message.text,
            maxLength: message.maxLength
          });
          sendResponse({ ok: true, text });
          break;
        }

        case 'SAVE_CURRICULUM': {
          const incoming = Array.isArray(message.items) ? message.items : [];
          let finalItems = incoming;

          if (message.merge) {
            const existing = await getCurriculum();
            const existingKeys = new Set(
              existing.map((e) => e.topic.toLowerCase().trim())
            );
            const additions = incoming.filter(
              (item) => item.topic && !existingKeys.has(item.topic.toLowerCase().trim())
            );
            finalItems = [...existing, ...additions];
          }

          const saved = await saveCurriculum(finalItems);
          sendResponse({ ok: true, curriculum: saved });
          break;
        }

        case 'SAVE_SETTINGS': {
          const saved = await saveSettings(message.settings || {});
          const reminderSchedule = await syncReminderAlarm(saved, {
            allowTodayIfFuture: true
          });
          prewarmPwaNotificationPermission(saved);
          sendResponse({ ok: true, settings: saved, reminderSchedule });
          break;
        }

        case 'GET_REMINDER_STATUS': {
          const [settings, state, alarm] = await Promise.all([
            getSettings(),
            getReminderState(),
            chrome.alarms.get(REMINDER_ALARM_NAME)
          ]);
          let nextAt = alarm?.scheduledTime || null;
          if (settings.reminderEnabled && !nextAt) {
            const synced = await syncReminderAlarm(settings);
            nextAt = synced.nextAt;
          }
          sendResponse({
            ok: true,
            enabled: Boolean(settings.reminderEnabled),
            nextAt,
            pendingBadge: Boolean(state.pendingBadge)
          });
          break;
        }

        case 'OPEN_RIWAYAT_TAB': {
          await openOrFocusRiwayatTab(sender?.tab || null);
          sendResponse({ ok: true });
          break;
        }

        case 'DISMISS_REMINDER_BADGE': {
          await clearReminderBadge();
          sendResponse({ ok: true });
          break;
        }

        case 'PWA_NOTIFICATION_CLICKED': {
          const winId = sender?.tab?.windowId;
          console.log('[monev] PWA notification clicked, windowId =', winId);
          if (winId != null) {
            await raiseOrRecreateAppWindow(winId);
          }
          await clearReminderBadge();
          sendResponse({ ok: true });
          break;
        }

        case 'TOGGLE_FLOATING_PANEL': {
          const tabId = sender?.tab?.id;
          if (!tabId) {
            throw new Error('Tab aktif tidak ditemukan.');
          }
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['content/floating-panel.js']
          });
          sendResponse({ ok: true });
          break;
        }

        case 'TEST_REMINDER': {
          const merged = message.settings
            ? { ...(await getSettings()), ...message.settings }
            : await getSettings();
          const outcome = await triggerPresensiReminder(merged, { isTest: true });
          sendResponse({
            ok: true,
            channel: outcome?.channel || merged.reminderChannel || 'both',
            delivered: outcome?.delivered || '',
            systemSent: Boolean(outcome?.systemSent),
            pwaDelivered: Boolean(outcome?.pwaDelivered)
          });
          break;
        }

        case 'TEST_AI_CONNECTION': {
          const settings = message.settings
            ? { ...(await getSettings()), ...message.settings }
            : await getSettings();
          const result = await testAIConnection(settings);
          sendResponse({ ok: true, result });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err?.message || 'Terjadi kesalahan saat memproses permintaan.'
      });
    }
  })();

  return true; // Keep message channel open for async sendResponse
});
