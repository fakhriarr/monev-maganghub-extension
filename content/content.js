// Content script for https://*.maganghub.kemnaker.go.id/*
// Detects Monev daily report fields, injects a Shadow DOM generator bar,
// and scans curriculum data directly from MagangHub pages.

(() => {
  const root = document.documentElement;
  const previousInstance = root.dataset.monevContentInstance;
  if (previousInstance && window.__monevMagangHubInjected === previousInstance) return;

  const reloadMessage = 'Ekstensi dimuat ulang.';
  const previousToolbar = document.getElementById('monev-maganghub-toolbar-host');
  const previousActions = document.querySelectorAll('[data-monev-field-actions]');
  const previousPill = document.getElementById('monev-curriculum-scan-pill');
  const previousLauncher = document.getElementById('monev-pwa-panel-launcher');

  // Older versions have no ownership marker and their observers cannot be stopped
  // safely from a new context. Ask for one page refresh without changing the form.
  if (!previousInstance && (previousToolbar || previousActions.length || previousPill || previousLauncher)) {
    for (const host of [previousToolbar, ...previousActions]) {
      const status = host?.shadowRoot?.querySelector('#status-line, .status');
      if (status) {
        status.textContent = reloadMessage;
        status.classList.add('error');
      }
    }
    return;
  }

  let restoredNote = previousToolbar?.shadowRoot?.getElementById('note-input')?.value || '';
  let restoredTopicId = previousToolbar?.shadowRoot?.getElementById('topic-select')?.value || '';
  const instanceId = crypto.randomUUID();
  root.dataset.monevContentInstance = instanceId;
  window.__monevMagangHubInjected = instanceId;

  for (const host of [previousToolbar, ...previousActions, previousPill, previousLauncher]) {
    host?.remove();
  }
  document.getElementById('monev-field-actions-styles')?.remove();
  document.querySelectorAll('[data-monev-field-layout], [data-monev-field-helper]').forEach((el) => {
    el.removeAttribute('data-monev-field-layout');
    el.removeAttribute('data-monev-field-helper');
  });

  const FIELD_RULES = {
    uraian: [
      'uraian aktivitas',
      'uraian kegiatan',
      'aktivitas harian',
      'kegiatan harian',
      'deskripsi aktivitas'
    ],
    pembelajaran: [
      'pembelajaran yang diperoleh',
      'pembelajaran',
      'ilmu yang diperoleh',
      'materi yang dipelajari'
    ],
    kendala: [
      'kendala yang dialami',
      'kendala',
      'hambatan',
      'masalah yang dihadapi'
    ]
  };

  const CURRICULUM_KEYWORDS = [
    'kurikulum',
    'kurikulum magang',
    'bulan ke-',
    'silabus',
    'rencana pembelajaran',
    'materi pembelajaran',
    'capaian pembelajaran',
    'modul',
    'kompetensi',
    'topik pembelajaran',
    'uraian materi',
    'minggu ke',
    'pekan ke'
  ];

  let toolbarHost = null;
  let scanPillHost = null;
  let pwaLauncherHost = null;
  let variationCounter = 0;
  let observerTimer = null;
  let observer = null;
  let cachedState = null;
  const fieldActions = new Map();

  function isCurrentInstance() {
    try {
      return root.dataset.monevContentInstance === instanceId && Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  }

  function formatExtensionError(error) {
    const message = error?.message || 'Terjadi kesalahan.';
    return /extension context invalidated/i.test(message) ? reloadMessage : message;
  }

  function normalizeText(str) {
    return String(str || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /**
   * Collect all descriptive text associated with a textarea (placeholder, aria-label, label, wrapper text).
   */
  function getTextareaContext(textarea) {
    const pieces = [
      textarea.getAttribute('placeholder'),
      textarea.getAttribute('aria-label'),
      textarea.getAttribute('name'),
      textarea.getAttribute('id')
    ];

    if (textarea.id) {
      const explicitLabel = document.querySelector(`label[for="${CSS.escape(textarea.id)}"]`);
      if (explicitLabel) pieces.push(explicitLabel.textContent);
    }

    const parentLabel = textarea.closest('label');
    if (parentLabel) pieces.push(parentLabel.textContent);

    // Check up to 3 ancestor levels for field label / floating label / helper text
    let ancestor = textarea.parentElement;
    for (let depth = 0; depth < 3 && ancestor; depth += 1) {
      if (ancestor.querySelectorAll('textarea').length === 1) {
        pieces.push(ancestor.textContent);
      }
      ancestor = ancestor.parentElement;
    }

    return normalizeText(pieces.filter(Boolean).join(' '));
  }

  /**
   * Find the 3 Monev MagangHub textareas on the current page.
   */
  function findMonevFields() {
    const textareas = Array.from(document.querySelectorAll('textarea')).filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && !el.disabled;
    });

    if (textareas.length === 0) return null;

    const matched = { uraian: null, pembelajaran: null, kendala: null };

    for (const ta of textareas) {
      const ctx = getTextareaContext(ta);
      for (const [key, keywords] of Object.entries(FIELD_RULES)) {
        if (!matched[key] && keywords.some((kw) => ctx.includes(kw))) {
          matched[key] = ta;
          break;
        }
      }
    }

    // Fallback: if page has >= 3 textareas and mentions "minimal 100 karakter"
    if (!matched.uraian || !matched.pembelajaran || !matched.kendala) {
      const bodyText = normalizeText(document.body?.innerText || '');
      if (
        textareas.length >= 3 &&
        bodyText.includes('minimal 100 karakter') &&
        (bodyText.includes('uraian') || bodyText.includes('pembelajaran') || bodyText.includes('kendala'))
      ) {
        for (const key of Object.keys(matched)) {
          if (!matched[key]) {
            matched[key] = textareas.find((ta) => !Object.values(matched).includes(ta));
          }
        }
      }
    }

    if (matched.uraian && matched.pembelajaran && matched.kendala) {
      return matched;
    }
    return null;
  }

  const ID_MONTHS = {
    januari: 1, jan: 1,
    februari: 2, feb: 2,
    maret: 3, mar: 3,
    april: 4, apr: 4,
    mei: 5,
    juni: 6, jun: 6,
    juli: 7, jul: 7,
    agustus: 8, agu: 8, agt: 8,
    september: 9, sep: 9, sept: 9,
    oktober: 10, okt: 10,
    november: 11, nov: 11,
    desember: 12, des: 12
  };

  function toISODate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseIndonesianDate(dayStr, monthStr, yearStr) {
    const d = Number(dayStr);
    const m = ID_MONTHS[normalizeText(monthStr)];
    const y = Number(yearStr);
    if (!d || !m || !y || d < 1 || d > 31) return '';
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function parsePeriodRange(text) {
    const re = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s*[-–—]\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i;
    const match = String(text || '').match(re);
    if (!match) return { periodStart: '', periodEnd: '' };
    return {
      periodStart: parseIndonesianDate(match[1], match[2], match[3]),
      periodEnd: parseIndonesianDate(match[4], match[5], match[6])
    };
  }

  function getWorkingDaysBetween(startISO, endISO) {
    const start = new Date(`${startISO}T00:00:00`);
    const end = new Date(`${endISO}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      return [];
    }
    const days = [];
    const cur = new Date(start);
    while (cur <= end) {
      const dow = cur.getDay();
      if (dow !== 0 && dow !== 6) {
        days.push(toISODate(cur));
      }
      cur.setDate(cur.getDate() + 1);
    }
    return days;
  }

  function assignScheduleDates(items, periodStart, periodEnd) {
    if (!items.length || !periodStart || !periodEnd) return items;
    const workDays = getWorkingDaysBetween(periodStart, periodEnd);
    if (workDays.length === 0) return items;

    const weights = items.map((item) => Math.max(1, Number(item.durationDays) || 2));
    const totalWeight = weights.reduce((a, b) => a + b, 0);

    let cursor = 0;
    return items.map((item, idx) => {
      const remainingItems = items.length - idx;
      const remainingDays = Math.max(0, workDays.length - cursor);
      let span;
      if (idx === items.length - 1) {
        span = Math.max(1, remainingDays);
      } else {
        const proportional = Math.round((weights[idx] / totalWeight) * workDays.length);
        span = Math.max(1, Math.min(proportional, remainingDays - (remainingItems - 1)));
      }

      const startIdx = Math.min(cursor, workDays.length - 1);
      const endIdx = Math.min(startIdx + span - 1, workDays.length - 1);
      cursor = endIdx + 1;

      return {
        ...item,
        periodStart,
        periodEnd,
        startDate: workDays[startIdx],
        endDate: idx === items.length - 1 ? periodEnd : workDays[endIdx]
      };
    });
  }

  function formatShortDateID(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const [, m, d] = isoDate.split('-').map(Number);
    return `${d} ${months[(m - 1) % 12]}`;
  }

  /**
   * Detect report date from visible date inputs or Indonesian date text on the page.
   */
  function detectPageDate() {
    const dateInput = document.querySelector('input[type="date"]');
    if (dateInput?.value && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) {
      return dateInput.value;
    }

    // Look for Indonesian date near top of form (e.g., "Selasa, 15 Desember 2026")
    const topText = (document.body?.innerText || '').slice(0, 1200);
    const idDateMatch = topText.match(
      /(?:Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu)[,\s]+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i
    );
    if (idDateMatch) {
      const parsed = parseIndonesianDate(idDateMatch[1], idDateMatch[2], idDateMatch[3]);
      if (parsed) return parsed;
    }

    return getTodayISO();
  }

  /**
   * Set textarea value in a React / Vue / Angular-compatible way.
   * NEVER clicks submit.
   */
  function setTextareaValue(textarea, value) {
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value'
    )?.set;

    if (nativeSetter) {
      nativeSetter.call(textarea, value);
    } else {
      textarea.value = value;
    }

    textarea.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    textarea.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  async function fillMonevFields(report) {
    const fields = findMonevFields();
    if (!fields) {
      return { ok: false, error: 'Field form Monev tidak ditemukan di halaman ini.' };
    }

    await new Promise((resolve) =>
      requestAnimationFrame(() => {
        setTextareaValue(fields.uraian, report.uraian || '');
        setTextareaValue(fields.pembelajaran, report.pembelajaran || '');
        setTextareaValue(fields.kendala, report.kendala || '');

        // Subtle visual pulse so user sees what was filled
        [fields.uraian, fields.pembelajaran, fields.kendala].forEach((el) => {
          const prevTransition = el.style.transition;
          const prevBoxShadow = el.style.boxShadow;
          el.style.transition = 'box-shadow 0.3s ease';
          el.style.boxShadow = '0 0 0 3px rgba(37, 99, 235, 0.35)';
          setTimeout(() => {
            el.style.boxShadow = prevBoxShadow;
            el.style.transition = prevTransition;
          }, 1200);
        });
        resolve();
      })
    );

    updateCharCountersInToolbar(fields);
    return {
      ok: true,
      lengths: {
        uraian: fields.uraian.value.length,
        pembelajaran: fields.pembelajaran.value.length,
        kendala: fields.kendala.value.length
      }
    };
  }

  /**
   * Smart Curriculum Extractor: parses tables, lists, cards, or accordion items
   * from MagangHub curriculum/syllabus pages.
   */
  function extractCurriculumFromPage() {
    const items = [];
    const seen = new Set();

    function pushItem(label, topic, details = '', extra = {}) {
      const cleanTopic = String(topic || '').replace(/\s+/g, ' ').trim();
      const cleanDetails = String(details || '').replace(/\s+/g, ' ').trim();
      const cleanLabel = String(label || '').replace(/\s+/g, ' ').trim();

      if (cleanTopic.length < 4 || cleanTopic.length > 300) return;
      const key = cleanTopic.toLowerCase();
      if (seen.has(key)) return;
      // Skip generic headers, counts, or optional info banners on MagangHub
      if (
        /^(no|nomor|minggu|pekan|hari|topik|materi|kegiatan|aktivitas|aksi|status|kurikulum|kurikulum magang)$/i.test(cleanTopic) ||
        /^\d+\s*materi$/i.test(cleanTopic) ||
        /fokus pembelajaran opsional|arahan pembelajaran khusus|lihat materi dan fokus pembelajaran|kurikulum magang\s+\d+\s*materi/i.test(cleanTopic)
      ) {
        return;
      }
      seen.add(key);
      items.push({
        id: `scan-${Date.now()}-${items.length}`,
        label: cleanLabel || `Topik ${items.length + 1}`,
        topic: cleanTopic,
        details: cleanDetails.slice(0, 350),
        durationDays: extra.durationDays || 0,
        category: extra.category || ''
      });
    }

    // Strategy 0: Dedicated MagangHub Kurikulum Card Extractor (Tailwind-safe)
    const bodyTextAll = document.body?.innerText || '';
    const periodeMatch = bodyTextAll.match(/Periode\s*\d+/i);
    const activePeriode = periodeMatch ? periodeMatch[0].trim() : '';
    const { periodStart, periodEnd } = parsePeriodRange(bodyTextAll);

    const metaCandidates = Array.from(document.querySelectorAll('span, div, p')).filter((el) => {
      if (el.children.length > 3) return false;
      const t = (el.innerText || '').trim();
      return /^Bulan\s+ke-\d+$/i.test(t) || /^\d+\s*[–-]\s*\d+\s*hari$/i.test(t);
    });

    const visitedCards = new Set();
    for (const metaEl of metaCandidates) {
      let card = metaEl.parentElement;
      for (let depth = 0; depth < 6 && card; depth += 1) {
        const text = (card.innerText || '').trim();
        const lines = text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        const bulanMatches = text.match(/Bulan\s+ke-\d+/gi) || [];
        if (bulanMatches.length > 1) {
          card = null;
          break;
        }

        if (lines.length >= 3 && text.length >= 40 && text.length <= 900) {
          break;
        }
        card = card.parentElement;
      }

      if (!card || visitedCards.has(card)) continue;
      visitedCards.add(card);

      const lines = (card.innerText || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length < 2) continue;

      const metaRegex = /^(Teori|Praktik|Proyek|Project|Evaluasi|Bulan\s+ke-\d+|\d+\s*[–-]\s*\d+\s*hari|\d+\s*hari)$/i;
      const metaParts = [];
      const contentLines = [];
      let durationDays = 2;
      let category = '';

      for (const line of lines) {
        if (metaRegex.test(line)) {
          metaParts.push(line);
          if (/^(Teori|Praktik|Proyek|Project|Evaluasi)$/i.test(line)) {
            category = line;
          }
          const durMatch = line.match(/(\d+)\s*[–-]\s*(\d+)\s*hari/i) || line.match(/(\d+)\s*hari/i);
          if (durMatch) {
            durationDays = durMatch[2] ? Number(durMatch[2]) : Number(durMatch[1]);
          }
        } else {
          contentLines.push(line);
        }
      }

      if (contentLines.length === 0) continue;

      const topicTitle = contentLines[0];
      const detailsText = contentLines.slice(1).join(' ');
      const labelParts = [activePeriode, ...metaParts].filter(Boolean);
      const label = labelParts.length > 0 ? labelParts.join(' • ') : `Topik ${items.length + 1}`;

      pushItem(label, topicTitle, detailsText, { durationDays, category });
    }

    if (items.length > 0 && periodStart && periodEnd) {
      return assignScheduleDates(items, periodStart, periodEnd);
    }

    // Strategy 1: Tables with curriculum/syllabus headers
    if (items.length === 0) {
      const tables = Array.from(document.querySelectorAll('table'));
      for (const table of tables) {
        const tableText = normalizeText(table.innerText);
        const isCurriculumTable =
          CURRICULUM_KEYWORDS.some((kw) => tableText.includes(kw)) ||
          /\b(minggu|pekan|hari|materi|topik|kompetensi|aktivitas|kegiatan)\b/i.test(
            normalizeText(table.querySelector('thead, tr')?.innerText || '')
          );

        if (!isCurriculumTable) continue;

        const rows = Array.from(table.querySelectorAll('tbody tr, tr'));
        for (const row of rows) {
          if (row.querySelector('th')) continue;
          const cells = Array.from(row.querySelectorAll('td'))
            .map((td) => td.innerText.replace(/\s+/g, ' ').trim())
            .filter(Boolean);

          if (cells.length === 0) continue;

          if (cells.length === 1) {
            pushItem(`Topik ${items.length + 1}`, cells[0], '');
          } else if (cells.length === 2) {
            const firstIsIndex = /^(\d+\.?|(minggu|pekan|hari|modul|bab)\s*\d+.*)$/i.test(cells[0]);
            if (firstIsIndex) {
              pushItem(cells[0], cells[1], '');
            } else {
              pushItem(`Topik ${items.length + 1}`, cells[0], cells[1]);
            }
          } else {
            const firstIsNum = /^\d+\.?$/.test(cells[0]);
            if (firstIsNum) {
              const hasWeekCol = /^(minggu|pekan|hari|modul)\s*/i.test(cells[1]);
              if (hasWeekCol && cells[2]) {
                pushItem(cells[1], cells[2], cells.slice(3).join(' — '));
              } else {
                pushItem(`Topik ${cells[0].replace(/\.$/, '')}`, cells[1], cells.slice(2).join(' — '));
              }
            } else {
              pushItem(cells[0], cells[1], cells.slice(2).join(' — '));
            }
          }
        }
      }
    }

    // Strategy 2: Sections/containers with curriculum headings containing lists or cards
    if (items.length === 0) {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, [class*="title"], [class*="header"]'));
      for (const heading of headings) {
        const hText = normalizeText(heading.innerText);
        if (!CURRICULUM_KEYWORDS.some((kw) => hText.includes(kw))) continue;

        const container = heading.closest('section, article, main, div') || document.body;
        const listItems = Array.from(container.querySelectorAll('li, [class*="accordion"], [class*="card"], [class*="item"]'));

        for (const li of listItems) {
          if (li.querySelectorAll('li').length > 0) continue; // skip outer wrapper lists
          const raw = li.innerText.replace(/\s+/g, ' ').trim();
          if (raw.length < 8 || raw.length > 400) continue;

          const parts = raw.split(/[:\-–—\n]/).map((p) => p.trim()).filter(Boolean);
          if (parts.length >= 2 && parts[0].length <= 40) {
            pushItem(parts[0], parts[1], parts.slice(2).join(' — '));
          } else {
            pushItem(`Topik ${items.length + 1}`, raw.slice(0, 180), raw.length > 180 ? raw.slice(180) : '');
          }
        }
      }
    }

    // Strategy 3: Pattern match lines mentioning "Minggu 1 / Pekan 1 / Modul 1 / Hari 1"
    if (items.length === 0) {
      const lines = (document.body?.innerText || '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length >= 8 && l.length <= 260);

      for (let i = 0; i < lines.length; i += 1) {
        const match = lines[i].match(/^((?:minggu|pekan|modul|hari|tahap|unit)\s*(?:ke-?)?\s*\d+[^:–-]{0,20})[:–-]?\s*(.*)$/i);
        if (match) {
          const label = match[1].trim();
          let topic = match[2].trim();
          let details = '';
          if (!topic && lines[i + 1]) {
            topic = lines[i + 1];
            if (lines[i + 2] && !/^(?:minggu|pekan|modul|hari)/i.test(lines[i + 2])) {
              details = lines[i + 2];
            }
          }
          if (topic) pushItem(label, topic, details);
        }
      }
    }

    return items;
  }

  function hasCurriculumSignalOnPage() {
    const text = normalizeText(document.body?.innerText || '').slice(0, 8000);
    let hits = 0;
    for (const kw of CURRICULUM_KEYWORDS) {
      if (text.includes(kw)) hits += 1;
    }
    return hits >= 2;
  }

  function updateCharCountersInToolbar(fields) {
    if (!toolbarHost?.shadowRoot || !fields) return;
    const shadow = toolbarHost.shadowRoot;
    const pairs = [
      ['cnt-uraian', fields.uraian.value.length],
      ['cnt-pembelajaran', fields.pembelajaran.value.length],
      ['cnt-kendala', fields.kendala.value.length]
    ];
    for (const [id, len] of pairs) {
      const el = shadow.getElementById(id);
      if (!el) continue;
      el.textContent = `${len}/225`;
      const chip = el.closest('.chip') || el;
      chip.classList.toggle('ok', len >= 100 && len <= 225);
      chip.classList.toggle('warn', len > 0 && (len < 100 || len > 225));
    }
  }

  async function refreshToolbarState() {
    if (!isCurrentInstance()) return;
    const date = detectPageDate();
    const res = await chrome.runtime.sendMessage({ type: 'GET_FULL_STATE', date });
    if (!isCurrentInstance() || !res?.ok) return;
    cachedState = res;

    if (!toolbarHost?.shadowRoot) return;
    const shadow = toolbarHost.shadowRoot;
    const select = shadow.getElementById('topic-select');
    const modeBadge = shadow.getElementById('mode-badge');
    const curriculumHint = shadow.getElementById('curriculum-hint');

    if (modeBadge) {
      const s = res.settings;
      const hasKey =
        (s.provider === 'kenari' && Boolean(s.kenariApiKey?.trim())) ||
        (s.provider === 'gemini' && Boolean(s.geminiApiKey?.trim())) ||
        (s.provider === 'openai' && Boolean(s.openaiApiKey?.trim()));
      if (s.mode === 'offline' || (s.mode === 'hybrid' && !hasKey)) {
        modeBadge.textContent = 'Mode: Offline';
      } else {
        modeBadge.textContent =
          s.provider === 'kenari'
            ? 'Mode: AI Kenari'
            : s.provider === 'gemini'
              ? 'Mode: AI Gemini'
              : 'Mode: AI OpenAI';
      }
    }

    if (select) {
      const selectedTopicId = restoredTopicId;
      restoredTopicId = '';
      select.innerHTML = '';
      if (res.curriculum.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Belum ada kurikulum (klik Scan atau isi di Popup)';
        select.appendChild(opt);
        if (curriculumHint) curriculumHint.hidden = false;
      } else {
        if (curriculumHint) curriculumHint.hidden = true;
        res.curriculum.forEach((item, idx) => {
          const opt = document.createElement('option');
          opt.value = item.id;
          const dateTag =
            item.startDate && item.endDate
              ? `[${formatShortDateID(item.startDate)}–${formatShortDateID(item.endDate)}] `
              : `${item.label} — `;
          opt.textContent = `${dateTag}${item.topic.slice(0, 62)}`;
          if (res.resolved?.index === idx) opt.selected = true;
          select.appendChild(opt);
        });
        if (res.curriculum.some((item) => item.id === selectedTopicId)) {
          select.value = selectedTopicId;
        }
      }
    }
  }

  function findLowestCommonAncestor(elA, elB) {
    const ancestorsA = new Set();
    let cur = elA;
    while (cur) {
      ancestorsA.add(cur);
      cur = cur.parentElement;
    }
    cur = elB;
    while (cur) {
      if (ancestorsA.has(cur)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function ensureFieldActionStyles() {
    if (document.getElementById('monev-field-actions-styles')) return;
    const style = document.createElement('style');
    style.id = 'monev-field-actions-styles';
    style.textContent = `
      [data-monev-field-actions] {
        display: block; width: 100%; flex: 0 0 100%; grid-column: 1 / -1; margin: 4px 0 0;
      }
      [data-monev-field-layout] {
        display: grid !important; grid-template-columns: minmax(0, 1fr) minmax(0, min(280px, 58%));
        grid-auto-flow: row dense;
      }
      [data-monev-field-layout] > :not([data-monev-field-actions]):not([data-monev-field-helper]) {
        grid-column: 1 / -1;
      }
      [data-monev-field-layout] > [data-monev-field-helper] {
        grid-column: 1; align-self: start; min-width: 0; margin-top: 8px;
      }
      [data-monev-field-layout] > [data-monev-field-actions] {
        grid-column: 2; width: auto; max-width: 100%; min-width: 0;
        justify-self: end; align-self: start;
      }
    `;
    document.head.appendChild(style);
  }

  function findFieldActionPlacement(textarea) {
    let outer = textarea;
    while (outer.parentElement && outer.parentElement !== document.body &&
           outer.parentElement.tagName !== 'FORM' &&
           outer.parentElement.querySelectorAll('textarea').length === 1) {
      outer = outer.parentElement;
    }

    const describedBy = (textarea.getAttribute('aria-describedby') || '').split(/\s+/);
    const helper = describedBy.map((id) => document.getElementById(id))
      .find((el) => el && outer.contains(el) && !el.contains(textarea)) ||
      outer.querySelector('.MuiFormHelperText-root') ||
      Array.from(outer.querySelectorAll('p, small, span, div')).find((el) =>
        !el.children.length && /^minimal\s+100\s+karakter\b/i.test(el.textContent.trim()));

    const layout = helper ? findLowestCommonAncestor(textarea, helper) : textarea.closest('.MuiFormControl-root');
    if (layout && layout !== textarea && layout.tagName !== 'LABEL' && outer.contains(layout)) {
      let helperChild = helper;
      while (helperChild && helperChild.parentElement !== layout) {
        helperChild = helperChild.parentElement;
      }
      return { container: layout, layout, helper: helperChild || null };
    }
    return { container: outer, layout: null, helper: null };
  }

  function clearFieldActionLayout(entry) {
    entry.layout?.removeAttribute('data-monev-field-layout');
    entry.helper?.removeAttribute('data-monev-field-helper');
  }

  function positionFieldActions(entry) {
    const { container, layout, helper } = findFieldActionPlacement(entry.textarea);
    if (entry.layout !== layout || entry.helper !== helper) {
      clearFieldActionLayout(entry);
      layout?.setAttribute('data-monev-field-layout', '');
      helper?.setAttribute('data-monev-field-helper', '');
      entry.layout = layout;
      entry.helper = helper;
    }

    if (entry.container !== container || !entry.host.isConnected) {
      if (container === entry.textarea || container.tagName === 'LABEL') {
        container.after(entry.host);
      } else {
        container.appendChild(entry.host);
      }
      entry.container = container;
    }
  }

  function mountFieldActions(field, textarea) {
    ensureFieldActionStyles();
    const host = document.createElement('div');
    host.dataset.monevFieldActions = field;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { all: initial; font: 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #475569; }
        .actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
        button {
          border: 1px solid #bfdbfe; background: #eff6ff; color: #1d4ed8;
          border-radius: 7px; padding: 5px 10px; font: inherit; font-weight: 600;
          cursor: pointer;
        }
        button:hover:not(:disabled) { background: #dbeafe; }
        button:disabled { opacity: .55; cursor: not-allowed; }
        button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
        .status { flex-basis: 100%; text-align: right; overflow-wrap: anywhere; }
        .status:empty { display: none; }
        .status.error { color: #991b1b; }
      </style>
      <div class="actions">
        <button type="button" id="expand" title="Kembangkan teks menjadi 100–225 karakter">Kembangkan</button>
        <button type="button" id="vary" title="Parafrasakan teks dengan makna yang sama, maksimal 225 karakter">Variasi</button>
        <span class="status" role="status" aria-live="polite"></span>
      </div>
    `;

    const buttons = Array.from(shadow.querySelectorAll('button'));
    const status = shadow.querySelector('.status');
    let busy = false;

    function updateButtons() {
      for (const button of buttons) {
        button.disabled = busy || !textarea.value.trim() || textarea.disabled || textarea.readOnly;
      }
    }

    function onInput() {
      if (!isCurrentInstance()) return;
      if (!busy) {
        status.textContent = '';
        status.classList.remove('error');
      }
      updateButtons();
      updateCharCountersInToolbar(findMonevFields());
    }

    async function rewrite(action) {
      const original = textarea.value;
      if (busy || !original.trim() || textarea.disabled || textarea.readOnly) return;

      busy = true;
      updateButtons();
      status.classList.remove('error');
      status.textContent = action === 'expand' ? 'Mengembangkan teks…' : 'Membuat variasi…';

      try {
        const res = await chrome.runtime.sendMessage({
          type: 'REWRITE_FIELD',
          field,
          action,
          text: original,
          date: detectPageDate(),
          topicId: toolbarHost?.shadowRoot?.getElementById('topic-select')?.value || '',
          maxLength: textarea.maxLength
        });
        if (!res?.ok) throw new Error(res?.error || 'Gagal menyunting teks.');

        if (!host.isConnected || !textarea.isConnected || findMonevFields()?.[field] !== textarea ||
            textarea.value !== original || textarea.disabled || textarea.readOnly) {
          status.textContent = 'Isi kolom telah berubah. Silakan coba lagi.';
          return;
        }

        setTextareaValue(textarea, res.text);
        status.textContent = `${res.text.length} karakter`;
      } catch (err) {
        status.classList.add('error');
        status.textContent = formatExtensionError(err);
      } finally {
        busy = false;
        updateButtons();
      }
    }

    for (const button of buttons) {
      button.setAttribute('aria-label', `${button.textContent} ${FIELD_RULES[field][0]}`);
      button.addEventListener('click', () => rewrite(button.id));
    }
    textarea.addEventListener('input', onInput);
    updateButtons();
    const entry = { textarea, host, onInput, updateButtons };
    positionFieldActions(entry);
    return entry;
  }

  function syncFieldActions(fields) {
    for (const [field, entry] of fieldActions) {
      if (fields?.[field] !== entry.textarea || !entry.host.isConnected || entry.textarea.readOnly) {
        entry.textarea.removeEventListener('input', entry.onInput);
        clearFieldActionLayout(entry);
        entry.host.remove();
        fieldActions.delete(field);
      }
    }

    for (const [field, textarea] of Object.entries(fields || {})) {
      if (textarea.readOnly) continue;
      if (!fieldActions.has(field)) {
        fieldActions.set(field, mountFieldActions(field, textarea));
      } else {
        const entry = fieldActions.get(field);
        positionFieldActions(entry);
        entry.updateButtons();
      }
    }
  }

  function injectFormToolbar(fields) {
    if (toolbarHost && document.contains(toolbarHost)) {
      updateCharCountersInToolbar(fields);
      return;
    }

    toolbarHost = document.createElement('div');
    toolbarHost.id = 'monev-maganghub-toolbar-host';
    toolbarHost.style.cssText =
      'display:block; width:100%; flex:0 0 100%; grid-column:1 / -1; margin:0 0 14px 0; z-index:9999;';

    const shadow = toolbarHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          display: block;
          width: 100%;
          box-sizing: border-box;
        }
        * { box-sizing: border-box; }
        .bar {
          background: #ffffff;
          border: 1px solid #dbeafe;
          border-radius: 12px;
          padding: 10px 14px;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
          color: #0f172a;
          width: 100%;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .title-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .brand-icon {
          width: 26px;
          height: 26px;
          border-radius: 7px;
          display: block;
          flex-shrink: 0;
        }
        .title {
          font-size: 13.5px;
          font-weight: 700;
          letter-spacing: -0.01em;
          color: #0f172a;
        }
        .header-right {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .badge {
          font-size: 11px;
          font-weight: 600;
          padding: 3px 8px;
          border-radius: 999px;
          background: #eff6ff;
          color: #1d4ed8;
          border: 1px solid #bfdbfe;
        }
        .btn-toggle {
          border: 1px solid #e2e8f0;
          background: #f8fafc;
          color: #475569;
          border-radius: 6px;
          padding: 3px 8px;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-toggle:hover { background: #e2e8f0; }
        .body {
          margin-top: 10px;
          padding-top: 10px;
          border-top: 1px solid #f1f5f9;
        }
        .body[hidden] { display: none; }
        .controls {
          display: grid;
          grid-template-columns: 1.2fr 1fr;
          gap: 8px;
          margin-bottom: 8px;
        }
        @media (max-width: 640px) {
          .controls { grid-template-columns: 1fr; }
        }
        select, input {
          width: 100%;
          min-width: 0;
          padding: 7px 10px;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          font-size: 12.5px;
          background: #fff;
          color: #0f172a;
          outline: none;
        }
        select:focus, input:focus {
          border-color: #2563eb;
          box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15);
        }
        .actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        button {
          border: none;
          border-radius: 8px;
          padding: 7px 12px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: transform 0.08s ease, opacity 0.15s ease, background 0.15s ease;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        button:active { transform: scale(0.98); }
        button:disabled { opacity: 0.6; cursor: not-allowed; }
        .btn-primary {
          background: #1d4ed8;
          color: #ffffff;
        }
        .btn-primary:hover:not(:disabled) {
          background: #1e40af;
        }
        .btn-secondary {
          background: #eff6ff;
          color: #1d4ed8;
          border: 1px solid #bfdbfe;
        }
        .btn-secondary:hover:not(:disabled) {
          background: #dbeafe;
          border-color: #93c5fd;
        }
        .counters {
          margin-left: auto;
          display: flex;
          gap: 5px;
          flex-wrap: wrap;
          font-size: 11.5px;
          font-variant-numeric: tabular-nums;
        }
        .chip {
          padding: 3px 8px;
          border-radius: 6px;
          background: #f1f5f9;
          color: #334155;
          font-weight: 600;
        }
        .chip.ok { background: #dcfce7; color: #166534; }
        .chip.warn { background: #fef3c7; color: #92400e; }
        .status {
          margin-top: 8px;
          font-size: 12px;
          color: #475569;
        }
        .status.error { color: #991b1b; }
        .status.success { color: #166534; }
        .hint {
          margin-bottom: 8px;
          padding: 7px 10px;
          border-radius: 8px;
          background: #fefce8;
          border: 1px solid #fde68a;
          font-size: 12px;
          color: #854d0e;
        }
      </style>
      <div class="bar" role="region" aria-label="Monev MagangHub Generator">
        <div class="header">
          <div class="title-wrap">
            <img src="${chrome.runtime.getURL('icons/icon-48.png')}" alt="Logo Monev MagangHub" class="brand-icon" width="26" height="26" />
            <span class="title">Monev MagangHub Generator</span>
          </div>
          <div class="header-right">
            <span class="badge" id="mode-badge">Memuat...</span>
            <button type="button" class="btn-toggle" id="btn-open-panel" title="Buka Panel Pengaturan & Kurikulum">Panel</button>
            <button type="button" class="btn-toggle" id="btn-toggle" aria-expanded="true">Sembunyikan ▴</button>
          </div>
        </div>
        <div class="body" id="toolbar-body">
          <div class="hint" id="curriculum-hint" hidden>
            Kurikulum belum tersimpan. Buka halaman Kurikulum di MagangHub lalu klik "Scan Kurikulum" atau tambahkan lewat ikon ekstensi.
          </div>
          <div class="controls">
            <select id="topic-select" aria-label="Pilih topik kurikulum"></select>
            <input id="note-input" type="text" placeholder="Catatan kegiatan hari ini (opsional)" aria-label="Catatan singkat hari ini" title="Catatan akan digabungkan dengan topik kurikulum yang dipilih" />
          </div>
          <div class="actions">
            <button type="button" class="btn-primary" id="btn-generate">
              <svg width="14" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3l1.9 5.8L20 10.7l-5 3.6 1.9 5.7L12 16.4 7.1 20 9 14.3 4 10.7l6.1-1.9L12 3z"/>
              </svg>
              <span>Generate &amp; Isi Form</span>
            </button>
            <button type="button" class="btn-secondary" id="btn-vary">
              <svg width="14" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
                <path d="M3 3v5h5"/>
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>
                <path d="M16 16h5v5"/>
              </svg>
              <span>Variasi</span>
            </button>
            <div class="counters">
              <span class="chip" title="Uraian aktivitas (100–225 karakter)">Uraian: <span id="cnt-uraian">0/225</span></span>
              <span class="chip" title="Pembelajaran yang diperoleh (100–225 karakter)">Belajar: <span id="cnt-pembelajaran">0/225</span></span>
              <span class="chip" title="Kendala yang dialami (100–225 karakter)">Kendala: <span id="cnt-kendala">0/225</span></span>
            </div>
          </div>
          <div class="status" id="status-line">
            Hasil hanya diisi ke form, silakan cek kembali lalu klik Kirim secara manual.
          </div>
        </div>
      </div>
    `;

    // Place cleanly ABOVE the entire form / common container of the 3 textareas
    // so it NEVER sits inside a single textarea's bordered flex wrapper
    const formEl = fields.uraian.closest('form');
    const lca = findLowestCommonAncestor(fields.uraian, fields.pembelajaran);
    const mountContainer = formEl || lca;

    if (mountContainer && mountContainer.parentElement) {
      if (formEl) {
        formEl.insertBefore(toolbarHost, formEl.firstChild);
      } else {
        mountContainer.parentElement.insertBefore(toolbarHost, mountContainer);
      }
    } else {
      const anchor = fields.uraian.parentElement || fields.uraian;
      anchor.parentElement.insertBefore(toolbarHost, anchor);
    }

    // Wire floating panel launcher button in toolbar header
    const btnOpenPanel = shadow.getElementById('btn-open-panel');
    btnOpenPanel?.addEventListener('click', async () => {
      try {
        await chrome.runtime.sendMessage({ type: 'TOGGLE_FLOATING_PANEL' });
      } catch {
        // Ignore if service worker is temporarily unavailable
      }
    });

    // Wire collapse/expand toggle
    const btnToggle = shadow.getElementById('btn-toggle');
    const toolbarBody = shadow.getElementById('toolbar-body');
    btnToggle.addEventListener('click', () => {
      const isHidden = toolbarBody.hidden;
      toolbarBody.hidden = !isHidden;
      btnToggle.setAttribute('aria-expanded', String(isHidden));
      btnToggle.textContent = isHidden ? 'Sembunyikan ▴' : 'Buka ▾';
    });

    const btnGenerate = shadow.getElementById('btn-generate');
    const btnVary = shadow.getElementById('btn-vary');
    const select = shadow.getElementById('topic-select');
    const noteInput = shadow.getElementById('note-input');
    noteInput.value = restoredNote;
    restoredNote = '';
    const statusLine = shadow.getElementById('status-line');

    function setStatus(text, type = '') {
      statusLine.className = `status ${type}`.trim();
      statusLine.textContent = text;
    }

    async function handleGenerate(isVariation) {
      if (isVariation) variationCounter += 1;
      btnGenerate.disabled = true;
      btnVary.disabled = true;
      setStatus('Sedang membuat laporan sesuai kurikulum...');

      try {
        const res = await chrome.runtime.sendMessage({
          type: 'GENERATE_REPORT',
          date: detectPageDate(),
          topicId: select.value || '',
          userNote: noteInput.value || '',
          variation: variationCounter
        });

        if (!res?.ok) {
          throw new Error(res?.error || 'Gagal generate laporan.');
        }
        if (!isCurrentInstance()) return;

        const fillResult = await fillMonevFields(res.report);
        if (!fillResult.ok) {
          throw new Error(fillResult.error);
        }

        const engineLabel =
          res.report.engine === 'ai-kenari'
            ? 'AI Kenari'
            : res.report.engine === 'ai-gemini'
              ? 'AI Gemini'
              : res.report.engine === 'ai-openai'
                ? 'AI OpenAI'
                : 'Offline';

        const fallbackNote = res.report.fallbackReason
          ? ` (Fallback offline: ${res.report.fallbackReason.slice(0, 80)})`
          : '';

        setStatus(
          `Berhasil diisi (${engineLabel})${fallbackNote}. Silakan periksa dan kirim manual.`,
          'success'
        );
      } catch (err) {
        setStatus(`Gagal: ${formatExtensionError(err)}`, 'error');
      } finally {
        btnGenerate.disabled = false;
        btnVary.disabled = false;
      }
    }

    btnGenerate.addEventListener('click', () => handleGenerate(false));
    btnVary.addEventListener('click', () => handleGenerate(true));

    updateCharCountersInToolbar(fields);
    refreshToolbarState().catch((err) => setStatus(formatExtensionError(err), 'error'));
  }

  /**
   * Show a subtle floating "Scan Kurikulum" pill on non-form MagangHub pages
   * when curriculum content is detected.
   */
  function maybeShowCurriculumScanPill() {
    if (findMonevFields()) {
      if (scanPillHost) {
        scanPillHost.remove();
        scanPillHost = null;
      }
      return;
    }

    if (!hasCurriculumSignalOnPage()) return;
    if (scanPillHost && document.contains(scanPillHost)) return;

    const previewItems = extractCurriculumFromPage();
    if (previewItems.length === 0) return;

    scanPillHost = document.createElement('div');
    scanPillHost.id = 'monev-curriculum-scan-pill';
    const isPwa = isPwaStandaloneMode();
    scanPillHost.style.cssText = isPwa
      ? 'position:fixed; bottom:78px; right:74px; z-index:2147483640;'
      : 'position:fixed; bottom:20px; right:20px; z-index:2147483640;';

    const shadow = scanPillHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        .pill {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          display: flex;
          align-items: center;
          gap: 8px;
          background: #1e293b;
          color: #f8fafc;
          padding: 10px 14px;
          border-radius: 999px;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
          font-size: 12.5px;
        }
        button {
          border: none;
          border-radius: 999px;
          padding: 5px 11px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .save-btn {
          background: #38bdf8;
          color: #0f172a;
        }
        .close-btn {
          background: transparent;
          color: #94a3b8;
          padding: 2px 6px;
          font-size: 14px;
        }
      </style>
      <div class="pill">
        <span id="pill-text">📚 Terdeteksi ${previewItems.length} topik kurikulum</span>
        <button type="button" class="save-btn" id="pill-save">Simpan</button>
        <button type="button" class="close-btn" id="pill-close" aria-label="Tutup">&times;</button>
      </div>
    `;

    document.body.appendChild(scanPillHost);

    shadow.getElementById('pill-save').addEventListener('click', async () => {
      const freshItems = extractCurriculumFromPage();
      const res = await chrome.runtime.sendMessage({
        type: 'SAVE_CURRICULUM',
        items: freshItems,
        merge: true
      });
      const textEl = shadow.getElementById('pill-text');
      const saveBtn = shadow.getElementById('pill-save');
      if (res?.ok) {
        textEl.textContent = `✓ ${freshItems.length} topik kurikulum tersimpan!`;
        saveBtn.style.display = 'none';
        setTimeout(() => {
          scanPillHost?.remove();
          scanPillHost = null;
        }, 2500);
      }
    });

    shadow.getElementById('pill-close').addEventListener('click', () => {
      scanPillHost?.remove();
      scanPillHost = null;
    });
  }

  function isPwaStandaloneMode() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches
    );
  }

  /**
   * In installed PWA windows (where browser toolbar pinning is unavailable),
   * show a compact floating launcher button above the bottom nav to toggle the main panel.
   */
  function maybeMountPwaLauncher() {
    if (!isPwaStandaloneMode()) return;
    if (pwaLauncherHost && document.contains(pwaLauncherHost)) return;

    pwaLauncherHost = document.createElement('div');
    pwaLauncherHost.id = 'monev-pwa-panel-launcher';
    pwaLauncherHost.style.cssText =
      'position:fixed; bottom:78px; right:18px; z-index:2147483641;';

    const shadow = pwaLauncherHost.attachShadow({ mode: 'open' });
    const logoUrl = chrome.runtime.getURL('icons/icon-48.png');
    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .fab {
          appearance: none;
          width: 44px;
          height: 44px;
          padding: 0;
          border-radius: 13px;
          border: 1px solid rgba(15, 23, 42, 0.1);
          background: #ffffff;
          box-shadow:
            0 10px 24px rgba(15, 23, 42, 0.18),
            0 2px 6px rgba(15, 23, 42, 0.08);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: transform 0.14s ease, box-shadow 0.15s ease, border-color 0.15s ease;
        }
        .fab:hover {
          transform: translateY(-1px);
          border-color: #93c5fd;
          box-shadow:
            0 14px 28px rgba(15, 23, 42, 0.22),
            0 4px 10px rgba(29, 78, 216, 0.14);
        }
        .fab:active {
          transform: scale(0.96);
        }
        .fab:focus-visible {
          outline: 2px solid #1d4ed8;
          outline-offset: 2px;
        }
        .fab img {
          width: 26px;
          height: 26px;
          border-radius: 7px;
          display: block;
          pointer-events: none;
        }
      </style>
      <button
        type="button"
        class="fab"
        id="pwa-fab"
        aria-label="Buka Panel Monev MagangHub Generator"
        title="Buka Monev MagangHub Generator"
      >
        <img src="${logoUrl}" alt="" width="26" height="26" />
      </button>
    `;

    document.body.appendChild(pwaLauncherHost);

    shadow.getElementById('pwa-fab').addEventListener('click', async () => {
      try {
        await chrome.runtime.sendMessage({ type: 'TOGGLE_FLOATING_PANEL' });
      } catch {
        // Ignore if service worker is restarting
      }
    });
  }

  function scanAndMount() {
    if (!isCurrentInstance()) {
      observer?.disconnect();
      for (const entry of fieldActions.values()) {
        entry.textarea.removeEventListener('input', entry.onInput);
      }
      return;
    }
    maybeMountPwaLauncher();
    const fields = findMonevFields();
    syncFieldActions(fields);
    if (fields) {
      injectFormToolbar(fields);
    } else {
      if (toolbarHost && !document.contains(toolbarHost)) {
        toolbarHost = null;
      }
      maybeShowCurriculumScanPill();
    }
  }

  // Listen to messages from Popup
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isCurrentInstance()) return false;
    (async () => {
      try {
        switch (message?.type) {
          case 'GET_PAGE_STATUS': {
            const fields = findMonevFields();
            sendResponse({
              ok: true,
              isMagangHub: window.location.hostname.includes('maganghub.kemnaker.go.id'),
              formDetected: Boolean(fields),
              detectedDate: detectPageDate(),
              url: window.location.href
            });
            break;
          }

          case 'FILL_FORM': {
            const result = await fillMonevFields(message.report);
            sendResponse(result);
            break;
          }

          case 'SCAN_CURRICULUM': {
            const items = extractCurriculumFromPage();
            sendResponse({ ok: true, items });
            break;
          }

          case 'REFRESH_TOOLBAR': {
            await refreshToolbarState();
            sendResponse({ ok: true });
            break;
          }

          default:
            sendResponse({ ok: false, error: 'Unknown content message' });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Content script error' });
      }
    })();

    return true;
  });

  // Initial mount + MutationObserver for SPA route changes
  scanAndMount();

  observer = new MutationObserver(() => {
    if (observerTimer) clearTimeout(observerTimer);
    observerTimer = setTimeout(() => {
      scanAndMount();
    }, 350);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'readonly']
  });
})();
