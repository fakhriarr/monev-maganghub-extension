// In-tab rounded floating reminder popup (Shadow DOM) triggered by scheduled presensi alarm
(() => {
  const HOST_ID = 'monev-maganghub-reminder-toast';
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    existing.remove();
  }

  const now = new Date();
  const timeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const logoUrl = chrome.runtime.getURL('icons/icon-48.png');

  const panelOpen = Boolean(document.getElementById('monev-maganghub-floating-panel'));
  const placeBesidePanel = panelOpen && window.innerWidth >= 820;
  const placeBottom = panelOpen && !placeBesidePanel;

  const posStyle = placeBesidePanel
    ? 'top: 16px; right: 428px;'
    : placeBottom
      ? 'bottom: 16px; right: 16px;'
      : 'top: 16px; right: 16px;';

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText =
    'position:fixed; top:0; left:0; width:0; height:0; z-index:2147483647; pointer-events:none;';

  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      * {
        box-sizing: border-box;
      }
      .toast {
        position: fixed;
        ${posStyle}
        width: min(356px, calc(100vw - 24px));
        background: #ffffff;
        color: #0f172a;
        border-radius: 16px;
        padding: 14px 15px;
        box-shadow:
          0 20px 48px rgba(15, 23, 42, 0.24),
          0 4px 16px rgba(15, 23, 42, 0.1),
          0 0 0 1px rgba(15, 23, 42, 0.08);
        pointer-events: auto;
        opacity: 0;
        transform: translateY(-10px) scale(0.975);
        transform-origin: top right;
        transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
        -webkit-font-smoothing: antialiased;
      }
      .toast.open {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      @media (prefers-reduced-motion: reduce) {
        .toast {
          transition: none;
          transform: none;
        }
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .brand-icon {
        width: 30px;
        height: 30px;
        border-radius: 8px;
        display: block;
        flex-shrink: 0;
      }
      .title-group {
        min-width: 0;
      }
      .title {
        font-size: 14px;
        font-weight: 700;
        letter-spacing: -0.015em;
        color: #0f172a;
        line-height: 1.25;
      }
      .meta {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 2px;
        font-size: 12px;
        color: #475569;
        font-variant-numeric: tabular-nums;
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #d97706;
        flex-shrink: 0;
      }
      .close-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: #64748b;
        width: 26px;
        height: 26px;
        border-radius: 999px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      .close-btn:hover {
        background: #f1f5f9;
        color: #0f172a;
      }
      .close-btn:focus-visible {
        outline: 2px solid #1d4ed8;
        outline-offset: 1px;
      }
      .message {
        margin: 10px 0 13px;
        font-size: 13px;
        line-height: 1.45;
        color: #334155;
      }
      .actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .btn {
        appearance: none;
        border: 1px solid transparent;
        border-radius: 9px;
        height: 36px;
        padding: 0 13px;
        font-size: 13px;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        white-space: nowrap;
        transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }
      .btn:focus-visible {
        outline: 2px solid #1d4ed8;
        outline-offset: 2px;
      }
      .btn-primary {
        background: #1d4ed8;
        color: #ffffff;
        flex: 1;
      }
      .btn-primary:hover {
        background: #1e40af;
      }
      .btn-secondary {
        background: #f8fafc;
        color: #334155;
        border-color: #cbd5e1;
      }
      .btn-secondary:hover {
        background: #f1f5f9;
        border-color: #94a3b8;
        color: #0f172a;
      }
    </style>
    <div class="toast" role="dialog" aria-label="Pengingat Presensi Monev MagangHub">
      <div class="head">
        <div class="brand">
          <img src="${logoUrl}" alt="Logo Monev MagangHub" class="brand-icon" width="30" height="30" />
          <div class="title-group">
            <div class="title">Pengingat Presensi</div>
            <div class="meta">
              <span class="dot" aria-hidden="true"></span>
              <span>Monev MagangHub · ${timeLabel}</span>
            </div>
          </div>
        </div>
        <button type="button" class="close-btn" id="toast-close" aria-label="Tutup pengingat" title="Tutup (Esc)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18"/>
            <path d="m6 6 12 12"/>
          </svg>
        </button>
      </div>
      <p class="message">
        Waktunya cek presensi dan isi laporan harian di halaman Riwayat Monev MagangHub.
      </p>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="toast-open">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M15 3h6v6"/>
            <path d="M10 14 21 3"/>
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
          </svg>
          <span>Buka Riwayat Monev</span>
        </button>
        <button type="button" class="btn btn-secondary" id="toast-later">Nanti Saja</button>
      </div>
    </div>
  `;

  document.documentElement.appendChild(host);

  const toast = shadow.querySelector('.toast');
  const btnOpen = shadow.getElementById('toast-open');
  const btnLater = shadow.getElementById('toast-later');
  const btnClose = shadow.getElementById('toast-close');

  let closing = false;
  function closeToast() {
    if (closing) return;
    closing = true;
    window.removeEventListener('keydown', onKeyDown);
    toast.classList.remove('open');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      host.remove();
    } else {
      setTimeout(() => host.remove(), 180);
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      closeToast();
    }
  }

  btnOpen.addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'OPEN_RIWAYAT_TAB' });
    } catch {
      window.open('https://monev.maganghub.kemnaker.go.id/dashboard/riwayat', '_blank', 'noopener');
    }
    closeToast();
  });

  btnLater.addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'DISMISS_REMINDER_BADGE' });
    } catch {
      // Ignore messaging errors
    }
    closeToast();
  });

  btnClose.addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'DISMISS_REMINDER_BADGE' });
    } catch {
      // Ignore messaging errors
    }
    closeToast();
  });
  window.addEventListener('keydown', onKeyDown);

  requestAnimationFrame(() => {
    toast.classList.add('open');
  });
})();
