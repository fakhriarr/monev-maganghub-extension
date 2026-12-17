// Service Worker v1.0.6 (Floating panel + Scheduled Presensi Reminder + Hybrid AI Generator)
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
import { generateMonevReport, testAIConnection } from '../shared/generator.js';

const REMINDER_ALARM_NAME = 'monev-presensi-reminder';
const REMINDER_NOTIFICATION_ID = 'monev-presensi-notif';
const REMINDER_URL = 'https://monev.maganghub.kemnaker.go.id/dashboard/riwayat';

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
  // If triggered from inside a PWA ('app'/'popup') window, navigate right inside that PWA window.
  // (On macOS, clicking a Brave OS notification or a button inside Brave Browser cannot switch
  // OS foreground focus to a separate PWA app shim, so those should always open/focus inside Brave.)
  if (senderTab?.id) {
    try {
      const senderWin = await chrome.windows.get(senderTab.windowId);
      if (
        senderWin &&
        senderWin.type !== 'normal' &&
        /^https:\/\/([a-z0-9-]+\.)?maganghub\.kemnaker\.go\.id(\/|$)/i.test(senderTab.url || '')
      ) {
        const alreadyOnRiwayat = (senderTab.url || '').startsWith(REMINDER_URL);
        await chrome.tabs.update(
          senderTab.id,
          alreadyOnRiwayat ? { active: true } : { url: REMINDER_URL, active: true }
        );
        await clearReminderBadge();
        return;
      }
    } catch {
      // Fall through to normal browser tab handling
    }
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
    try {
      await chrome.windows.update(existingNormalTab.windowId, { focused: true });
    } catch {
      // Ignore if window cannot be focused
    }
    await chrome.tabs.update(existingNormalTab.id, { active: true });
  } else {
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

  if (channel === 'system') {
    await setReminderBadge();
    await showSystemReminderNotification();
    systemSent = true;
  } else if (channel === 'both') {
    await showSystemReminderNotification();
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
    systemSent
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

// Top-level lifecycle listeners
chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  const saved = await saveSettings(settings);
  await syncReminderAlarm(saved);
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
  await openOrFocusRiwayatTab(null);
  try {
    await chrome.notifications.clear(notificationId);
  } catch {
    // Ignore if already dismissed by OS
  }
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
            systemSent: Boolean(outcome?.systemSent)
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
