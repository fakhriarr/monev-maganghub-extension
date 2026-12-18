import {
  FIXED_KENARI_MODEL,
  getSettings,
  getCurriculum,
  getLastGenerated,
  resolveTopicForDate,
  formatShortDateID,
  getTodayISO
} from '../shared/storage.js';

const ALL_SITES_ORIGINS = ['https://*/*', 'http://*/*'];

let activeTab = null;
let pageStatus = { isMagangHub: false, formDetected: false };
let currentCurriculum = [];
let currentSettings = null;
let variationCounter = 0;
let hasAllSitesPermission = false;

// DOM references
const pageBadge = document.getElementById('page-badge');
const pageBadgeText = document.getElementById('page-badge-text');
const curriculumCountEl = document.getElementById('curriculum-count');
const reportDateInput = document.getElementById('report-date');
const modeIndicator = document.getElementById('mode-indicator');
const topicSelect = document.getElementById('topic-select');
const topicDetailsPreview = document.getElementById('topic-details-preview');
const userNoteInput = document.getElementById('user-note');
const btnGenerate = document.getElementById('btn-generate');
const btnGenerateLabel = document.getElementById('btn-generate-label');
const btnVary = document.getElementById('btn-vary');
const generateStatus = document.getElementById('generate-status');
const previewSection = document.getElementById('preview-section');

const outUraian = document.getElementById('out-uraian');
const outPembelajaran = document.getElementById('out-pembelajaran');
const outKendala = document.getElementById('out-kendala');
const lenUraian = document.getElementById('len-uraian');
const lenPembelajaran = document.getElementById('len-pembelajaran');
const lenKendala = document.getElementById('len-kendala');

const btnScanPage = document.getElementById('btn-scan-page');
const curriculumStatus = document.getElementById('curriculum-status');
const bulkCurriculum = document.getElementById('bulk-curriculum');
const btnAddBulk = document.getElementById('btn-add-bulk');
const btnExportJson = document.getElementById('btn-export-json');
const btnImportJson = document.getElementById('btn-import-json');
const importFile = document.getElementById('import-file');
const btnClearCurriculum = document.getElementById('btn-clear-curriculum');
const curriculumList = document.getElementById('curriculum-list');

const setMode = document.getElementById('set-mode');
const aiConfigGroup = document.getElementById('ai-config-group');
const setProvider = document.getElementById('set-provider');
const kenariFields = document.getElementById('kenari-fields');
const geminiFields = document.getElementById('gemini-fields');
const openaiFields = document.getElementById('openai-fields');
const setKenariKey = document.getElementById('set-kenari-key');
const setKenariUrl = document.getElementById('set-kenari-url');
const setKenariModel = document.getElementById('set-kenari-model');
const setGeminiKey = document.getElementById('set-gemini-key');
const setGeminiModel = document.getElementById('set-gemini-model');
const setOpenaiKey = document.getElementById('set-openai-key');
const setOpenaiUrl = document.getElementById('set-openai-url');
const setOpenaiModel = document.getElementById('set-openai-model');
const setRole = document.getElementById('set-role');
const setStartDate = document.getElementById('set-start-date');
const setTone = document.getElementById('set-tone');
const setReminderEnabled = document.getElementById('set-reminder-enabled');
const reminderFields = document.getElementById('reminder-fields');
const setReminderTime = document.getElementById('set-reminder-time');
const setReminderDays = document.getElementById('set-reminder-days');
const setReminderChannel = document.getElementById('set-reminder-channel');
const reminderNextInfo = document.getElementById('reminder-next-info');
const btnTestReminder = document.getElementById('btn-test-reminder');
const btnSaveSettings = document.getElementById('btn-save-settings');
const btnTestAi = document.getElementById('btn-test-ai');
const settingsStatus = document.getElementById('settings-status');

function showBanner(el, message, type = 'info') {
  el.textContent = message;
  el.className = `status-banner ${type}`;
  el.hidden = false;
}

function hideBanner(el) {
  el.hidden = true;
}

function updateCharBadge(badgeEl, text) {
  const len = (text || '').length;
  badgeEl.textContent = `${len}/225`;
  badgeEl.title = '100–225 karakter';
  badgeEl.classList.toggle('short', len < 100 || len > 225);
}

function renderReportPreview(report) {
  if (!report) return;
  outUraian.value = report.uraian || '';
  outPembelajaran.value = report.pembelajaran || '';
  outKendala.value = report.kendala || '';

  updateCharBadge(lenUraian, report.uraian);
  updateCharBadge(lenPembelajaran, report.pembelajaran);
  updateCharBadge(lenKendala, report.kendala);
  previewSection.hidden = false;
}

function updateModeIndicator(settings) {
  const hasKey =
    (settings.provider === 'kenari' && Boolean(settings.kenariApiKey?.trim())) ||
    (settings.provider === 'gemini' && Boolean(settings.geminiApiKey?.trim())) ||
    (settings.provider === 'openai' && Boolean(settings.openaiApiKey?.trim()));

  if (settings.mode === 'offline') {
    modeIndicator.value = 'Offline Lokal';
  } else if (settings.mode === 'hybrid' && !hasKey) {
    modeIndicator.value = 'Hybrid (Offline)';
  } else {
    modeIndicator.value =
      settings.provider === 'kenari'
        ? 'AI Kenari'
        : settings.provider === 'gemini'
          ? 'AI Gemini'
          : 'AI OpenAI';
  }
}

function populateTopicSelect() {
  topicSelect.innerHTML = '';
  const date = reportDateInput.value || getTodayISO();
  const resolved = resolveTopicForDate(
    currentCurriculum,
    currentSettings?.startDate || '',
    date
  );

  if (currentCurriculum.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Belum ada kurikulum — isi di tab Kurikulum';
    topicSelect.appendChild(opt);
    topicDetailsPreview.textContent =
      'Tetap bisa generate laporan umum, atau scan/tambahkan kurikulum agar lebih spesifik.';
    return;
  }

  currentCurriculum.forEach((item, idx) => {
    const opt = document.createElement('option');
    opt.value = item.id;
    const datePrefix =
      item.startDate && item.endDate
        ? `[${formatShortDateID(item.startDate)} – ${formatShortDateID(item.endDate)}] `
        : `${item.label} — `;
    opt.textContent = `${datePrefix}${item.topic}`;
    if (resolved.index === idx) opt.selected = true;
    topicSelect.appendChild(opt);
  });

  updateTopicDetailsPreview();
}

function updateTopicDetailsPreview() {
  const selected = currentCurriculum.find((c) => c.id === topicSelect.value);
  if (!selected) {
    topicDetailsPreview.textContent = '';
    return;
  }
  topicDetailsPreview.textContent = selected.details
    ? `Detail: ${selected.details}`
    : `Topik aktif: ${selected.topic}`;
}

function renderCurriculumList() {
  curriculumCountEl.textContent = String(currentCurriculum.length);
  curriculumList.innerHTML = '';

  if (currentCurriculum.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-state';
    li.textContent =
      'Belum ada topik kurikulum. Klik "Scan Kurikulum" di halaman MagangHub atau paste daftar di atas.';
    curriculumList.appendChild(li);
    return;
  }

  currentCurriculum.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'curriculum-item';

    const body = document.createElement('div');
    body.className = 'curriculum-item-body';

    const label = document.createElement('div');
    label.className = 'curriculum-label';
    const dateRangeText =
      item.startDate && item.endDate
        ? `${formatShortDateID(item.startDate)} – ${formatShortDateID(item.endDate)} · `
        : '';
    label.textContent = `${dateRangeText}${item.label}`;

    const topic = document.createElement('div');
    topic.className = 'curriculum-topic';
    topic.textContent = item.topic;

    body.appendChild(label);
    body.appendChild(topic);

    if (item.details) {
      const detail = document.createElement('div');
      detail.className = 'curriculum-detail';
      detail.textContent = item.details;
      body.appendChild(detail);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-mini';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', async () => {
      const next = currentCurriculum.filter((c) => c.id !== item.id);
      const res = await chrome.runtime.sendMessage({
        type: 'SAVE_CURRICULUM',
        items: next,
        merge: false
      });
      if (res?.ok) {
        currentCurriculum = res.curriculum;
        renderCurriculumList();
        populateTopicSelect();
        await notifyContentRefresh();
      }
    });

    li.appendChild(body);
    li.appendChild(delBtn);
    curriculumList.appendChild(li);
  });
}

function populateSettingsForm(settings) {
  setMode.value = settings.mode || 'hybrid';
  setProvider.value = settings.provider || 'kenari';
  setKenariKey.value = settings.kenariApiKey || '';
  setKenariUrl.value = settings.kenariBaseUrl || 'https://kenari.id/v1';
  setKenariModel.value = FIXED_KENARI_MODEL;
  setGeminiKey.value = settings.geminiApiKey || '';
  setGeminiModel.value = settings.geminiModel || 'gemini-2.5-flash';
  setOpenaiKey.value = settings.openaiApiKey || '';
  setOpenaiUrl.value = settings.openaiBaseUrl || 'https://api.openai.com/v1';
  setOpenaiModel.value = settings.openaiModel || 'gpt-4o-mini';
  setRole.value = settings.internRole || '';
  setStartDate.value = settings.startDate || '';
  setTone.value = settings.tone || 'formal';
  setReminderEnabled.checked = Boolean(settings.reminderEnabled);
  setReminderTime.value = settings.reminderTime || '16:30';
  setReminderDays.value = settings.reminderDays || 'weekdays';
  setReminderChannel.value = settings.reminderChannel || 'both';
  syncSettingsVisibility();
}

function syncSettingsVisibility() {
  const isOffline = setMode.value === 'offline';
  aiConfigGroup.hidden = isOffline;
  const prov = setProvider.value;
  kenariFields.hidden = prov !== 'kenari';
  geminiFields.hidden = prov !== 'gemini';
  openaiFields.hidden = prov !== 'openai';
  reminderFields.hidden = !setReminderEnabled.checked;
}

function formatNextReminderTime(timestamp) {
  if (!timestamp) return 'Klik Simpan Pengaturan untuk mengaktifkan jadwal.';
  const target = new Date(timestamp);
  if (Number.isNaN(target.getTime())) return '';

  const now = new Date();
  const isToday =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    target.getFullYear() === tomorrow.getFullYear() &&
    target.getMonth() === tomorrow.getMonth() &&
    target.getDate() === tomorrow.getDate();

  const hh = String(target.getHours()).padStart(2, '0');
  const mm = String(target.getMinutes()).padStart(2, '0');

  if (isToday) return `Jadwal berikutnya: Hari ini, ${hh}:${mm}`;
  if (isTomorrow) return `Jadwal berikutnya: Besok, ${hh}:${mm}`;

  const dayName = new Intl.DateTimeFormat('id-ID', { weekday: 'long' }).format(target);
  return `Jadwal berikutnya: ${dayName}, ${hh}:${mm}`;
}

async function refreshReminderStatus() {
  if (!setReminderEnabled.checked) {
    reminderNextInfo.textContent = 'Pengingat presensi sedang nonaktif.';
    return;
  }
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_REMINDER_STATUS' });
    if (res?.ok && res.enabled && res.nextAt) {
      reminderNextInfo.textContent = formatNextReminderTime(res.nextAt);
      return;
    }
  } catch {
    // Fallback text below
  }
  reminderNextInfo.textContent = 'Klik Simpan Pengaturan untuk mengaktifkan jadwal.';
}

async function sendMessageToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Tab was already open before extension install/reload — inject content script on demand
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/content.js']
    });
    return await chrome.tabs.sendMessage(tabId, message);
  }
}

function setPageBadge(text, variant) {
  if (pageBadgeText) {
    pageBadgeText.textContent = text;
  } else {
    pageBadge.textContent = text;
  }
  pageBadge.className = `badge badge-${variant}`;
}

function setGenerateButtonLabel(text) {
  if (btnGenerateLabel) {
    btnGenerateLabel.textContent = text;
  } else {
    btnGenerate.textContent = text;
  }
}

async function queryActiveTabStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  if (!activeTab?.id || !activeTab.url?.includes('maganghub.kemnaker.go.id')) {
    pageStatus = { isMagangHub: false, formDetected: false };
    setPageBadge('Bukan MagangHub', 'neutral');
    setGenerateButtonLabel('Generate Preview');
    return;
  }

  try {
    const res = await sendMessageToTab(activeTab.id, {
      type: 'GET_PAGE_STATUS'
    });
    if (res?.ok) {
      pageStatus = res;
      if (res.formDetected) {
        setPageBadge('Form Monev Siap', 'ok');
        setGenerateButtonLabel('Generate & Isi Form');
      } else {
        setPageBadge('MagangHub Aktif', 'warn');
        setGenerateButtonLabel('Generate Preview');
      }
      if (res.detectedDate) {
        reportDateInput.value = res.detectedDate;
      }
    }
  } catch {
    setPageBadge('Muat ulang tab', 'warn');
  }
}

async function notifyContentRefresh() {
  if (!activeTab?.id || !pageStatus.isMagangHub) return;
  try {
    await sendMessageToTab(activeTab.id, { type: 'REFRESH_TOOLBAR' });
  } catch {
    // Ignore if tab doesn't have content script loaded
  }
}

async function handleGenerate(isVariation) {
  if (isVariation) variationCounter += 1;
  btnGenerate.disabled = true;
  btnVary.disabled = true;
  showBanner(generateStatus, 'Sedang membuat laporan harian...', 'info');

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'GENERATE_REPORT',
      date: reportDateInput.value || getTodayISO(),
      topicId: topicSelect.value || '',
      userNote: userNoteInput.value || '',
      variation: variationCounter
    });

    if (!res?.ok) {
      throw new Error(res?.error || 'Gagal membuat laporan.');
    }

    renderReportPreview(res.report);

    let filledMessage = 'Laporan berhasil dibuat (mode preview).';
    if (pageStatus.formDetected && activeTab?.id) {
      const fillRes = await sendMessageToTab(activeTab.id, {
        type: 'FILL_FORM',
        report: res.report
      });
      if (fillRes?.ok) {
        filledMessage = 'Form Monev berhasil diisi! Silakan periksa & kirim manual.';
      }
    }

    const engineLabel =
      res.report.engine === 'ai-kenari'
        ? 'AI Kenari'
        : res.report.engine === 'ai-gemini'
          ? 'AI Gemini'
          : res.report.engine === 'ai-openai'
            ? 'AI OpenAI'
            : 'Offline';

    const fallbackInfo = res.report.fallbackReason
      ? ` — Fallback offline: ${res.report.fallbackReason.slice(0, 70)}`
      : '';

    showBanner(generateStatus, `${filledMessage} (${engineLabel}${fallbackInfo})`, 'ok');
  } catch (err) {
    showBanner(generateStatus, `Error: ${err.message}`, 'err');
  } finally {
    btnGenerate.disabled = false;
    btnVary.disabled = false;
  }
}

// Tab switching
document.querySelectorAll('.tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.tab;
    document.querySelectorAll('.tab').forEach((b) => {
      const active = b.dataset.tab === target;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.panel').forEach((panel) => {
      const active = panel.id === `panel-${target}`;
      panel.classList.toggle('active', active);
      panel.hidden = !active;
    });
  });
});

// Generate tab events
reportDateInput.addEventListener('change', populateTopicSelect);
topicSelect.addEventListener('change', updateTopicDetailsPreview);
btnGenerate.addEventListener('click', () => handleGenerate(false));
btnVary.addEventListener('click', () => handleGenerate(true));

document.querySelectorAll('.copy-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const targetEl = document.getElementById(btn.dataset.target);
    if (!targetEl) return;
    await navigator.clipboard.writeText(targetEl.value);
    const original = btn.textContent;
    btn.textContent = 'Tersalin!';
    setTimeout(() => {
      btn.textContent = original;
    }, 1200);
  });
});

// Curriculum tab events
btnScanPage.addEventListener('click', async () => {
  hideBanner(curriculumStatus);
  if (!activeTab?.id) {
    showBanner(curriculumStatus, 'Tidak ada tab aktif yang bisa dipindai.', 'err');
    return;
  }

  try {
    const res = await sendMessageToTab(activeTab.id, {
      type: 'SCAN_CURRICULUM'
    });
    if (!res?.ok || !Array.isArray(res.items) || res.items.length === 0) {
      showBanner(
        curriculumStatus,
        'Kurikulum tidak ditemukan di halaman ini. Pastikan halaman Kurikulum/Silabus MagangHub sedang terbuka.',
        'err'
      );
      return;
    }

    const saveRes = await chrome.runtime.sendMessage({
      type: 'SAVE_CURRICULUM',
      items: res.items,
      merge: true
    });

    if (saveRes?.ok) {
      currentCurriculum = saveRes.curriculum;
      renderCurriculumList();
      populateTopicSelect();
      await notifyContentRefresh();
      showBanner(
        curriculumStatus,
        `Berhasil membaca & menyimpan ${res.items.length} topik kurikulum dari halaman ini!`,
        'ok'
      );
    }
  } catch {
    showBanner(
      curriculumStatus,
      'Gagal membaca halaman. Pastikan kamu sedang membuka situs maganghub.kemnaker.go.id dan coba muat ulang tab.',
      'err'
    );
  }
});

btnAddBulk.addEventListener('click', async () => {
  const raw = bulkCurriculum.value.trim();
  if (!raw) return;

  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed = lines.map((line, idx) => {
    const sepMatch = line.match(/^([^:–-]{2,30})[:–-]\s*(.+)$/);
    if (sepMatch) {
      return {
        label: sepMatch[1].trim(),
        topic: sepMatch[2].trim(),
        details: ''
      };
    }
    return {
      label: `Topik ${currentCurriculum.length + idx + 1}`,
      topic: line,
      details: ''
    };
  });

  const res = await chrome.runtime.sendMessage({
    type: 'SAVE_CURRICULUM',
    items: parsed,
    merge: true
  });

  if (res?.ok) {
    currentCurriculum = res.curriculum;
    bulkCurriculum.value = '';
    renderCurriculumList();
    populateTopicSelect();
    await notifyContentRefresh();
    showBanner(curriculumStatus, `${parsed.length} topik ditambahkan.`, 'ok');
  }
});

btnExportJson.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(currentCurriculum, null, 2)], {
    type: 'application/json'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kurikulum-maganghub.json';
  a.click();
  URL.revokeObjectURL(url);
});

btnImportJson.addEventListener('click', () => importFile.click());

importFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('Format JSON harus berupa array.');
    const res = await chrome.runtime.sendMessage({
      type: 'SAVE_CURRICULUM',
      items: parsed,
      merge: false
    });
    if (res?.ok) {
      currentCurriculum = res.curriculum;
      renderCurriculumList();
      populateTopicSelect();
      await notifyContentRefresh();
      showBanner(
        curriculumStatus,
        `Berhasil import ${currentCurriculum.length} topik kurikulum.`,
        'ok'
      );
    }
  } catch (err) {
    showBanner(curriculumStatus, `Import gagal: ${err.message}`, 'err');
  } finally {
    importFile.value = '';
  }
});

btnClearCurriculum.addEventListener('click', async () => {
  if (currentCurriculum.length === 0) return;
  const res = await chrome.runtime.sendMessage({
    type: 'SAVE_CURRICULUM',
    items: [],
    merge: false
  });
  if (res?.ok) {
    currentCurriculum = [];
    renderCurriculumList();
    populateTopicSelect();
    await notifyContentRefresh();
    showBanner(curriculumStatus, 'Semua topik kurikulum telah dihapus.', 'info');
  }
});

// Settings tab events
setMode.addEventListener('change', syncSettingsVisibility);
setProvider.addEventListener('change', syncSettingsVisibility);
setReminderEnabled.addEventListener('change', () => {
  syncSettingsVisibility();
  if (setReminderEnabled.checked) {
    reminderNextInfo.textContent = 'Klik Simpan Pengaturan untuk mengaktifkan jadwal.';
  }
});
setReminderTime.addEventListener('change', () => {
  reminderNextInfo.textContent = 'Klik Simpan Pengaturan untuk memperbarui jadwal.';
});
setReminderDays.addEventListener('change', () => {
  reminderNextInfo.textContent = 'Klik Simpan Pengaturan untuk memperbarui jadwal.';
});

btnTestReminder.addEventListener('click', async () => {
  const payload = collectSettingsFromUI();
  const needsTabPermission =
    payload.reminderChannel === 'tab' || payload.reminderChannel === 'both';

  // Request optional host permission synchronously as first step of click gesture
  if (needsTabPermission && !hasAllSitesPermission) {
    try {
      hasAllSitesPermission = await chrome.permissions.request({
        origins: ALL_SITES_ORIGINS
      });
    } catch {
      // Fall back gracefully if permission prompt cannot open
    }
  }

  btnTestReminder.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'TEST_REMINDER',
      settings: payload
    });
    if (res?.ok) {
      await refreshReminderStatus();
      let actionLabel = 'Pengingat presensi telah dijalankan!';
      if (res.pwaDelivered) {
        actionLabel =
          'Notifikasi terkirim dari jendela PWA MagangHub — klik notifikasi akan membuka Riwayat di dalam PWA.';
      } else if (res.channel === 'both') {
        actionLabel =
          res.delivered === 'in-tab'
            ? 'Popup tab & notifikasi sistem berhasil dikirim!'
            : 'Notifikasi sistem dikirim! (Tab aktif halaman internal sehingga popup tab dilewati.)';
      } else if (res.channel === 'system') {
        actionLabel =
          'Notifikasi sistem dikirim! Pastikan izin notifikasi Brave aktif di System Settings → Notifications.';
      } else {
        actionLabel =
          res.delivered === 'in-tab'
            ? 'Popup pengingat ditampilkan di tab aktif!'
            : 'Halaman Riwayat Monev dibuka langsung (tab aktif adalah halaman internal atau izin tab belum diberikan).';
      }
      showBanner(settingsStatus, actionLabel, 'ok');
    } else {
      throw new Error(res?.error || 'Gagal menjalankan tes pengingat.');
    }
  } catch (err) {
    showBanner(settingsStatus, `Tes pengingat gagal: ${err.message}`, 'err');
  } finally {
    btnTestReminder.disabled = false;
  }
});

document.querySelectorAll('.toggle-vis').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.input);
    if (!input) return;
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    btn.textContent = isPassword ? 'Tutup' : 'Lihat';
  });
});

function collectSettingsFromUI() {
  return {
    mode: setMode.value,
    provider: setProvider.value,
    kenariApiKey: setKenariKey.value.trim(),
    kenariBaseUrl: setKenariUrl.value.trim() || 'https://kenari.id/v1',
    kenariModel: FIXED_KENARI_MODEL,
    geminiApiKey: setGeminiKey.value.trim(),
    geminiModel: setGeminiModel.value.trim() || 'gemini-2.5-flash',
    openaiApiKey: setOpenaiKey.value.trim(),
    openaiBaseUrl: setOpenaiUrl.value.trim() || 'https://api.openai.com/v1',
    openaiModel: setOpenaiModel.value.trim() || 'gpt-4o-mini',
    internRole: setRole.value.trim(),
    startDate: setStartDate.value,
    tone: setTone.value,
    reminderEnabled: setReminderEnabled.checked,
    reminderTime: setReminderTime.value || '16:30',
    reminderDays: setReminderDays.value || 'weekdays',
    reminderChannel: setReminderChannel.value || 'both'
  };
}

btnSaveSettings.addEventListener('click', async () => {
  const payload = collectSettingsFromUI();
  const needsTabPermission =
    payload.reminderEnabled &&
    (payload.reminderChannel === 'tab' || payload.reminderChannel === 'both');

  // Request optional host permission synchronously as first step of click gesture
  let permNotice = '';
  if (needsTabPermission && !hasAllSitesPermission) {
    try {
      hasAllSitesPermission = await chrome.permissions.request({
        origins: ALL_SITES_ORIGINS
      });
      if (!hasAllSitesPermission) {
        permNotice = ' (Izin tab ditolak: popup di tab non-MagangHub tidak bisa tampil.)';
      }
    } catch {
      // Ignore if permission request cannot be shown
    }
  }

  const res = await chrome.runtime.sendMessage({
    type: 'SAVE_SETTINGS',
    settings: payload
  });
  if (res?.ok) {
    currentSettings = res.settings;
    updateModeIndicator(currentSettings);
    populateTopicSelect();
    await notifyContentRefresh();
    if (res.reminderSchedule?.scheduled && res.reminderSchedule.nextAt) {
      reminderNextInfo.textContent = formatNextReminderTime(res.reminderSchedule.nextAt);
    } else {
      reminderNextInfo.textContent = 'Pengingat presensi sedang nonaktif.';
    }
    showBanner(settingsStatus, `Pengaturan berhasil disimpan!${permNotice}`, 'ok');
  } else {
    showBanner(settingsStatus, 'Gagal menyimpan pengaturan.', 'err');
  }
});

btnTestAi.addEventListener('click', async () => {
  btnTestAi.disabled = true;
  showBanner(settingsStatus, 'Menguji koneksi AI...', 'info');
  try {
    const payload = collectSettingsFromUI();
    const res = await chrome.runtime.sendMessage({
      type: 'TEST_AI_CONNECTION',
      settings: payload
    });
    if (res?.ok) {
      showBanner(
        settingsStatus,
        `Koneksi berhasil! (${res.result.provider} — ${res.result.model})`,
        'ok'
      );
    } else {
      throw new Error(res?.error || 'Koneksi gagal.');
    }
  } catch (err) {
    showBanner(settingsStatus, `Tes AI gagal: ${err.message}`, 'err');
  } finally {
    btnTestAi.disabled = false;
  }
});

const urlParams = new URLSearchParams(window.location.search);
const isFloatingMode = urlParams.get('floating') === '1';
const isStandaloneMode = urlParams.get('standalone') === '1';

function setupFloatingBridge() {
  if (isStandaloneMode) {
    document.body.classList.add('standalone-mode');
  }
  if (!isFloatingMode || window.parent === window) return;

  document.body.classList.add('floating-mode');

  const headerEl = document.querySelector('.app-header');
  const tabsEl = document.querySelector('.tabs');
  const mainEl = document.querySelector('.content');

  let lastPostedHeight = 0;
  function postContentHeight() {
    const measured =
      (headerEl?.offsetHeight || 0) +
      (tabsEl?.offsetHeight || 0) +
      (mainEl?.offsetHeight || 0);
    if (measured > 0 && Math.abs(measured - lastPostedHeight) >= 2) {
      lastPostedHeight = measured;
      window.parent.postMessage(
        { type: 'MONEV_FLOATING_RESIZE', height: measured },
        '*'
      );
    }
  }

  const ro = new ResizeObserver(() => {
    requestAnimationFrame(postContentHeight);
  });
  if (mainEl) ro.observe(mainEl);
  if (headerEl) ro.observe(headerEl);
  if (tabsEl) ro.observe(tabsEl);

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      window.parent.postMessage({ type: 'MONEV_FLOATING_CLOSE' }, '*');
    }
  });

  requestAnimationFrame(postContentHeight);
}

// Initialize popup
async function init() {
  setupFloatingBridge();
  reportDateInput.value = getTodayISO();

  const [settings, curriculum, lastGenerated, hostPerm] = await Promise.all([
    getSettings(),
    getCurriculum(),
    getLastGenerated(),
    chrome.permissions.contains({ origins: ALL_SITES_ORIGINS }).catch(() => false)
  ]);

  hasAllSitesPermission = Boolean(hostPerm);
  currentSettings = settings;
  currentCurriculum = curriculum;

  populateSettingsForm(settings);
  updateModeIndicator(settings);
  renderCurriculumList();
  await Promise.all([queryActiveTabStatus(), refreshReminderStatus()]);
  populateTopicSelect();

  if (lastGenerated) {
    renderReportPreview(lastGenerated);
  }
}

init();
