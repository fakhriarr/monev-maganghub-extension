// Floating rounded Shadow DOM panel toggled by clicking the extension icon
(() => {
  const HOST_ID = 'monev-maganghub-floating-panel';
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (typeof existing.__monevClose === 'function') {
      existing.__monevClose();
    } else {
      existing.remove();
    }
    return;
  }

  const PANEL_WIDTH = 396;
  const HEADER_BAR_HEIGHT = 26;
  const VIEWPORT_MARGIN = 12;
  const MIN_IFRAME_HEIGHT = 360;
  const MAX_IFRAME_HEIGHT = 610;

  const extensionOrigin = new URL(chrome.runtime.getURL('')).origin;
  const iframeSrc = chrome.runtime.getURL('popup/popup.html?floating=1');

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
      .panel-shell {
        position: fixed;
        top: ${VIEWPORT_MARGIN}px;
        left: 0;
        width: min(${PANEL_WIDTH}px, calc(100vw - ${VIEWPORT_MARGIN * 2}px));
        background: #ffffff;
        border-radius: 16px;
        overflow: hidden;
        box-shadow:
          0 20px 50px rgba(15, 23, 42, 0.22),
          0 4px 16px rgba(15, 23, 42, 0.1),
          0 0 0 1px rgba(15, 23, 42, 0.08);
        pointer-events: auto;
        display: flex;
        flex-direction: column;
        opacity: 0;
        transform: translateY(-8px) scale(0.985);
        transform-origin: top right;
        transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .panel-shell.open {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      @media (prefers-reduced-motion: reduce) {
        .panel-shell {
          transition: none;
          transform: none;
        }
      }
      .top-bar {
        position: relative;
        height: ${HEADER_BAR_HEIGHT}px;
        background: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0 8px;
        flex-shrink: 0;
      }
      .drag-handle {
        appearance: none;
        border: none;
        background: transparent;
        width: 100%;
        height: 100%;
        padding: 0 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: grab;
        touch-action: none;
        -webkit-user-select: none;
        user-select: none;
        outline: none;
      }
      .drag-handle:focus-visible .grip-pill {
        background: #2563eb;
        box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.22);
      }
      .drag-handle.dragging {
        cursor: grabbing;
      }
      .grip-pill {
        width: 38px;
        height: 4px;
        border-radius: 999px;
        background: #cbd5e1;
        transition: background 0.15s ease, width 0.15s ease;
      }
      .drag-handle:hover .grip-pill,
      .drag-handle.dragging .grip-pill {
        background: #94a3b8;
        width: 46px;
      }
      .close-btn {
        position: absolute;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        width: 22px;
        height: 22px;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: #64748b;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .close-btn:hover {
        background: #f1f5f9;
        color: #0f172a;
      }
      .close-btn:focus-visible {
        outline: 2px solid #2563eb;
        outline-offset: 1px;
      }
      .frame-wrap {
        width: 100%;
        background: #f4f6f9;
        line-height: 0;
      }
      iframe {
        display: block;
        width: 100%;
        height: 540px;
        border: none;
        background: #f4f6f9;
        transition: height 0.14s ease;
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
    </style>
    <div class="panel-shell" role="dialog" aria-label="Monev MagangHub Generator">
      <div class="top-bar">
        <button
          type="button"
          class="drag-handle"
          id="drag-handle"
          aria-label="Geser panel. Gunakan tombol panah untuk memindahkan."
          title="Geser panel"
        >
          <span class="grip-pill" aria-hidden="true"></span>
        </button>
        <button type="button" class="close-btn" id="close-btn" aria-label="Tutup panel" title="Tutup (Esc)">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18"/>
            <path d="m6 6 12 12"/>
          </svg>
        </button>
      </div>
      <div class="frame-wrap">
        <iframe
          id="panel-frame"
          src="${iframeSrc}"
          title="Monev MagangHub Generator"
          allow="clipboard-write"
        ></iframe>
      </div>
      <div class="visually-hidden" id="live-status" aria-live="polite"></div>
    </div>
  `;

  document.documentElement.appendChild(host);

  const shell = shadow.querySelector('.panel-shell');
  const dragHandle = shadow.getElementById('drag-handle');
  const closeBtn = shadow.getElementById('close-btn');
  const iframe = shadow.getElementById('panel-frame');
  const liveStatus = shadow.getElementById('live-status');

  let isClosing = false;
  let hasCustomPosition = false;
  let currentLeft = Math.max(
    VIEWPORT_MARGIN,
    window.innerWidth - Math.min(PANEL_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2) - 16
  );
  let currentTop = VIEWPORT_MARGIN;
  let offsetX = 0;
  let offsetY = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let liveClearTimer = null;

  function clampAndPosition(left, top) {
    const shellWidth = shell.offsetWidth || PANEL_WIDTH;
    const shellHeight = shell.offsetHeight || 560;
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - shellWidth - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - shellHeight - VIEWPORT_MARGIN);

    currentLeft = Math.max(VIEWPORT_MARGIN, Math.min(left, maxLeft));
    currentTop = Math.max(VIEWPORT_MARGIN, Math.min(top, maxTop));

    shell.style.left = `${Math.round(currentLeft)}px`;
    shell.style.top = `${Math.round(currentTop)}px`;
  }

  function applyIframeHeight(requestedHeight) {
    const availableMax = Math.max(
      MIN_IFRAME_HEIGHT,
      Math.min(MAX_IFRAME_HEIGHT, window.innerHeight - HEADER_BAR_HEIGHT - VIEWPORT_MARGIN * 2)
    );
    const nextHeight = Math.max(
      MIN_IFRAME_HEIGHT,
      Math.min(Math.ceil(Number(requestedHeight) || 520), availableMax)
    );
    iframe.style.height = `${nextHeight}px`;

    if (hasCustomPosition) {
      clampAndPosition(currentLeft, currentTop);
    } else {
      const shellWidth = shell.offsetWidth || PANEL_WIDTH;
      clampAndPosition(window.innerWidth - shellWidth - 16, VIEWPORT_MARGIN);
    }
  }

  function announce(text) {
    if (!liveStatus) return;
    liveStatus.textContent = text;
    if (liveClearTimer) clearTimeout(liveClearTimer);
    liveClearTimer = setTimeout(() => {
      liveStatus.textContent = '';
    }, 1000);
  }

  function closePanel() {
    if (isClosing) return;
    isClosing = true;
    window.removeEventListener('message', onWindowMessage);
    window.removeEventListener('keydown', onWindowKeyDown);
    window.removeEventListener('resize', onWindowResize);
    if (liveClearTimer) clearTimeout(liveClearTimer);

    shell.classList.remove('open');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      host.remove();
    } else {
      setTimeout(() => host.remove(), 160);
    }
  }

  host.__monevClose = closePanel;

  // Initial position + entrance animation
  clampAndPosition(currentLeft, currentTop);
  requestAnimationFrame(() => {
    shell.classList.add('open');
  });

  // Pointer drag via dedicated handle with pointer capture
  dragHandle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const rect = shell.getBoundingClientRect();
    offsetX = event.clientX - rect.left;
    offsetY = event.clientY - rect.top;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragHandle.setPointerCapture(event.pointerId);
    iframe.style.pointerEvents = 'none';
  });

  dragHandle.addEventListener('pointermove', (event) => {
    if (!dragHandle.hasPointerCapture(event.pointerId)) return;
    const dx = Math.abs(event.clientX - dragStartX);
    const dy = Math.abs(event.clientY - dragStartY);
    if (dx > 3 || dy > 3) {
      dragHandle.classList.add('dragging');
      hasCustomPosition = true;
      clampAndPosition(event.clientX - offsetX, event.clientY - offsetY);
    }
  });

  dragHandle.addEventListener('lostpointercapture', () => {
    dragHandle.classList.remove('dragging');
    iframe.style.pointerEvents = '';
  });

  // Keyboard movement on drag handle
  dragHandle.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 40 : 16;
    let dx = 0;
    let dy = 0;
    let label = '';

    if (event.key === 'ArrowLeft') {
      dx = -step;
      label = 'Panel digeser ke kiri';
    } else if (event.key === 'ArrowRight') {
      dx = step;
      label = 'Panel digeser ke kanan';
    } else if (event.key === 'ArrowUp') {
      dy = -step;
      label = 'Panel digeser ke atas';
    } else if (event.key === 'ArrowDown') {
      dy = step;
      label = 'Panel digeser ke bawah';
    } else {
      return;
    }

    event.preventDefault();
    hasCustomPosition = true;
    clampAndPosition(currentLeft + dx, currentTop + dy);
    announce(label);
  });

  closeBtn.addEventListener('click', closePanel);

  function onWindowMessage(event) {
    if (event.origin !== extensionOrigin) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'MONEV_FLOATING_CLOSE') {
      closePanel();
    } else if (data.type === 'MONEV_FLOATING_RESIZE' && typeof data.height === 'number') {
      applyIframeHeight(data.height);
    }
  }

  function onWindowKeyDown(event) {
    if (event.key === 'Escape') {
      closePanel();
    }
  }

  function onWindowResize() {
    applyIframeHeight(parseInt(iframe.style.height, 10) || 540);
  }

  window.addEventListener('message', onWindowMessage);
  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('resize', onWindowResize);
})();
