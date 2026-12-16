// Service Worker v1.0.5 (Human-like natural Indonesian tone + Date-aware curriculum)
import {
  getSettings,
  saveSettings,
  getCurriculum,
  saveCurriculum,
  getHistory,
  addHistory,
  saveLastGenerated,
  resolveTopicForDate,
  getTodayISO
} from '../shared/storage.js';
import { generateMonevReport, testAIConnection } from '../shared/generator.js';

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  await saveSettings(settings);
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
    url: chrome.runtime.getURL('popup/popup.html'),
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
          sendResponse({ ok: true, settings: saved });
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
