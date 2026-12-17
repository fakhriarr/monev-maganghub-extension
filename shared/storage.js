// Shared storage keys, defaults, and curriculum date-mapping helpers

export const STORAGE_KEYS = {
  SETTINGS: 'monev_settings',
  CURRICULUM: 'monev_curriculum',
  HISTORY: 'monev_history',
  LAST_GENERATED: 'monev_last_generated',
  REMINDER_STATE: 'monev_reminder_state'
};

export const FIXED_KENARI_MODEL = 'solar-mini-4-5:free';

export const DEFAULT_SETTINGS = {
  mode: 'hybrid', // 'hybrid' | 'ai' | 'offline'
  provider: 'kenari', // 'kenari' | 'gemini' | 'openai'
  kenariApiKey: '',
  kenariBaseUrl: 'https://kenari.id/v1',
  kenariModel: FIXED_KENARI_MODEL,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  internRole: '',
  startDate: '', // YYYY-MM-DD, optional for automatic day-to-topic mapping
  tone: 'formal', // 'formal' | 'semi-formal'
  minChars: 115,
  reminderEnabled: false,
  reminderTime: '16:30', // HH:MM (24-hour)
  reminderDays: 'weekdays', // 'weekdays' | 'daily'
  reminderChannel: 'both' // 'both' | 'tab' | 'system'
};

export async function getSettings() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...(result[STORAGE_KEYS.SETTINGS] || {}),
    kenariModel: FIXED_KENARI_MODEL
  };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const merged = {
    ...current,
    ...partial,
    kenariModel: FIXED_KENARI_MODEL
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: merged });
  return merged;
}

export async function getCurriculum() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.CURRICULUM);
  return Array.isArray(result[STORAGE_KEYS.CURRICULUM])
    ? result[STORAGE_KEYS.CURRICULUM]
    : [];
}

export async function saveCurriculum(items) {
  const cleaned = items
    .map((item, idx) => ({
      id: item.id || `topic-${Date.now()}-${idx}`,
      label: String(item.label || `Topik ${idx + 1}`).trim(),
      topic: String(item.topic || '').trim(),
      details: String(item.details || '').trim(),
      startDate: item.startDate || '',
      endDate: item.endDate || '',
      periodStart: item.periodStart || '',
      periodEnd: item.periodEnd || '',
      durationDays: Number(item.durationDays) || 0,
      category: String(item.category || '').trim()
    }))
    .filter((item) => item.topic.length > 0);

  await chrome.storage.local.set({ [STORAGE_KEYS.CURRICULUM]: cleaned });
  return cleaned;
}

export async function getHistory() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
  return Array.isArray(result[STORAGE_KEYS.HISTORY])
    ? result[STORAGE_KEYS.HISTORY]
    : [];
}

export async function addHistory(entry) {
  const history = await getHistory();
  const updated = [
    {
      date: entry.date,
      topic: entry.topic,
      uraian: entry.uraian,
      pembelajaran: entry.pembelajaran,
      kendala: entry.kendala,
      engine: entry.engine,
      createdAt: new Date().toISOString()
    },
    ...history
  ].slice(0, 20);
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: updated });
  return updated;
}

export async function saveLastGenerated(data) {
  await chrome.storage.local.set({ [STORAGE_KEYS.LAST_GENERATED]: data });
}

export async function getLastGenerated() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LAST_GENERATED);
  return result[STORAGE_KEYS.LAST_GENERATED] || null;
}

export async function getReminderState() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.REMINDER_STATE);
  return {
    lastTriggeredDate: '',
    pendingBadge: false,
    ...(result[STORAGE_KEYS.REMINDER_STATE] || {})
  };
}

export async function saveReminderState(partial) {
  const current = await getReminderState();
  const merged = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.REMINDER_STATE]: merged });
  return merged;
}

/**
 * Count working days (Mon-Fri) elapsed between startDateStr and targetDateStr (0-based).
 */
export function getWorkingDayIndex(startDateStr, targetDateStr) {
  if (!startDateStr) return null;
  const start = new Date(`${startDateStr}T00:00:00`);
  const target = new Date(`${targetDateStr}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(target.getTime())) return null;
  if (target < start) return 0;

  let count = 0;
  const cursor = new Date(start);
  while (cursor < target) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      count += 1;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

/**
 * Resolve which curriculum item applies to a given date.
 * Priority 1: Exact match against item's scheduled [startDate, endDate] range (from MagangHub period scan).
 * Priority 2: Closest dated item within the same period.
 * Priority 3: Working-day offset from user's configured startDate.
 * Priority 4: Deterministic calendar-date rotation.
 */
export function resolveTopicForDate(curriculum, startDateStr, targetDateStr) {
  if (!curriculum || curriculum.length === 0) {
    return { index: -1, item: null, dayNumber: null };
  }

  const dateStr = targetDateStr || getTodayISO();

  // Compute real working day number if earliest start date is known
  const datedStarts = curriculum
    .map((c) => c.periodStart || c.startDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const effectiveStart = startDateStr || datedStarts[0] || '';
  const workingIdx = getWorkingDayIndex(effectiveStart, dateStr);
  const realDayNumber = workingIdx !== null ? workingIdx + 1 : null;

  // Priority 1: Direct date-range match [item.startDate <= dateStr <= item.endDate]
  const exactIdx = curriculum.findIndex(
    (c) =>
      c.startDate &&
      c.endDate &&
      dateStr >= c.startDate &&
      dateStr <= c.endDate
  );
  if (exactIdx >= 0) {
    return {
      index: exactIdx,
      item: curriculum[exactIdx],
      dayNumber: realDayNumber
    };
  }

  // Priority 2: If items have dates, pick the nearest item whose startDate <= dateStr (or first upcoming)
  const datedItems = curriculum
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => Boolean(item.startDate));
  if (datedItems.length > 0) {
    const pastOrCurrent = datedItems.filter(({ item }) => item.startDate <= dateStr);
    const chosen =
      pastOrCurrent.length > 0
        ? pastOrCurrent[pastOrCurrent.length - 1]
        : datedItems[0];
    return {
      index: chosen.idx,
      item: chosen.item,
      dayNumber: realDayNumber
    };
  }

  // Priority 3: Working-day offset from startDate
  if (workingIdx !== null) {
    const looksWeekly = curriculum.some((c) =>
      /\b(minggu|pekan|week)\s*\d+/i.test(`${c.label} ${c.topic}`)
    );
    const stepIndex = looksWeekly ? Math.floor(workingIdx / 5) : workingIdx;
    const index = Math.min(stepIndex, curriculum.length - 1);
    return {
      index,
      item: curriculum[index],
      dayNumber: realDayNumber
    };
  }

  // Priority 4: Deterministic mapping from YYYY-MM-DD so every day automatically rotates
  const parts = dateStr.split('-').map(Number);
  const seed = (parts[0] || 2026) * 372 + (parts[1] || 1) * 31 + (parts[2] || 1);
  const index = Math.abs(seed) % curriculum.length;
  return {
    index,
    item: curriculum[index],
    dayNumber: null
  };
}

export function formatShortDateID(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${d} ${months[(m - 1) % 12]} ${y}`;
}

export function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
