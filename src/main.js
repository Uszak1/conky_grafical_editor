const GROUP_COLORS = [
  { id: 'red', label: 'Czerwony', hex: '#e06c75' },
  { id: 'orange', label: 'Pomarańczowy', hex: '#d19a66' },
  { id: 'yellow', label: 'Żółty', hex: '#e5c07b' },
  { id: 'green', label: 'Zielony', hex: '#98c379' },
  { id: 'cyan', label: 'Turkusowy', hex: '#56b6c2' },
  { id: 'blue', label: 'Niebieski', hex: '#61afef' },
  { id: 'purple', label: 'Fioletowy', hex: '#c678dd' },
  { id: 'pink', label: 'Różowy', hex: '#ff5c8a' },
];

const state = {
  theme: null,
  config: null,
  desktop: { width: 1920, height: 1080, wallpaper: 'preset:dusk' },
  blocksLib: [],
  placed: [],
  selectedIds: [],
  selectedId: null,
  scale: 0.5,
  fitScale: 0.5,
  zoomMode: 'fit',
  zoom: 0.5,
  panX: 0,
  panY: 0,
  tool: 'select',
  conkyFrame: { x: 0, y: 0, w: 1335, h: 800 },
  editor: { active: false, isNew: false, originalId: null, draft: null },
  ui: {
    leftCollapsed: false,
    leftWidth: 330,
    detailsOpen: false,
  },
  dragActive: false,
  clipboard: null,
  projectPath: null,
  lastExportType: null,
  dirty: false,
  defaultInterface: 'wlan0',
};

const history = { undo: [], redo: [], max: 30 };
let allowClose = false;

const WALLPAPER_PRESETS = {
  'preset:dusk':
    'linear-gradient(160deg, #2c3e50 0%, #4a6fa5 42%, #6b8cce 68%, #d9a066 100%)',
  'preset:dark':
    'linear-gradient(160deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
  'preset:light':
    'linear-gradient(160deg, #d7e1ec 0%, #a9c1d9 50%, #7e9bb8 100%)',
  'preset:mountains':
    'linear-gradient(180deg, #1b2a41 0%, #3a5a78 35%, #6d8ea0 55%, #2f4858 100%)',
};

const DEFAULT_CONFIG_FALLBACK = {
  alignment: 'top_middle', gap_x: 0, gap_y: 0,
  minimum_width: 1335, minimum_height: 800,
  update_interval: 1.0, default_color: '',
  background: true, own_window_transparent: true, use_xft: true,
  dpi: 72,
};
const DEFAULT_DESKTOP_FALLBACK = { width: 1920, height: 1080, wallpaper: 'preset:dusk' };
const DEFAULT_THEME_FALLBACK = { colors: {}, fonts: {}, default_font: 'DejaVu Sans Mono:size=12' };

function $(id) { return document.getElementById(id); }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

let toastTimer = null;
function showToast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

function groupInfo(groupId) {
  return GROUP_COLORS.find((g) => g.id === groupId) || null;
}

/* =========================== INIT =========================== */

async function init() {
  let defaults = null;
  try {
    const res = await fetch('blocks.json', { cache: 'no-store' });
    defaults = await res.json();
  } catch (err) {
    console.error(err);
    showToast('Nie udało się wczytać blocks.json: ' + err.message);
  }

  state.theme = deepClone(defaults?.theme || DEFAULT_THEME_FALLBACK);
  state.config = deepClone(defaults?.config || DEFAULT_CONFIG_FALLBACK);
  state.desktop = deepClone(defaults?.desktop || DEFAULT_DESKTOP_FALLBACK);
  state.blocksLib = deepClone(defaults?.blocks || []);

  try {
    if (window.__TAURI__?.core) {
      const savedJson = await window.__TAURI__.core.invoke('load_default_config');
      if (savedJson) {
        const saved = JSON.parse(savedJson);
        if (saved.theme) {
          state.theme = {
            ...DEFAULT_THEME_FALLBACK,
            ...state.theme,
            ...saved.theme,
            colors: { ...(state.theme.colors || {}), ...(saved.theme.colors || {}) },
            fonts: { ...(state.theme.fonts || {}), ...(saved.theme.fonts || {}) },
          };
        }
        if (saved.config) {
          state.config = { ...state.config, ...saved.config };
        }
        if (saved.desktop) {
          state.desktop = { ...state.desktop, ...saved.desktop };
        }
        if (Array.isArray(saved.blocksLib)) {
          const merged = [...state.blocksLib];
          for (const b of saved.blocksLib) {
            const idx = merged.findIndex((x) => x.id === b.id);
            if (idx >= 0) merged[idx] = b;
            else merged.push(b);
          }
          state.blocksLib = merged;
        }
      }
    }
  } catch (err) {
    console.warn('Nie udało się wczytać default-config:', err);
  }

  // Wykryj interfejs sieciowy (raz, przy starcie)
  try {
    if (window.__TAURI__?.core) {
      const iface = await window.__TAURI__.core.invoke('detect_network_interface');
      if (iface && typeof iface === 'string') {
        state.defaultInterface = iface;
        console.log('[init] Wykryty interfejs sieciowy:', iface);
      }
    }
  } catch (err) {
    console.warn('Nie udało się wykryć interfejsu sieciowego:', err);
  }

  renderPalette();
  renderGroupSwatches();
  setupPanels();
  setupToolbar();
  setupArrangeBar();
  setupCanvasEvents();
  setupSettingsModal();
  setupBlockEditor();
  setupToolStrip();
  setupKeyboardShortcuts();
  setupCloseHandler();
  startAutoSave();

  fitToViewport();
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => fitToViewport());
    ro.observe($('canvas-viewport'));
  }
  window.addEventListener('resize', () => fitToViewport());
  window.addEventListener('beforeunload', () => {
    if (state.dirty) persistDefaultConfig(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.dirty) {
      persistDefaultConfig(true);
    }
  });

  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
}

/* =========================== PERSIST =========================== */

async function persistDefaultConfig(silent = true, explicitPathNote = false) {
  try {
    if (!window.__TAURI__?.core) return null;
    const payload = {
      version: 1,
      desktop: state.desktop,
      config: state.config,
      theme: state.theme,
      blocksLib: state.blocksLib,
    };
    const path = await window.__TAURI__.core.invoke('save_default_config', {
      content: JSON.stringify(payload, null, 2),
    });
    state.dirty = false;
    if (!silent) {
      showToast('Zapisano domyślną konfigurację: ' + path);
    }
    if (explicitPathNote) {
      const note = $('settings-path-note');
      if (note) note.textContent = 'Domyślna konfiguracja: ' + path;
    }
    return path;
  } catch (err) {
    console.warn('persistDefaultConfig error', err);
    if (!silent) showToast('Nie udało się zapisać domyślnej konfiguracji: ' + err);
    return null;
  }
}

/* =========================== HISTORIA =========================== */

function snapshotState() {
  return deepClone({
    placed: state.placed,
    blocksLib: state.blocksLib,
    theme: state.theme,
    config: state.config,
    desktop: state.desktop,
    selectedIds: state.selectedIds,
  });
}

function pushHistory() {
  state.dirty = true;
  history.undo.push(snapshotState());
  if (history.undo.length > history.max) history.undo.shift();
  history.redo = [];
}

function restoreState(snap) {
  state.placed = deepClone(snap.placed);
  state.blocksLib = deepClone(snap.blocksLib);
  state.theme = deepClone(snap.theme);
  state.config = deepClone(snap.config);
  state.desktop = deepClone(snap.desktop);
  state.selectedIds = deepClone(snap.selectedIds);
  state.selectedId = state.selectedIds.length
    ? state.selectedIds[state.selectedIds.length - 1]
    : null;
  applyDesktopLayout();
  renderPalette();
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
  if (state.editor.active) renderBlockElementsList();
}

function undo() {
  if (!history.undo.length) { showToast('Brak zmian do cofnięcia'); return; }
  history.redo.push(snapshotState());
  restoreState(history.undo.pop());
  state.dirty = true;
  showToast('Cofnięto');
}

function redo() {
  if (!history.redo.length) { showToast('Brak zmian do ponowienia'); return; }
  history.undo.push(snapshotState());
  restoreState(history.redo.pop());
  state.dirty = true;
  showToast('Ponowiono');
}

/* =========================== AUTOSAVE =========================== */

let autoSaveTimer = null;

function startAutoSave() {
  if (!window.__TAURI__?.core) return;
  if (autoSaveTimer) clearInterval(autoSaveTimer);
  autoSaveTimer = setInterval(() => {
    if (!state.dirty) return;
    persistDefaultConfig(true);
  }, 30000);
}

/* =========================== ZAMYKANIE OKNA =========================== */

function setupCloseHandler() {
  if (!window.__TAURI__?.event || !window.__TAURI__?.window) return;
  const appWindow = window.__TAURI__.window.getCurrentWindow();

  window.__TAURI__.event.listen('close-requested', async () => {
    if (allowClose) {
      await appWindow.destroy();
      return;
    }
    if (!state.dirty) {
      allowClose = true;
      await appWindow.destroy();
      return;
    }
    const save = confirm(
      'Masz niezapisane zmiany.\n\n' +
      'OK = Zapisz projekt i zamknij\n' +
      'Anuluj = Nie zamykaj'
    );
    if (!save) return;
    await saveProject(false);
    if (state.dirty) return; // zapis anulowany lub nieudany
    allowClose = true;
    await appWindow.destroy();
  });
}

/* =========================== PANELE / RESIZER =========================== */

function setupPanels() {
  $('left-collapse-btn').addEventListener('click', () => setLeftCollapsed(true));
  $('left-collapse-btn-editor').addEventListener('click', () => setLeftCollapsed(true));
  $('left-expand-btn').addEventListener('click', () => setLeftCollapsed(false));

  $('toggle-object-details').addEventListener('click', () => {
    state.ui.detailsOpen = !state.ui.detailsOpen;
    $('toggle-object-details').classList.toggle('active', state.ui.detailsOpen);
    updateObjectDetails();
  });

  setupResizer($('resizer-left'));
}

function setLeftCollapsed(collapsed) {
  state.ui.leftCollapsed = collapsed;
  $('sidebar-left').classList.toggle('collapsed', collapsed);
  requestAnimationFrame(() => fitToViewport());
}

function setupResizer(el) {
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.classList.add('dragging');

    const startX = e.clientX;
    const startW = state.ui.leftWidth;
    const app = $('app');

    function onMove(ev) {
      const newW = clamp(startW + (ev.clientX - startX), 220, 620);
      state.ui.leftWidth = newW;
      app.style.setProperty('--left-w', newW + 'px');
      fitToViewport();
    }
    function onUp() {
      el.classList.remove('dragging');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

/* =========================== PULPIT / CONKY FRAME =========================== */

function computeConkyPosition() {
  const dw = state.desktop.width;
  const dh = state.desktop.height;
  const cw = state.config.minimum_width || 1335;
  const ch = state.config.minimum_height || 800;
  const gapX = state.config.gap_x || 0;
  const gapY = state.config.gap_y || 0;
  const align = state.config.alignment || 'top_middle';

  let x = 0, y = 0;
  if (align.includes('left')) x = gapX;
  else if (align.includes('right')) x = dw - cw - gapX;
  else x = Math.round((dw - cw) / 2) + gapX;

  if (align.startsWith('top')) y = gapY;
  else if (align.startsWith('bottom')) y = dh - ch - gapY;
  else y = Math.round((dh - ch) / 2) + gapY;

  return { x, y, w: cw, h: ch };
}

function computeFitScale() {
  const vp = $('canvas-viewport');
  const availW = Math.max(200, vp.clientWidth - 48);
  const availH = Math.max(200, vp.clientHeight - 48);
  return Math.min(availW / state.desktop.width, availH / state.desktop.height, 1);
}

function fitToViewport() {
  const vp = $('canvas-viewport');
  if (!vp) return;
  const fit = computeFitScale();
  state.fitScale = fit;
  if (state.zoomMode === 'fit') {
    state.scale = fit;
    state.panX = Math.round((vp.clientWidth - state.desktop.width * fit) / 2);
    state.panY = Math.round((vp.clientHeight - state.desktop.height * fit) / 2);
  }
  applyDesktopLayout();
}

function applyDesktopLayout() {
  const screen = $('desktop-screen');
  const stage = $('desktop-stage');
  const frameEl = $('conky-frame');
  const label = $('conky-frame-label');

  const frame = computeConkyPosition();
  state.conkyFrame = frame;

  const s = state.scale;
  screen.style.width = state.desktop.width + 'px';
  screen.style.height = state.desktop.height + 'px';
  screen.style.transform = `scale(${s})`;

  stage.style.width = (state.desktop.width * s) + 'px';
  stage.style.height = (state.desktop.height * s) + 'px';
  stage.style.left = Math.round(state.panX) + 'px';
  stage.style.top = Math.round(state.panY) + 'px';

  if (state.desktop.wallpaper && state.desktop.wallpaper.startsWith('data:')) {
    screen.style.background = `url("${state.desktop.wallpaper}") center / cover no-repeat`;
  } else {
    screen.style.background =
      WALLPAPER_PRESETS[state.desktop.wallpaper] || WALLPAPER_PRESETS['preset:dusk'];
  }

  frameEl.style.left = frame.x + 'px';
  frameEl.style.top = frame.y + 'px';
  frameEl.style.width = frame.w + 'px';
  frameEl.style.height = frame.h + 'px';

  label.textContent = `Obszar Conky: ${frame.w}×${frame.h}`;
  if (frame.y < 26) {
    label.style.top = '4px';
    label.style.left = '6px';
  } else {
    label.style.top = '-22px';
    label.style.left = '0';
  }

  const zoomLabel = $('zoom-label');
  if (zoomLabel) zoomLabel.textContent = Math.round(s * 100) + '%';
  updateToolButtons();
}

/* =========================== ZOOM / PAN / TOOLS =========================== */

function setTool(tool) {
  state.tool = tool;
  const vp = $('canvas-viewport');
  vp.classList.toggle('tool-pan', tool === 'pan');
  vp.classList.toggle('tool-zoom-rect', tool === 'zoom-rect');
  vp.classList.toggle('no-block-interact', tool !== 'select');
  updateToolButtons();
}

function updateToolButtons() {
  const setActive = (id, active) => {
    const el = $(id);
    if (el) el.classList.toggle('active', active);
  };
  setActive('tool-fit', state.zoomMode === 'fit');
  setActive('tool-100', state.zoomMode === 'manual' && Math.abs(state.scale - 1) < 0.001);
  setActive('tool-select', state.tool === 'select');
  setActive('tool-selectzoom', state.tool === 'zoom-rect');
  setActive('tool-pan', state.tool === 'pan');
}

function zoomAtClient(newScale, clientX, clientY) {
  const vp = $('canvas-viewport');
  const vr = vp.getBoundingClientRect();
  const oldScale = state.scale;
  const dx = (clientX - vr.left - state.panX) / oldScale;
  const dy = (clientY - vr.top - state.panY) / oldScale;

  const clamped = clamp(newScale, 0.05, 8);
  state.zoomMode = 'manual';
  state.zoom = clamped;
  state.scale = clamped;
  state.panX = clientX - vr.left - dx * clamped;
  state.panY = clientY - vr.top - dy * clamped;

  applyDesktopLayout();
}

function viewportCenterClient() {
  const r = $('canvas-viewport').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function setupToolStrip() {
  $('tool-zoomin').addEventListener('click', () => {
    const c = viewportCenterClient();
    zoomAtClient(state.scale * 1.25, c.x, c.y);
  });
  $('tool-zoomout').addEventListener('click', () => {
    const c = viewportCenterClient();
    zoomAtClient(state.scale / 1.25, c.x, c.y);
  });
  $('tool-fit').addEventListener('click', () => {
    state.zoomMode = 'fit';
    fitToViewport();
  });
  $('tool-100').addEventListener('click', () => {
    const c = viewportCenterClient();
    zoomAtClient(1, c.x, c.y);
  });
  $('tool-select').addEventListener('click', () => setTool('select'));
  $('tool-selectzoom').addEventListener('click', () => setTool('zoom-rect'));
  $('tool-pan').addEventListener('click', () => setTool('pan'));

  const colorsBtn = $('tool-colors');
  if (colorsBtn) colorsBtn.addEventListener('click', openColorPalette);
  const fontsBtn = $('tool-fonts');
  if (fontsBtn) fontsBtn.addEventListener('click', openFontTool);
}

function startPan(downEvent) {
  const vp = $('canvas-viewport');
  vp.classList.add('dragging');
  let lastX = downEvent.clientX;
  let lastY = downEvent.clientY;

  function move(e) {
    state.panX += e.clientX - lastX;
    state.panY += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    state.zoomMode = 'manual';
    state.zoom = state.scale;
    applyDesktopLayout();
  }
  function up() {
    vp.classList.remove('dragging');
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
  }
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
}

function startZoomRect(downEvent) {
  const vp = $('canvas-viewport');
  const vr = vp.getBoundingClientRect();
  const overlay = $('zoom-rect');
  const startX = downEvent.clientX;
  const startY = downEvent.clientY;

  overlay.style.display = 'block';
  updateRect(startX, startY);

  function updateRect(cx, cy) {
    const x = Math.min(startX, cx) - vr.left;
    const y = Math.min(startY, cy) - vr.top;
    const w = Math.abs(cx - startX);
    const h = Math.abs(cy - startY);
    overlay.style.left = x + 'px';
    overlay.style.top = y + 'px';
    overlay.style.width = w + 'px';
    overlay.style.height = h + 'px';
  }
  function move(e) { updateRect(e.clientX, e.clientY); }
  function up(e) {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    overlay.style.display = 'none';

    const x1 = Math.min(startX, e.clientX);
    const x2 = Math.max(startX, e.clientX);
    const y1 = Math.min(startY, e.clientY);
    const y2 = Math.max(startY, e.clientY);
    if (x2 - x1 < 10 || y2 - y1 < 10) return;

    const sr = $('desktop-screen').getBoundingClientRect();
    const dx1 = (x1 - sr.left) / state.scale;
    const dy1 = (y1 - sr.top) / state.scale;
    const dx2 = (x2 - sr.left) / state.scale;
    const dy2 = (y2 - sr.top) / state.scale;

    const newScale = clamp(
      Math.min(vr.width / Math.max(10, dx2 - dx1), vr.height / Math.max(10, dy2 - dy1)),
      0.05, 8
    );
    const cx = (dx1 + dx2) / 2;
    const cy = (dy1 + dy2) / 2;

    state.zoomMode = 'manual';
    state.zoom = newScale;
    state.scale = newScale;
    state.panX = vr.width / 2 - cx * newScale;
    state.panY = vr.height / 2 - cy * newScale;
    applyDesktopLayout();
    setTool('select');
  }
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
}

/* =========================== PALETA =========================== */

function renderPalette() {
  const list = $('palette-list');
  list.innerHTML = '';

  for (const block of state.blocksLib) {
    const item = document.createElement('div');
    item.className = 'palette-item';

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = block.name;
    name.title = `${block.name} (${block.width}×${block.height})`;

    const actions = document.createElement('div');
    actions.className = 'palette-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'icon-btn';
    editBtn.title = 'Edytuj bloczek';
    editBtn.textContent = '✎';
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openBlockEditor(block.id);
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn';
    delBtn.title = 'Usuń bloczek z biblioteki';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm(`Usunąć bloczek "${block.name}" z biblioteki?`)) return;
      pushHistory();
      if (state.editor.active && state.editor.originalId === block.id) {
        cancelBlockEditor();
      }
      state.blocksLib = state.blocksLib.filter((b) => b.id !== block.id);
      const toRemove = state.placed.filter((p) => p.blockId === block.id).map((p) => p.id);
      state.placed = state.placed.filter((p) => p.blockId !== block.id);
      removeFromSelection(toRemove);
      renderPalette();
      renderCanvas();
      renderObjectsList();
      updateObjectDetails();
      updateArrangeButtons();
      persistDefaultConfig(true);
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    item.appendChild(name);
    item.appendChild(actions);

    item.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button')) return;
      e.preventDefault();
      startPaletteDrag(e, block);
    });

    list.appendChild(item);
  }
}

/* =========================== CANVAS =========================== */

function setupCanvasEvents() {
  const screen = $('desktop-screen');
  const vp = $('canvas-viewport');

  screen.addEventListener('mousedown', (e) => {
    if (e.altKey && e.button === 0 && !e.target.closest('.block')) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (state.tool !== 'select' || e.button !== 0) return;
    if (e.target.closest('.block')) return;
    e.preventDefault();
    startMarqueeSelect(e);
  });

  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAtClient(state.scale * factor, e.clientX, e.clientY);
  }, { passive: false });

  vp.addEventListener('mousedown', (e) => {
    if (e.button === 1 || (state.tool === 'pan' && e.button === 0) || (e.altKey && e.button === 0)) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (state.tool === 'zoom-rect' && e.button === 0) {
      e.preventDefault();
      startZoomRect(e);
    }
  });
}

function startMarqueeSelect(downEvent) {
  const vp = $('canvas-viewport');
  const vr = vp.getBoundingClientRect();
  const overlay = $('marquee-rect');
  const screen = $('desktop-screen');
  const sr = screen.getBoundingClientRect();

  const startX = downEvent.clientX;
  const startY = downEvent.clientY;
  let moved = false;

  function toDesktop(clientX, clientY) {
    return {
      x: (clientX - sr.left) / state.scale - state.conkyFrame.x,
      y: (clientY - sr.top) / state.scale - state.conkyFrame.y,
    };
  }

  function onMove(e) {
    if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
    moved = true;

    const x = Math.min(startX, e.clientX) - vr.left;
    const y = Math.min(startY, e.clientY) - vr.top;
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);
    overlay.style.display = 'block';
    overlay.style.left = x + 'px';
    overlay.style.top = y + 'px';
    overlay.style.width = w + 'px';
    overlay.style.height = h + 'px';
  }

  function onUp(e) {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    overlay.style.display = 'none';

    if (!moved) {
      setSelection([]);
      return;
    }

    const p1 = toDesktop(startX, startY);
    const p2 = toDesktop(e.clientX, e.clientY);
    const rx1 = Math.min(p1.x, p2.x);
    const rx2 = Math.max(p1.x, p2.x);
    const ry1 = Math.min(p1.y, p2.y);
    const ry2 = Math.max(p1.y, p2.y);

    const hits = [];
    for (const placed of state.placed) {
      const block = getBlockById(placed.blockId);
      if (!block) continue;
      const bx1 = placed.x;
      const by1 = placed.y;
      const bx2 = placed.x + (block.width || 0);
      const by2 = placed.y + (block.height || 0);
      if (bx1 < rx2 && bx2 > rx1 && by1 < ry2 && by2 > ry1) {
        hits.push(placed.id);
      }
    }
    setSelection(hits);
  }

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

function getBlockById(id) {
  if (state.editor.active && !state.editor.isNew && state.editor.originalId === id) {
    return state.editor.draft;
  }
  return state.blocksLib.find((b) => b.id === id) || null;
}

function renderCanvas() {
  const layer = $('blocks-layer');
  layer.innerHTML = '';

  for (const placed of state.placed) {
    const block = getBlockById(placed.blockId);
    if (!block) continue;

    const isSelected = state.selectedIds.includes(placed.id);
    const grp = groupInfo(placed.group);

    const el = document.createElement('div');
    el.className = 'block' + (isSelected ? ' selected' : '');
    el.dataset.placedId = placed.id;
    el.style.left = placed.x + 'px';
    el.style.top = placed.y + 'px';
    el.style.width = (block.width || 200) + 'px';
    el.style.height = (block.height || 80) + 'px';
    if (grp) {
      el.style.outlineColor = isSelected ? '#0e639c' : grp.hex;
    }

    const header = document.createElement('div');
    header.className = 'block-header';
    if (grp) {
      const dot = document.createElement('span');
      dot.className = 'hd-dot';
      dot.style.background = grp.hex;
      header.appendChild(dot);
    }
    const htxt = document.createElement('span');
    htxt.textContent = block.name;
    header.appendChild(htxt);
    el.appendChild(header);

    const canvas = document.createElement('canvas');
    canvas.className = 'block-canvas';
    drawBlockOnCanvas(canvas, block);
    el.appendChild(canvas);

    el.addEventListener('mousedown', (e) => {
      if (state.tool !== 'select' || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      if (multi) {
        toggleSelection(placed.id);
      } else if (!state.selectedIds.includes(placed.id)) {
        setSelection([placed.id]);
      }
      startBlockDrag(placed, el, e);
    });
    el.addEventListener('dragstart', (e) => e.preventDefault());

    layer.appendChild(el);
  }
}

function drawBlockOnCanvas(canvas, block) {
  const res = 2;
  const w = Math.max(1, block.width || 200);
  const h = Math.max(1, block.height || 80);

  canvas.width = Math.round(w * res);
  canvas.height = Math.round(h * res);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';

  const ctx = canvas.getContext('2d');
  ctx.setTransform(res, 0, 0, res, 0, 0);
  ctx.clearRect(0, 0, w, h);

  for (const elem of block.elements || []) {
    const ex = elem.x || 0;
    const ey = elem.y || 0;

    if (elem.kind === 'text') {
      const parsed = parseConkyFont(resolveFontString(elem));
      ctx.font = buildCanvasFont(parsed);
      ctx.textBaseline = 'top';
      ctx.fillStyle = resolveColor(elem.color || 'lim') || '#ccc';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 2;
      ctx.shadowOffsetY = 1;

      const lines = formatPreviewText(elem.text || '').split('\n');
      const lineH = lineHeightFor(elem);
      lines.forEach((line, i) => ctx.fillText(line, ex, ey + i * lineH));

      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    } else if (elem.kind === 'graph') {
      drawGraphCanvas(ctx, elem, ex, ey, elem.width || 150, elem.height || 30);
    } else if (elem.kind === 'bar') {
      drawBarCanvas(ctx, elem, ex, ey, elem.width || 150, elem.height || 8);
    } else if (elem.kind === 'hr') {
      const hw = elem.width || block.width || 200;
      ctx.strokeStyle = '#888';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ex, ey + 0.5);
      ctx.lineTo(ex + hw, ey + 0.5);
      ctx.stroke();
    }
  }
}

function drawGraphCanvas(ctx, elem, x, y, w, h) {
  const colors = (elem.colors || '00ff00 ff0000').trim().split(/\s+/);
  const c1 = '#' + (colors[0] || '00ff00').replace('#', '');
  const c2 = '#' + (colors[1] || 'ff0000').replace('#', '');

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  const seed = (elem.graph_kind || 'graph').split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const steps = 24;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const px = x + (i / steps) * w;
    const wave = Math.sin(i * 0.55 + seed) * 0.25 + Math.sin(i * 1.1 + seed * 0.3) * 0.15 + 0.45;
    const norm = Math.max(0.08, Math.min(0.92, wave));
    const py = y + h - norm * (h - 3) - 1;
    pts.push([px, py]);
  }

  const fillGrad = ctx.createLinearGradient(0, y, 0, y + h);
  fillGrad.addColorStop(0, hexToRgba(c1, 0.35));
  fillGrad.addColorStop(1, hexToRgba(c2, 0.05));
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  for (const [px, py] of pts) ctx.lineTo(px, py);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fillStyle = fillGrad;
  ctx.fill();

  const strokeGrad = ctx.createLinearGradient(x, 0, x + w, 0);
  strokeGrad.addColorStop(0, c1);
  strokeGrad.addColorStop(1, c2);
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.strokeStyle = strokeGrad;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = '9px monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 2;
  ctx.fillText(elem.graph_kind || 'graph', x + 4, y + 2);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
}

function drawBarCanvas(ctx, elem, x, y, w, h) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(x, y, w, h);

  const color = resolveColor(elem.color || 'lim') || '#4ec9b0';
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * 0.56, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  ctx.font = '8px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 2;
  ctx.fillText(elem.graph_kind || 'bar', x + w / 2, y + h / 2 + 0.5);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.textAlign = 'start';
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  if (h.length === 3) {
    const r = parseInt(h[0] + h[0], 16);
    const g = parseInt(h[1] + h[1], 16);
    const b = parseInt(h[2] + h[2], 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  if (h.length >= 6) {
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return `rgba(0,255,0,${alpha})`;
}

/* =========================== SELEKCJA =========================== */

function setSelection(ids) {
  state.selectedIds = [...new Set(ids)];
  state.selectedId = state.selectedIds.length ? state.selectedIds[state.selectedIds.length - 1] : null;
  document.querySelectorAll('#blocks-layer .block').forEach((el) => {
    el.classList.toggle('selected', state.selectedIds.includes(el.dataset.placedId));
  });
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
}

function toggleSelection(id) {
  if (state.selectedIds.includes(id)) {
    removeFromSelection([id]);
  } else {
    setSelection([...state.selectedIds, id]);
  }
}

function removeFromSelection(ids) {
  const rm = new Set(ids);
  setSelection(state.selectedIds.filter((id) => !rm.has(id)));
}

function selectBlock(id) {
  setSelection(id ? [id] : []);
}

function addBlock(block, x, y) {
  pushHistory();
  const placed = {
    id: 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    blockId: block.id,
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    group: null,
  };
  state.placed.push(placed);
  setSelection([placed.id]);
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
}

function removePlaced(id) {
  pushHistory();
  state.placed = state.placed.filter((p) => p.id !== id);
  removeFromSelection([id]);
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
}

function renderObjectsList() {
  const list = $('objects-list');
  const count = $('objects-count');
  count.textContent = String(state.placed.length);
  list.innerHTML = '';

  if (!state.placed.length) {
    const empty = document.createElement('div');
    empty.className = 'objects-empty';
    empty.textContent = 'Brak obiektów na pulpicie';
    list.appendChild(empty);
    return;
  }

  state.placed.forEach((placed, index) => {
    const block = getBlockById(placed.blockId);
    const grp = groupInfo(placed.group);
    const isSelected = state.selectedIds.includes(placed.id);

    const item = document.createElement('div');
    item.className = 'object-item' + (isSelected ? ' selected' : '') + (grp ? ' grouped' : '');
    item.dataset.id = placed.id;
    if (grp) {
      item.style.setProperty('--grp-color', grp.hex);
    }

    const dot = document.createElement('span');
    dot.className = 'group-dot' + (grp ? '' : ' empty');
    if (grp) dot.style.background = grp.hex;
    dot.title = grp ? `Grupa: ${grp.label} (kliknij, aby zaznaczyć całą grupę)` : 'Brak grupy';
    dot.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (grp) {
        const members = state.placed.filter((p) => p.group === placed.group).map((p) => p.id);
        setSelection(members);
      }
    });

    const name = document.createElement('span');
    name.className = 'object-name';
    name.textContent = `${block ? block.name : placed.blockId} #${index + 1}`;

    const meta = document.createElement('span');
    meta.className = 'object-meta';
    meta.textContent = `${Math.round(placed.x)},${Math.round(placed.y)}`;

    item.appendChild(dot);
    item.appendChild(name);
    item.appendChild(meta);

    item.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        toggleSelection(placed.id);
      } else {
        setSelection([placed.id]);
      }
    });
    item.addEventListener('dblclick', () => {
      if (block) openBlockEditor(block.id);
    });

    list.appendChild(item);
  });
}

function buildSwatchesHtml(activeGroup, disabled = false) {
  let html = `<button class="swatch none${!activeGroup ? ' active' : ''}${disabled ? ' disabled' : ''}" data-group="" title="Usuń grupę"></button>`;
  for (const g of GROUP_COLORS) {
    const active = activeGroup === g.id ? ' active' : '';
    html += `<button class="swatch${active}${disabled ? ' disabled' : ''}" style="--sw-color:${g.hex}" data-group="${g.id}" title="${g.label}"></button>`;
  }
  return html;
}

function renderGroupSwatches() {
  const container = $('group-swatches');
  if (!container) return;
  container.innerHTML = '';

  const selectedPlaced = state.placed.filter((p) => state.selectedIds.includes(p.id));
  const commonGroup = selectedPlaced.length && selectedPlaced.every((p) => p.group === selectedPlaced[0].group)
    ? selectedPlaced[0].group
    : null;
  const disabled = selectedPlaced.length === 0;

  const noneBtn = document.createElement('button');
  noneBtn.className = 'swatch none' + (!commonGroup ? ' active' : '') + (disabled ? ' disabled' : '');
  noneBtn.title = 'Wyczyść grupę';
  noneBtn.addEventListener('click', () => applyGroupToSelection(null));
  container.appendChild(noneBtn);

  for (const g of GROUP_COLORS) {
    const btn = document.createElement('button');
    btn.className = 'swatch' + (commonGroup === g.id ? ' active' : '') + (disabled ? ' disabled' : '');
    btn.style.setProperty('--sw-color', g.hex);
    btn.title = `Grupa: ${g.label}`;
    btn.addEventListener('click', () => applyGroupToSelection(g.id));
    container.appendChild(btn);
  }
}

function applyGroupToSelection(groupId) {
  if (!state.selectedIds.length) return;
  pushHistory();
  for (const p of state.placed) {
    if (state.selectedIds.includes(p.id)) {
      p.group = groupId;
    }
  }
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  renderGroupSwatches();
}

function groupSelectionCycle() {
  if (!state.selectedIds.length) { showToast('Brak zaznaczonych obiektów'); return; }
  pushHistory();
  const selected = state.placed.filter((p) => state.selectedIds.includes(p.id));
  const common = selected.every((p) => p.group === selected[0].group) ? selected[0].group : null;
  const idx = GROUP_COLORS.findIndex((g) => g.id === common);
  const next = GROUP_COLORS[(idx + 1) % GROUP_COLORS.length];
  for (const p of selected) p.group = next.id;
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  renderGroupSwatches();
  showToast(`Grupa: ${next.label}`);
}

function updateObjectDetails() {
  const el = $('object-details');
  if (!state.ui.detailsOpen) {
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');

  const selected = state.placed.filter((p) => state.selectedIds.includes(p.id));
  if (!selected.length) {
    el.innerHTML = '<div class="details-empty">Zaznacz obiekt na liście lub pulpicie…</div>';
    return;
  }

  if (selected.length > 1) {
    const grp = selected.every((p) => p.group === selected[0].group) ? selected[0].group : null;
    el.innerHTML = `
      <div style="font-size:11px;color:#bbb;">Zaznaczono ${selected.length} obiektów</div>
      <div class="details-swatches" id="details-swatches">
        ${buildSwatchesHtml(grp)}
      </div>
      <div class="details-actions">
        <button id="obj-merge" class="secondary small">Połącz w bloczek</button>
        <button id="obj-delete-multi" class="danger small">Usuń zaznaczone</button>
      </div>
    `;
    el.querySelectorAll('#details-swatches .swatch').forEach((btn) => {
      btn.addEventListener('click', () => applyGroupToSelection(btn.dataset.group || null));
    });
    $('obj-merge').addEventListener('click', mergeSelectedBlocks);
    $('obj-delete-multi').addEventListener('click', () => {
      pushHistory();
      const ids = selected.map((p) => p.id);
      state.placed = state.placed.filter((p) => !ids.includes(p.id));
      setSelection([]);
      renderCanvas();
      renderObjectsList();
      updateArrangeButtons();
    });
    return;
  }

  const placed = selected[0];
  const block = getBlockById(placed.blockId);
  const grp = placed.group;

  el.innerHTML = `
    <div class="details-row">
      <label>X <input id="obj-x" type="number" value="${Math.round(placed.x)}"></label>
      <label>Y <input id="obj-y" type="number" value="${Math.round(placed.y)}"></label>
    </div>
    <div class="details-swatches" id="details-swatches">
      ${buildSwatchesHtml(grp)}
    </div>
    <div class="details-actions">
      <button id="obj-edit-block" class="secondary small">Edytuj definicję bloczka</button>
      <button id="obj-delete" class="danger small">Usuń z canvasu</button>
    </div>
  `;

  $('obj-x').addEventListener('focus', () => pushHistory());
  $('obj-y').addEventListener('focus', () => pushHistory());
  $('obj-x').addEventListener('input', (e) => {
    placed.x = Math.max(0, parseFloat(e.target.value) || 0);
    updatePlacedDom(placed);
    updateObjectMeta(placed);
  });
  $('obj-y').addEventListener('input', (e) => {
    placed.y = Math.max(0, parseFloat(e.target.value) || 0);
    updatePlacedDom(placed);
    updateObjectMeta(placed);
  });
  el.querySelectorAll('#details-swatches .swatch').forEach((btn) => {
    btn.addEventListener('click', () => applyGroupToSelection(btn.dataset.group || null));
  });
  $('obj-edit-block').addEventListener('click', () => {
    if (block) openBlockEditor(block.id);
  });
  $('obj-delete').addEventListener('click', () => removePlaced(placed.id));
}

function updatePlacedDom(placed) {
  const el = document.querySelector(`.block[data-placed-id="${placed.id}"]`);
  if (!el) return;
  el.style.left = placed.x + 'px';
  el.style.top = placed.y + 'px';
}

function updateObjectMeta(placed) {
  const item = document.querySelector(`.object-item[data-id="${placed.id}"] .object-meta`);
  if (item) item.textContent = `${Math.round(placed.x)},${Math.round(placed.y)}`;
}

/* =========================== SNAP / GUIDES =========================== */

function computeSnap(rawX, rawY, w, h, excludeIds = []) {
  const exclude = new Set(excludeIds);
  const fw = state.conkyFrame.w;
  const fh = state.conkyFrame.h;
  const threshold = Math.min(28, 8 / state.scale);

  const others = [];
  for (const p of state.placed) {
    if (exclude.has(p.id)) continue;
    const b = getBlockById(p.blockId);
    if (!b) continue;
    others.push({ id: p.id, x: p.x, y: p.y, w: b.width || 0, h: b.height || 0 });
  }

  const vLines = [0, fw / 2, fw];
  const hLines = [0, fh / 2, fh];
  for (const o of others) {
    vLines.push(o.x, o.x + o.w / 2, o.x + o.w);
    hLines.push(o.y, o.y + o.h / 2, o.y + o.h);
  }

  let bestV = null;
  const vTargets = [0, w / 2, w];
  for (const tOff of vTargets) {
    const line = rawX + tOff;
    for (const g of vLines) {
      const d = Math.abs(line - g);
      if (d <= threshold && (!bestV || d < bestV.diff)) {
        bestV = { diff: d, guide: g, newX: g - tOff, type: 'edge' };
      }
    }
  }

  let bestH = null;
  const hTargets = [0, h / 2, h];
  for (const tOff of hTargets) {
    const line = rawY + tOff;
    for (const g of hLines) {
      const d = Math.abs(line - g);
      if (d <= threshold && (!bestH || d < bestH.diff)) {
        bestH = { diff: d, guide: g, newY: g - tOff, type: 'edge' };
      }
    }
  }

  const existingGapsH = [];
  const existingGapsV = [];

  const sortedX = [...others].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sortedX.length - 1; i++) {
    const gap = sortedX[i + 1].x - (sortedX[i].x + sortedX[i].w);
    if (gap > 1) existingGapsH.push({ gap, a: sortedX[i], b: sortedX[i + 1] });
  }
  if (sortedX.length) {
    const first = sortedX[0];
    const last = sortedX[sortedX.length - 1];
    if (first.x > 1) existingGapsH.push({ gap: first.x, a: { x: 0, w: 0 }, b: first });
    const rightGap = fw - (last.x + last.w);
    if (rightGap > 1) existingGapsH.push({ gap: rightGap, a: last, b: { x: fw, w: 0 } });
  }

  const sortedY = [...others].sort((a, b) => a.y - b.y);
  for (let i = 0; i < sortedY.length - 1; i++) {
    const gap = sortedY[i + 1].y - (sortedY[i].y + sortedY[i].h);
    if (gap > 1) existingGapsV.push({ gap, a: sortedY[i], b: sortedY[i + 1] });
  }
  if (sortedY.length) {
    const first = sortedY[0];
    const last = sortedY[sortedY.length - 1];
    if (first.y > 1) existingGapsV.push({ gap: first.y, a: { y: 0, h: 0 }, b: first });
    const bottomGap = fh - (last.y + last.h);
    if (bottomGap > 1) existingGapsV.push({ gap: bottomGap, a: last, b: { y: fh, h: 0 } });
  }

  let spacingSnapX = null;
  let spacingSnapY = null;
  let gapLabelX = null;
  let gapLabelY = null;

  for (const o of others) {
    const currentGapRight = rawX - (o.x + o.w);
    for (const eg of existingGapsH) {
      if (Math.abs(currentGapRight - eg.gap) <= threshold) {
        const newX = o.x + o.w + eg.gap;
        const d = Math.abs(newX - rawX);
        if (d <= threshold && (!spacingSnapX || d < spacingSnapX.diff)) {
          spacingSnapX = { diff: d, newX, guides: [o.x + o.w, newX], gap: eg.gap };
          gapLabelX = eg.gap;
        }
      }
    }
    const currentGapLeft = o.x - (rawX + w);
    for (const eg of existingGapsH) {
      if (Math.abs(currentGapLeft - eg.gap) <= threshold) {
        const newX = o.x - eg.gap - w;
        const d = Math.abs(newX - rawX);
        if (d <= threshold && (!spacingSnapX || d < spacingSnapX.diff)) {
          spacingSnapX = { diff: d, newX, guides: [o.x - eg.gap, o.x], gap: eg.gap };
          gapLabelX = eg.gap;
        }
      }
    }
  }

  const sortedXAll = [...others].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sortedXAll.length - 1; i++) {
    const left = sortedXAll[i];
    const right = sortedXAll[i + 1];
    const space = right.x - (left.x + left.w);
    if (space > w + 4) {
      const eqX = left.x + left.w + (space - w) / 2;
      const d = Math.abs(eqX - rawX);
      if (d <= threshold && (!bestV || d < bestV.diff)) {
        const gap = (space - w) / 2;
        if (!spacingSnapX || d < spacingSnapX.diff) {
          spacingSnapX = { diff: d, newX: eqX, guides: [left.x + left.w, eqX, eqX + w, right.x], gap };
          gapLabelX = gap;
        }
      }
    }
  }

  for (const o of others) {
    const currentGapBelow = rawY - (o.y + o.h);
    for (const eg of existingGapsV) {
      if (Math.abs(currentGapBelow - eg.gap) <= threshold) {
        const newY = o.y + o.h + eg.gap;
        const d = Math.abs(newY - rawY);
        if (d <= threshold && (!spacingSnapY || d < spacingSnapY.diff)) {
          spacingSnapY = { diff: d, newY, guides: [o.y + o.h, newY], gap: eg.gap };
          gapLabelY = eg.gap;
        }
      }
    }
    const currentGapAbove = o.y - (rawY + h);
    for (const eg of existingGapsV) {
      if (Math.abs(currentGapAbove - eg.gap) <= threshold) {
        const newY = o.y - eg.gap - h;
        const d = Math.abs(newY - rawY);
        if (d <= threshold && (!spacingSnapY || d < spacingSnapY.diff)) {
          spacingSnapY = { diff: d, newY, guides: [o.y - eg.gap, o.y], gap: eg.gap };
          gapLabelY = eg.gap;
        }
      }
    }
  }

  const sortedYAll = [...others].sort((a, b) => a.y - b.y);
  for (let i = 0; i < sortedYAll.length - 1; i++) {
    const top = sortedYAll[i];
    const bottom = sortedYAll[i + 1];
    const space = bottom.y - (top.y + top.h);
    if (space > h + 4) {
      const eqY = top.y + top.h + (space - h) / 2;
      const d = Math.abs(eqY - rawY);
      if (d <= threshold) {
        const gap = (space - h) / 2;
        if (!spacingSnapY || d < spacingSnapY.diff) {
          spacingSnapY = { diff: d, newY: eqY, guides: [top.y + top.h, eqY, eqY + h, bottom.y], gap };
          gapLabelY = gap;
        }
      }
    }
  }

  let finalX = rawX;
  let finalY = rawY;
  let guideV = bestV ? bestV.guide : null;
  let guideH = bestH ? bestH.guide : null;
  let extraVGuides = [];
  let extraHGuides = [];
  let snapped = false;
  let gapInfo = null;

  if (spacingSnapX && (!bestV || spacingSnapX.diff <= bestV.diff)) {
    finalX = spacingSnapX.newX;
    snapped = true;
    guideV = null;
    extraVGuides = spacingSnapX.guides || [];
    gapInfo = `ods: ${Math.round(spacingSnapX.gap)}px`;
  } else if (bestV) {
    finalX = bestV.newX;
    snapped = true;
    gapInfo = null;
  }

  if (spacingSnapY && (!bestH || spacingSnapY.diff <= bestH.diff)) {
    finalY = spacingSnapY.newY;
    snapped = true;
    guideH = null;
    extraHGuides = spacingSnapY.guides || [];
    if (!gapInfo) gapInfo = `ods: ${Math.round(spacingSnapY.gap)}px`;
  } else if (bestH) {
    finalY = bestH.newY;
    snapped = true;
  }

  return {
    x: Math.max(0, Math.round(finalX)),
    y: Math.max(0, Math.round(finalY)),
    vGuide: guideV,
    hGuide: guideH,
    extraVGuides,
    extraHGuides,
    snapped,
    gapInfo,
  };
}

function showGuides(snap) {
  const layer = $('guides-layer');
  layer.innerHTML = '';
  if (!snap) return;

  const addV = (vx, spacing = false) => {
    if (vx == null) return;
    const d = document.createElement('div');
    d.className = 'guide-line v' + (spacing ? ' spacing' : '');
    d.style.left = vx + 'px';
    layer.appendChild(d);
  };
  const addH = (hy, spacing = false) => {
    if (hy == null) return;
    const d = document.createElement('div');
    d.className = 'guide-line h' + (spacing ? ' spacing' : '');
    d.style.top = hy + 'px';
    layer.appendChild(d);
  };

  if (snap.vGuide != null) addV(snap.vGuide, false);
  if (snap.hGuide != null) addH(snap.hGuide, false);
  for (const vx of snap.extraVGuides || []) addV(vx, true);
  for (const hy of snap.extraHGuides || []) addH(hy, true);
}

function hideGuides() {
  $('guides-layer').innerHTML = '';
}

function updateCursorBadge(clientX, clientY, x, y, snapped = false, gapInfo = null) {
  const badge = $('cursor-badge');
  badge.classList.remove('hidden');
  badge.classList.toggle('snapped', snapped);
  badge.textContent = `X: ${Math.round(x)}  Y: ${Math.round(y)}${gapInfo ? '  •  ' + gapInfo : ''}`;
  badge.style.left = (clientX + 14) + 'px';
  badge.style.top = (clientY + 14) + 'px';
}

function hideCursorBadge() {
  $('cursor-badge').classList.add('hidden');
}

function startBlockDrag(placed, el, downEvent) {
  const primaryBlock = getBlockById(placed.blockId);
  const bw = primaryBlock?.width || 0;
  const bh = primaryBlock?.height || 0;

  const draggingIds = state.selectedIds.includes(placed.id) ? [...state.selectedIds] : [placed.id];
  const dragSet = new Set(draggingIds);

  const starts = state.placed
    .filter((p) => dragSet.has(p.id))
    .map((p) => ({ p, origX: p.x, origY: p.y }));

  const startX = downEvent.clientX;
  const startY = downEvent.clientY;
  const origPrimaryX = placed.x;
  const origPrimaryY = placed.y;

  state.dragActive = true;
  let historyPushed = false;
  const preventSel = (ev) => ev.preventDefault();
  document.addEventListener('selectstart', preventSel);

  function onMove(e) {
    if (!historyPushed) {
      pushHistory();
      historyPushed = true;
    }
    const dx = (e.clientX - startX) / state.scale;
    const dy = (e.clientY - startY) / state.scale;
    const rawX = Math.max(0, origPrimaryX + dx);
    const rawY = Math.max(0, origPrimaryY + dy);

    const disableSnap = e.altKey;
    let snap;
    if (disableSnap) {
      snap = { x: Math.round(rawX), y: Math.round(rawY), snapped: false, gapInfo: null };
    } else {
      snap = computeSnap(rawX, rawY, bw, bh, draggingIds);
    }
    const finalDx = snap.x - origPrimaryX;
    const finalDy = snap.y - origPrimaryY;

    for (const s of starts) {
      s.p.x = Math.max(0, Math.round(s.origX + finalDx));
      s.p.y = Math.max(0, Math.round(s.origY + finalDy));
      updatePlacedDom(s.p);
      updateObjectMeta(s.p);
    }

    if (disableSnap) {
      hideGuides();
      updateCursorBadge(e.clientX, e.clientY, placed.x, placed.y, false, null);
    } else {
      showGuides(snap);
      updateCursorBadge(e.clientX, e.clientY, placed.x, placed.y, snap.snapped, snap.gapInfo);
    }

    const ix = $('obj-x');
    const iy = $('obj-y');
    if (ix && state.selectedIds.length === 1) ix.value = Math.round(placed.x);
    if (iy && state.selectedIds.length === 1) iy.value = Math.round(placed.y);
  }

  function onUp() {
    state.dragActive = false;
    document.removeEventListener('selectstart', preventSel);
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    hideGuides();
    hideCursorBadge();
    renderObjectsList();
    updateObjectDetails();
    updateArrangeButtons();
  }

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

function startPaletteDrag(downEvent, block) {
  if (state.dragActive) return;
  state.dragActive = true;

  const ghost = $('drag-ghost');
  ghost.innerHTML = '';
  ghost.classList.remove('hidden');

  const canvas = document.createElement('canvas');
  drawBlockOnCanvas(canvas, block);
  const gScale = state.scale;
  canvas.style.width = Math.max(1, Math.round((block.width || 200) * gScale)) + 'px';
  canvas.style.height = Math.max(1, Math.round((block.height || 80) * gScale)) + 'px';
  ghost.appendChild(canvas);

  let currentDrop = { valid: false, x: 0, y: 0 };

  const preventSel = (ev) => ev.preventDefault();
  document.addEventListener('selectstart', preventSel);

  function update(e) {
    const screen = $('desktop-screen');
    const sr = screen.getBoundingClientRect();

    const insideDesktop =
      e.clientX >= sr.left && e.clientX <= sr.right &&
      e.clientY >= sr.top && e.clientY <= sr.bottom;

    if (insideDesktop) {
      const desktopX = (e.clientX - sr.left) / state.scale;
      const desktopY = (e.clientY - sr.top) / state.scale;
      const rawX = desktopX - state.conkyFrame.x;
      const rawY = desktopY - state.conkyFrame.y;

      const snap = computeSnap(rawX, rawY, block.width || 200, block.height || 80, []);
      currentDrop = { valid: true, x: snap.x, y: snap.y };

      const gx = sr.left + (state.conkyFrame.x + snap.x) * state.scale;
      const gy = sr.top + (state.conkyFrame.y + snap.y) * state.scale;
      ghost.style.left = gx + 'px';
      ghost.style.top = gy + 'px';

      showGuides(snap);
      updateCursorBadge(e.clientX, e.clientY, snap.x, snap.y, snap.snapped, snap.gapInfo);
    } else {
      currentDrop = { valid: false, x: 0, y: 0 };
      ghost.style.left = (e.clientX + 10) + 'px';
      ghost.style.top = (e.clientY + 10) + 'px';
      hideGuides();
      hideCursorBadge();
    }
  }

  function onMove(e) {
    update(e);
  }

  function onUp(e) {
    state.dragActive = false;
    document.removeEventListener('selectstart', preventSel);
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);

    ghost.classList.add('hidden');
    ghost.innerHTML = '';
    hideGuides();
    hideCursorBadge();

    update(e);
    if (currentDrop.valid) {
      addBlock(block, currentDrop.x, currentDrop.y);
    }
  }

  update(downEvent);
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

/* =========================== ARRANGE =========================== */

function setupArrangeBar() {
  const bind = (id, fn) => {
    const el = $(id);
    if (el) el.addEventListener('click', fn);
  };

  bind('align-left', () => alignSelection('left'));
  bind('align-right', () => alignSelection('right'));
  bind('align-top', () => alignSelection('top'));
  bind('align-bottom', () => alignSelection('bottom'));
  bind('align-center-h', () => alignSelection('center-h'));
  bind('align-center-v', () => alignSelection('center-v'));

  bind('distribute-h', () => distributeSelection('h'));
  bind('distribute-v', () => distributeSelection('v'));
  bind('distribute-frame-h', () => distributeInFrame('h'));
  bind('distribute-frame-v', () => distributeInFrame('v'));

  bind('frame-left', () => alignToFrame('left'));
  bind('frame-right', () => alignToFrame('right'));
  bind('frame-top', () => alignToFrame('top'));
  bind('frame-bottom', () => alignToFrame('bottom'));
  bind('frame-center-h', () => alignToFrame('center-h'));
  bind('frame-center-v', () => alignToFrame('center-v'));
  bind('frame-center-both', () => alignToFrame('center-both'));

  bind('merge-blocks', mergeSelectedBlocks);
}

function updateArrangeButtons() {
  const n = state.selectedIds.length;
  const setDisabled = (id, disabled) => {
    const el = $(id);
    if (el) el.disabled = disabled;
  };

  for (const id of ['align-left', 'align-right', 'align-top', 'align-bottom', 'align-center-h', 'align-center-v']) {
    setDisabled(id, n < 2);
  }
  for (const id of ['distribute-h', 'distribute-v']) {
    setDisabled(id, n < 3);
  }
  for (const id of ['distribute-frame-h', 'distribute-frame-v']) {
    setDisabled(id, n < 2);
  }
  for (const id of ['frame-left', 'frame-right', 'frame-top', 'frame-bottom', 'frame-center-h', 'frame-center-v', 'frame-center-both']) {
    setDisabled(id, n < 1);
  }
  setDisabled('merge-blocks', n < 2);

  renderGroupSwatches();
}

function getSelectedBoxes() {
  return state.placed
    .filter((p) => state.selectedIds.includes(p.id))
    .map((p) => {
      const b = getBlockById(p.blockId);
      return { p, w: b?.width || 0, h: b?.height || 0 };
    });
}

function alignSelection(mode) {
  const items = getSelectedBoxes();
  if (items.length < 2) return;
  pushHistory();

  const minX = Math.min(...items.map((i) => i.p.x));
  const maxX = Math.max(...items.map((i) => i.p.x + i.w));
  const minY = Math.min(...items.map((i) => i.p.y));
  const maxY = Math.max(...items.map((i) => i.p.y + i.h));

  for (const it of items) {
    if (mode === 'left') it.p.x = Math.round(minX);
    if (mode === 'right') it.p.x = Math.round(maxX - it.w);
    if (mode === 'top') it.p.y = Math.round(minY);
    if (mode === 'bottom') it.p.y = Math.round(maxY - it.h);
    if (mode === 'center-h') it.p.x = Math.round((minX + maxX) / 2 - it.w / 2);
    if (mode === 'center-v') it.p.y = Math.round((minY + maxY) / 2 - it.h / 2);
  }
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
}

function distributeSelection(axis) {
  const items = getSelectedBoxes();
  if (items.length < 3) return;
  pushHistory();

  if (axis === 'h') {
    items.sort((a, b) => a.p.x - b.p.x);
    const first = items[0];
    const last = items[items.length - 1];
    const totalSpan = (last.p.x + last.w) - first.p.x;
    const sumWidths = items.reduce((s, i) => s + i.w, 0);
    const gap = (totalSpan - sumWidths) / (items.length - 1);
    let cursor = first.p.x + first.w;
    for (let i = 1; i < items.length - 1; i++) {
      cursor += gap;
      items[i].p.x = Math.round(cursor);
      cursor += items[i].w;
    }
  } else {
    items.sort((a, b) => a.p.y - b.p.y);
    const first = items[0];
    const last = items[items.length - 1];
    const totalSpan = (last.p.y + last.h) - first.p.y;
    const sumHeights = items.reduce((s, i) => s + i.h, 0);
    const gap = (totalSpan - sumHeights) / (items.length - 1);
    let cursor = first.p.y + first.h;
    for (let i = 1; i < items.length - 1; i++) {
      cursor += gap;
      items[i].p.y = Math.round(cursor);
      cursor += items[i].h;
    }
  }
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
}

function distributeInFrame(axis) {
  const items = getSelectedBoxes();
  if (items.length < 2) return;
  pushHistory();
  const fw = state.conkyFrame.w;
  const fh = state.conkyFrame.h;

  if (axis === 'h') {
    items.sort((a, b) => a.p.x - b.p.x);
    const sumWidths = items.reduce((s, i) => s + i.w, 0);
    const gap = (fw - sumWidths) / (items.length - 1);
    let cursor = 0;
    for (const it of items) {
      it.p.x = Math.round(cursor);
      cursor += it.w + gap;
    }
  } else {
    items.sort((a, b) => a.p.y - b.p.y);
    const sumHeights = items.reduce((s, i) => s + i.h, 0);
    const gap = (fh - sumHeights) / (items.length - 1);
    let cursor = 0;
    for (const it of items) {
      it.p.y = Math.round(cursor);
      cursor += it.h + gap;
    }
  }
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
}

function alignToFrame(mode) {
  const items = getSelectedBoxes();
  if (!items.length) return;
  pushHistory();
  const fw = state.conkyFrame.w;
  const fh = state.conkyFrame.h;

  const minX = Math.min(...items.map((i) => i.p.x));
  const maxX = Math.max(...items.map((i) => i.p.x + i.w));
  const minY = Math.min(...items.map((i) => i.p.y));
  const maxY = Math.max(...items.map((i) => i.p.y + i.h));
  const boxW = maxX - minX;
  const boxH = maxY - minY;

  let dx = 0, dy = 0;

  if (mode === 'left') dx = -minX;
  if (mode === 'right') dx = fw - maxX;
  if (mode === 'center-h') dx = Math.round((fw - boxW) / 2) - minX;
  if (mode === 'top') dy = -minY;
  if (mode === 'bottom') dy = fh - maxY;
  if (mode === 'center-v') dy = Math.round((fh - boxH) / 2) - minY;
  if (mode === 'center-both') {
    dx = Math.round((fw - boxW) / 2) - minX;
    dy = Math.round((fh - boxH) / 2) - minY;
  }

  for (const it of items) {
    it.p.x = Math.round(it.p.x + dx);
    it.p.y = Math.round(it.p.y + dy);
  }
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
}

function mergeSelectedBlocks() {
  const items = getSelectedBoxes();
  if (items.length < 2) return;

  const minX = Math.min(...items.map((i) => i.p.x));
  const minY = Math.min(...items.map((i) => i.p.y));
  const maxX = Math.max(...items.map((i) => i.p.x + i.w));
  const maxY = Math.max(...items.map((i) => i.p.y + i.h));

  const newElements = [];
  for (const it of items) {
    const block = getBlockById(it.p.blockId);
    if (!block) continue;
    for (const elem of block.elements || []) {
      const copy = deepClone(elem);
      copy.x = Math.round((it.p.x - minX) + (elem.x || 0));
      copy.y = Math.round((it.p.y - minY) + (elem.y || 0));
      newElements.push(copy);
    }
  }

  let name = prompt('Nazwa połączonego bloczka:', `Połączony (${items.length})`);
  if (name === null) return;
  name = name.trim() || `Połączony (${items.length})`;
  pushHistory();

  const baseId = slugify(name);
  let id = baseId;
  let n = 2;
  while (state.blocksLib.some((b) => b.id === id)) id = `${baseId}-${n++}`;

  const newBlock = {
    id,
    name,
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
    elements: newElements,
  };

  state.blocksLib.push(newBlock);

  const idsToRemove = new Set(items.map((i) => i.p.id));
  state.placed = state.placed.filter((p) => !idsToRemove.has(p.id));

  const placed = {
    id: 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    blockId: id,
    x: Math.round(minX),
    y: Math.round(minY),
    group: null,
  };
  state.placed.push(placed);

  renderPalette();
  renderCanvas();
  setSelection([placed.id]);
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
  persistDefaultConfig(true);
  showToast(`Połączono ${items.length} bloczków w "${name}"`);
}

/* =========================== FONT / KOLOR / PREVIEW =========================== */

function resolveColor(colorName) {
  if (!colorName) return null;
  if (state.theme && state.theme.colors && state.theme.colors[colorName]) {
    return state.theme.colors[colorName];
  }
  return colorName;
}

function conkyFontPx(parsed) {
  const dpi = Number(state.config?.dpi) || 72;
  return Math.max(1, Math.round(parsed.sizePt * dpi / 72));
}

function buildCanvasFont(parsed) {
  const px = conkyFontPx(parsed);
  const family = (parsed.family || 'DejaVu Sans').replace(/"/g, '');
  const isMono = /mono|courier|consol/i.test(family);
  const fallback = isMono ? 'monospace' : 'sans-serif';
  const style = parsed.italic ? 'italic ' : '';
  const weight = parsed.bold ? 'bold ' : '';
  return `${style}${weight}${px}px "${family}", ${fallback}`;
}

function parseConkyFont(fontStr) {
  const result = { family: 'DejaVu Sans Mono', bold: false, italic: false, sizePt: 12 };
  if (!fontStr) return result;
  const parts = fontStr.split(':');
  result.family = parts[0].trim() || result.family;
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i].trim().toLowerCase();
    if (p === 'bold') result.bold = true;
    if (p === 'italic' || p === 'oblique') result.italic = true;
    const m = p.match(/^size=(\d+(?:\.\d+)?)$/);
    if (m) result.sizePt = parseFloat(m[1]);
  }
  return result;
}

function resolveFontString(elem) {
  if (elem.font) {
    if (state.theme.fonts && state.theme.fonts[elem.font]) {
      return state.theme.fonts[elem.font];
    }
    if (/:|size=/.test(elem.font)) return elem.font;
  }
  return state.theme.default_font;
}

function lineHeightFor(elem) {
  const parsed = parseConkyFont(resolveFontString(elem));
  return Math.ceil(conkyFontPx(parsed) * 1.2);
}

function measureTextWidth(text, elem) {
  const parsed = parseConkyFont(resolveFontString(elem));
  if (!measureTextWidth._c) measureTextWidth._c = document.createElement('canvas');
  const ctx = measureTextWidth._c.getContext('2d');
  ctx.font = buildCanvasFont(parsed);
  const t = formatPreviewText(text || '');
  return Math.ceil(ctx.measureText(t).width);
}

function formatPreviewText(raw) {
  let s = raw || '';

  s = s.replace(/\$\{color[^}]*\}/g, '');
  s = s.replace(/\$\{font[^}]*\}/g, '');
  s = s.replace(/\$\{goto[^}]*\}/g, '');
  s = s.replace(/\$\{voffset[^}]*\}/g, '');
  s = s.replace(/\$\{align[cr]\}/g, '');
  s = s.replace(/\$(?:color|font|alignc|alignr)\b/g, '');

  s = s.replace(/\$\{upspeed[^}]*\}/g, '1.4KiB/s');
  s = s.replace(/\$\{downspeed[^}]*\}/g, '24.8KiB/s');
  s = s.replace(/\$\{totaldown[^}]*\}/g, '12.6GiB');
  s = s.replace(/\$\{totalup[^}]*\}/g, '3.2GiB');
  s = s.replace(/\$\{addr[^}]*\}/g, '192.168.1.42');
  s = s.replace(/\$\{hwmon[^}]*\}/g, '46');
  s = s.replace(/\$\{fs_used[^}]*\}/g, '128GiB');
  s = s.replace(/\$\{fs_free[^}]*\}/g, '384GiB');
  s = s.replace(/\$\{fs_size[^}]*\}/g, '512GiB');
  s = s.replace(/\$\{time\s+%H:%M:%S\}/g, '14:32:08');
  s = s.replace(/\$\{time\s+%H:%M\}/g, '14:32');
  s = s.replace(/\$\{time\s+%A,\s*%d\s*%B\s*%Y\}/g, 'Tuesday, 29 December 2026');
  s = s.replace(/\$\{time\s+%A\}/g, 'Tuesday');
  s = s.replace(/\$\{time\s+%d\.%m\.%Y\}/g, '29.12.2026');
  s = s.replace(/\$\{time[^}]*\}/g, '14:32');
  s = s.replace(/\$\{execi[^}]*wget[^}]*\}/g, '203.0.113.42');
  s = s.replace(/\$\{execi[^}]*pwm[^}]*\}/g, '38%');
  s = s.replace(/\$\{execi[^}]*\}/g, '42');

  s = s.replace(/\$\{cpu\}/g, '14');
  s = s.replace(/\$cpu\b/g, '14');
  s = s.replace(/\$memperc\b/g, '39');
  s = s.replace(/\$memmax\b/g, '15.6GiB');
  s = s.replace(/\$mem\b/g, '6.2GiB');
  s = s.replace(/\$loadavg\b/g, '0.42 0.38 0.31');
  s = s.replace(/\$uptime\b/g, '3h 24m');
  s = s.replace(/\$processes\b/g, '312');
  s = s.replace(/\$running_processes\b/g, '2');
  s = s.replace(/\$nodename\b/g, 'debian');
  s = s.replace(/\$machine\b/g, 'x86_64');
  s = s.replace(/\$time\b/g, '14:32:08');

  s = s.replace(/\$\{[^}]*\}/g, '•••');
  s = s.replace(/\$[a-zA-Z_][a-zA-Z0-9_]*/g, '•');
  return s;
}

/* =========================== TOOLBAR =========================== */

function setupToolbar() {
  $('btn-export').addEventListener('click', exportLua);
  const rcBtn = $('btn-export-rc');
  if (rcBtn) rcBtn.addEventListener('click', exportConkyrc);
  $('btn-save').addEventListener('click', () => saveProject(false));
  $('btn-load').addEventListener('click', loadProject);
  $('btn-new-block').addEventListener('click', () => openBlockEditor(null));
  $('btn-settings').addEventListener('click', openSettingsModal);

  $('export-close').addEventListener('click', closeExportModal);
  $('export-save').addEventListener('click', saveExportToFile);
  $('export-copy').addEventListener('click', async () => {
    const ta = $('export-output');
    try {
      await navigator.clipboard.writeText(ta.value);
      showToast('Skopiowano do schowka');
    } catch {
      ta.focus();
      ta.select();
      document.execCommand('copy');
      showToast('Skopiowano do schowka');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const colorsModal = $('colors-modal');
      if (colorsModal) { colorsModal.remove(); return; }
      const fontsModal = $('fonts-modal');
      if (fontsModal) { fontsModal.remove(); return; }
      if ($('export-modal').classList.contains('open')) { closeExportModal(); return; }
      if ($('settings-modal').classList.contains('open')) { closeSettingsModal(); return; }
      if (state.editor.active) { cancelBlockEditor(); return; }
      if (state.tool !== 'select') { setTool('select'); return; }
      if (state.selectedIds.length) {
        setSelection([]);
      }
      return;
    }

    if (e.key === 'Delete') {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (document.querySelector('.modal.open')) return;
      if (state.editor.active) return;
      if (state.dragActive) return;
      if (state.selectedIds.length) {
        pushHistory();
        const ids = new Set(state.selectedIds);
        state.placed = state.placed.filter((p) => !ids.has(p.id));
        setSelection([]);
        renderCanvas();
        renderObjectsList();
        updateArrangeButtons();
      }
    }
  });
}

function closeExportModal() {
  $('export-modal').classList.remove('open');
}

/* =========================== SKRÓTY KLAWIATUROWE =========================== */

function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl) return;

    if (document.querySelector('.modal.open')) return;

    const shift = e.shiftKey;
    const key = e.key.toLowerCase();
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);

    if (inInput && key !== 's') return;

    if (key === 'z') {
      e.preventDefault();
      if (shift) redo(); else undo();
      return;
    }
    if (key === 'e' && shift) {
      e.preventDefault();
      exportLua();
      return;
    }
    if (key === 'e' && !shift) {
      e.preventDefault();
      if (!state.selectedId) { showToast('Zaznacz obiekt'); return; }
      const placed = state.placed.find((p) => p.id === state.selectedId);
      if (placed) openBlockEditor(placed.blockId);
      return;
    }
    if (key === 's') {
      e.preventDefault();
      if (state.editor.active && !shift) {
        saveBlockEditor();
      } else {
        saveProject(shift);
      }
      return;
    }
    if (key === 'c' && !shift) { e.preventDefault(); copySelection(); return; }
    if (key === 'v' && !shift) { e.preventDefault(); pasteClipboard(); return; }
    if (key === 'd' && !shift) { e.preventDefault(); duplicateSelection(); return; }
    if (key === 'g' && !shift) { e.preventDefault(); groupSelectionCycle(); return; }
    if (key === 'n' && !shift) { e.preventDefault(); openBlockEditor(null); return; }
  });
}

/* =========================== SCHOWEK / DUPLIKACJA =========================== */

function copySelection() {
  const selected = state.placed.filter((p) => state.selectedIds.includes(p.id));
  if (!selected.length) { showToast('Brak zaznaczonych obiektów'); return; }
  state.clipboard = deepClone(selected);
  showToast(`Skopiowano ${selected.length} obiekt(y)`);
}

function pasteClipboard() {
  if (!state.clipboard || !state.clipboard.length) {
    showToast('Schowek jest pusty');
    return;
  }
  pushHistory();
  const offset = 20;
  const newIds = [];
  for (const item of state.clipboard) {
    const id = 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    state.placed.push({
      ...deepClone(item),
      id,
      x: item.x + offset,
      y: item.y + offset,
    });
    newIds.push(id);
  }
  setSelection(newIds);
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
  showToast(`Wklejono ${state.clipboard.length} obiekt(y)`);
}

function duplicateSelection() {
  const selected = state.placed.filter((p) => state.selectedIds.includes(p.id));
  if (!selected.length) { showToast('Brak zaznaczonych obiektów'); return; }
  pushHistory();
  const offset = 20;
  const newIds = [];
  for (const item of selected) {
    const id = 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    state.placed.push({
      ...deepClone(item),
      id,
      x: item.x + offset,
      y: item.y + offset,
    });
    newIds.push(id);
  }
  setSelection(newIds);
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  updateArrangeButtons();
  showToast(`Zduplikowano ${selected.length} obiekt(y)`);
}

/* =========================== PALETA KOLORÓW =========================== */

function openColorPalette() {
  const existing = $('colors-modal');
  if (existing) { existing.remove(); return; }

  const modal = document.createElement('div');
  modal.id = 'colors-modal';
  modal.className = 'modal open';
  modal.innerHTML = `
    <div class="modal-box">
      <h3>Paleta kolorów</h3>
      <div id="colors-list" class="colors-list"></div>
      <div class="form-grid">
        <label>Nazwa<input id="color-name-input" type="text" placeholder="np. accent"></label>
        <label>HEX<input id="color-hex-input" type="text" placeholder="#4ec9b0"></label>
        <label style="align-self:end"><button id="color-add-btn" class="small">Dodaj</button></label>
      </div>
      <div class="modal-actions">
        <button class="secondary" id="colors-close-btn">Zamknij</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  renderColorsList();

  $('color-add-btn').addEventListener('click', () => {
    const name = $('color-name-input').value.trim();
    const hex = $('color-hex-input').value.trim();
    if (!name || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
      showToast('Podaj nazwę i poprawny HEX (#rrggbb)');
      return;
    }
    if (state.theme.colors && state.theme.colors[name]) {
      showToast(`Kolor "${name}" już istnieje`);
      return;
    }
    pushHistory();
    state.theme.colors = state.theme.colors || {};
    state.theme.colors[name] = hex;
    renderColorsList();
    if (state.editor.active) renderBlockElementsList();
    renderCanvas();
    persistDefaultConfig(true);
    $('color-name-input').value = '';
    $('color-hex-input').value = '';
    showToast(`Dodano kolor "${name}"`);
  });

  $('colors-close-btn').addEventListener('click', () => modal.remove());
}

function renderColorsList() {
  const list = $('colors-list');
  if (!list) return;
  list.innerHTML = '';
  const entries = Object.entries(state.theme.colors || {});
  if (!entries.length) {
    list.innerHTML = '<div style="color:#888;font-size:12px;padding:8px;">Brak kolorów w palecie.</div>';
    return;
  }
  for (const [name, hex] of entries) {
    const row = document.createElement('div');
    row.className = 'color-row';
    row.innerHTML = `
      <input type="color" value="${escapeHtml(hex)}" title="Zmień kolor">
      <input type="text" class="color-name-input" value="${escapeHtml(name)}" title="Zmień nazwę koloru">
      <code>${escapeHtml(hex)}</code>
      <button class="icon-btn" title="Usuń">×</button>
    `;

    const colorInput = row.querySelector('input[type="color"]');
    colorInput.addEventListener('input', () => {
      state.theme.colors[name] = colorInput.value;
      row.querySelector('code').textContent = colorInput.value;
      renderCanvas();
      if (state.editor.active) renderBlockElementsList();
    });
    colorInput.addEventListener('change', () => {
      pushHistory();
      persistDefaultConfig(true);
    });

    const nameInput = row.querySelector('.color-name-input');
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
      if (e.key === 'Escape') { nameInput.value = name; nameInput.blur(); }
    });
    nameInput.addEventListener('change', () => {
      const newName = nameInput.value.trim();
      if (!newName || newName === name) {
        nameInput.value = name;
        return;
      }
      if (!renameColor(name, newName)) {
        nameInput.value = name;
      }
    });

    row.querySelector('button').addEventListener('click', () => {
      if (!confirm(`Usunąć kolor "${name}"?`)) return;
      pushHistory();
      delete state.theme.colors[name];
      renderColorsList();
      if (state.editor.active) renderBlockElementsList();
      renderCanvas();
      persistDefaultConfig(true);
    });
    list.appendChild(row);
  }
}

function renameColor(oldName, newName) {
  if (!state.theme.colors || state.theme.colors[oldName] === undefined) return false;
  if (state.theme.colors[newName] !== undefined) {
    showToast(`Kolor "${newName}" już istnieje`);
    return false;
  }
  pushHistory();
  const hex = state.theme.colors[oldName];
  delete state.theme.colors[oldName];
  state.theme.colors[newName] = hex;

  for (const b of state.blocksLib) {
    for (const el of b.elements || []) {
      if (el.color === oldName) el.color = newName;
    }
  }
  if (state.editor.active && state.editor.draft) {
    for (const el of state.editor.draft.elements || []) {
      if (el.color === oldName) el.color = newName;
    }
  }
  if (state.config.default_color === oldName) {
    state.config.default_color = newName;
  }

  renderColorsList();
  renderCanvas();
  if (state.editor.active) renderBlockElementsList();
  persistDefaultConfig(true);
  showToast(`Zmieniono nazwę koloru: ${oldName} → ${newName}`);
  return true;
}

/* =========================== NARZĘDZIE TYPOGRAFICZNE =========================== */

function openFontTool() {
  const existing = $('fonts-modal');
  if (existing) { existing.remove(); return; }

  const modal = document.createElement('div');
  modal.id = 'fonts-modal';
  modal.className = 'modal open';
  modal.innerHTML = `
    <div class="modal-box">
      <h3>Czcionki</h3>
      <div id="fonts-list" class="fonts-list"></div>
      <div class="form-grid">
        <label>Nazwa<input id="font-name-input" type="text" placeholder="np. clock_big"></label>
        <label>Definicja Conky<input id="font-spec-input" type="text" placeholder="DejaVu Sans:bold:size=24"></label>
        <label style="align-self:end"><button id="font-add-btn" class="small">Dodaj</button></label>
      </div>
      <div class="modal-actions">
        <button class="secondary" id="fonts-close-btn">Zamknij</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  renderFontsList();

  $('font-add-btn').addEventListener('click', () => {
    const name = $('font-name-input').value.trim();
    const spec = $('font-spec-input').value.trim();
    if (!name || !spec) {
      showToast('Podaj nazwę i definicję czcionki');
      return;
    }
    if (state.theme.fonts && state.theme.fonts[name]) {
      showToast(`Czcionka "${name}" już istnieje`);
      return;
    }
    pushHistory();
    state.theme.fonts = state.theme.fonts || {};
    state.theme.fonts[name] = spec;
    renderFontsList();
    if (state.editor.active) renderBlockElementsList();
    renderCanvas();
    persistDefaultConfig(true);
    $('font-name-input').value = '';
    $('font-spec-input').value = '';
    showToast(`Dodano czcionkę "${name}"`);
  });

  $('fonts-close-btn').addEventListener('click', () => modal.remove());
}

function renderFontsList() {
  const list = $('fonts-list');
  if (!list) return;
  list.innerHTML = '';
  const entries = Object.entries(state.theme.fonts || {});
  if (!entries.length) {
    list.innerHTML = '<div style="color:#888;font-size:12px;padding:8px;">Brak czcionek w palecie.</div>';
    return;
  }
  for (const [name, spec] of entries) {
    const row = document.createElement('div');
    row.className = 'font-row';
    row.innerHTML = `
      <span class="font-name">${escapeHtml(name)}</span>
      <input type="text" class="font-spec-input" value="${escapeHtml(spec)}">
      <button class="icon-btn" title="Usuń">×</button>
    `;
    const specInput = row.querySelector('.font-spec-input');
    specInput.addEventListener('change', () => {
      pushHistory();
      state.theme.fonts[name] = specInput.value;
      renderCanvas();
      if (state.editor.active) renderBlockElementsList();
      persistDefaultConfig(true);
    });
    row.querySelector('button').addEventListener('click', () => {
      if (!confirm(`Usunąć czcionkę "${name}"?`)) return;
      pushHistory();
      delete state.theme.fonts[name];
      renderFontsList();
      if (state.editor.active) renderBlockElementsList();
      renderCanvas();
      persistDefaultConfig(true);
    });
    list.appendChild(row);
  }
}

/* =========================== USTAWIENIA =========================== */

function setupSettingsModal() {
  $('settings-cancel').addEventListener('click', closeSettingsModal);
  $('settings-save').addEventListener('click', async () => {
    pushHistory();
    state.desktop.width = Math.max(640, parseInt($('s-desktop-w').value, 10) || 1920);
    state.desktop.height = Math.max(480, parseInt($('s-desktop-h').value, 10) || 1080);

    const preset = $('s-wallpaper-preset').value;
    if (preset !== 'custom') {
      state.desktop.wallpaper = preset;
    } else if (!state.desktop.wallpaper || !state.desktop.wallpaper.startsWith('data:')) {
      state.desktop.wallpaper = 'preset:dusk';
    }

    state.config.alignment = $('s-alignment').value;
    state.config.gap_x = parseInt($('s-gap-x').value, 10) || 0;
    state.config.gap_y = parseInt($('s-gap-y').value, 10) || 0;
    state.config.minimum_width = Math.max(100, parseInt($('s-min-w').value, 10) || 1335);
    state.config.minimum_height = Math.max(100, parseInt($('s-min-h').value, 10) || 800);
    state.config.update_interval = parseFloat($('s-update').value) || 1.0;
    state.config.default_color = $('s-default-color').value;
    state.config.background = $('s-bg').checked;
    state.config.own_window_transparent = $('s-transparent').checked;
    state.config.use_xft = $('s-xft').checked;
    const dpiEl = $('s-dpi');
    state.config.dpi = dpiEl ? Math.max(48, parseInt(dpiEl.value, 10) || 72) : (state.config.dpi || 72);

    closeSettingsModal();
    state.zoomMode = 'fit';
    fitToViewport();
    renderCanvas();
    await persistDefaultConfig(false, true);
  });

  $('settings-reset-defaults').addEventListener('click', async () => {
    if (!confirm('Przywrócić domyślne ustawienia pulpitu i Conky z pliku blocks.json?')) return;
    try {
      const res = await fetch('blocks.json', { cache: 'no-store' });
      const data = await res.json();
      pushHistory();
      if (data.desktop) state.desktop = deepClone(data.desktop);
      if (data.config) state.config = deepClone(data.config);
      if (data.theme) state.theme = deepClone(data.theme);
      closeSettingsModal();
      state.zoomMode = 'fit';
      fitToViewport();
      renderCanvas();
      await persistDefaultConfig(false, true);
      showToast('Przywrócono domyślne ustawienia');
    } catch (err) {
      showToast('Nie udało się przywrócić domyślnych: ' + err.message);
    }
  });

  $('s-wallpaper-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.desktop.wallpaper = reader.result;
      $('s-wallpaper-preset').value = 'custom';
      applyDesktopLayout();
    };
    reader.readAsDataURL(file);
  });
}

function closeSettingsModal() {
  $('settings-modal').classList.remove('open');
}

async function openSettingsModal() {
  $('s-desktop-w').value = state.desktop.width;
  $('s-desktop-h').value = state.desktop.height;
  const presetSel = $('s-wallpaper-preset');
  if (state.desktop.wallpaper && state.desktop.wallpaper.startsWith('data:')) {
    presetSel.value = 'custom';
  } else {
    presetSel.value = state.desktop.wallpaper || 'preset:dusk';
  }
  $('s-alignment').value = state.config.alignment || 'top_middle';
  $('s-gap-x').value = state.config.gap_x ?? 0;
  $('s-gap-y').value = state.config.gap_y ?? 0;
  $('s-min-w').value = state.config.minimum_width ?? 1335;
  $('s-min-h').value = state.config.minimum_height ?? 800;
  $('s-update').value = state.config.update_interval ?? 1.0;
  $('s-default-color').value = state.config.default_color ?? '';
  $('s-bg').checked = !!state.config.background;
  $('s-transparent').checked = !!state.config.own_window_transparent;
  $('s-xft').checked = !!state.config.use_xft;
  const dpiEl = $('s-dpi');
  if (dpiEl) dpiEl.value = state.config.dpi ?? 72;
  $('settings-modal').classList.add('open');
}

/* =========================== EDYTOR BLOCZKA =========================== */

function slugify(str) {
  return String(str).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'block';
}

function setupBlockEditor() {
  $('be-back').addEventListener('click', cancelBlockEditor);
  $('be-cancel').addEventListener('click', cancelBlockEditor);
  $('be-save').addEventListener('click', saveBlockEditor);

  $('be-add-element').addEventListener('click', () => {
    if (!state.editor.active) return;
    const els = state.editor.draft.elements;
    let maxY = 0;
    for (const el of els) {
      const bottom = (el.y || 0) + (el.kind === 'text' ? lineHeightFor(el) : (el.height || 20));
      if (bottom > maxY) maxY = bottom;
    }
    els.push({ kind: 'text', x: 0, y: Math.round(maxY + 4), text: 'nowy tekst: $cpu%', color: 'white' });
    renderBlockElementsList();
    renderCanvas();
  });

  $('be-autosize').addEventListener('click', () => {
    if (!state.editor.active) return;
    const d = state.editor.draft;
    let maxX = 20, maxY = 10;
    for (const el of d.elements || []) {
      let w, h;
      if (el.kind === 'text') {
        w = measureTextWidth(el.text || '', el) + 6;
        h = lineHeightFor(el);
      } else if (el.kind === 'graph' || el.kind === 'bar') {
        w = el.width || 150;
        h = el.height || (el.kind === 'bar' ? 8 : 30);
      } else if (el.kind === 'hr') {
        w = el.width || 200;
        h = 2;
      } else {
        w = 100; h = 20;
      }
      maxX = Math.max(maxX, (el.x || 0) + w + 10);
      maxY = Math.max(maxY, (el.y || 0) + h + 8);
    }
    d.width = Math.round(maxX);
    d.height = Math.round(maxY);
    $('be-width').value = d.width;
    $('be-height').value = d.height;
    renderCanvas();
    renderObjectsList();
  });

  $('be-name').addEventListener('input', () => {
    if (!state.editor.active) return;
    state.editor.draft.name = $('be-name').value;
    renderCanvas();
    renderObjectsList();
  });
  $('be-id').addEventListener('input', () => {
    if (!state.editor.active) return;
    state.editor.draft.id = $('be-id').value;
  });
  $('be-width').addEventListener('input', () => {
    if (!state.editor.active) return;
    state.editor.draft.width = Math.max(10, parseInt($('be-width').value, 10) || 10);
    renderCanvas();
    renderObjectsList();
  });
  $('be-height').addEventListener('input', () => {
    if (!state.editor.active) return;
    state.editor.draft.height = Math.max(10, parseInt($('be-height').value, 10) || 10);
    renderCanvas();
    renderObjectsList();
  });
}

function showEditorView(show) {
  $('palette-view').classList.toggle('hidden', show);
  $('block-editor-view').classList.toggle('hidden', !show);
  if (show && state.ui.leftCollapsed) {
    setLeftCollapsed(false);
  }
}

function openBlockEditor(blockId) {
  if (state.editor.active) {
    showToast('Najpierw zakończ edycję bieżącego bloczka');
    return;
  }

  if (blockId) {
    const existing = state.blocksLib.find((b) => b.id === blockId);
    if (!existing) return;
    state.editor = {
      active: true,
      isNew: false,
      originalId: blockId,
      draft: deepClone(existing),
    };
    $('block-editor-title').textContent = 'Edytuj bloczek';
  } else {
    state.editor = {
      active: true,
      isNew: true,
      originalId: null,
      draft: {
        id: '',
        name: 'Nowy bloczek',
        width: 350,
        height: 60,
        elements: [{ kind: 'text', x: 0, y: 0, text: 'cpu: $cpu%', color: 'white' }],
      },
    };
    $('block-editor-title').textContent = 'Nowy bloczek';
  }

  const d = state.editor.draft;
  $('be-name').value = d.name || '';
  $('be-id').value = d.id || '';
  $('be-width').value = d.width || 350;
  $('be-height').value = d.height || 60;

  renderBlockElementsList();
  showEditorView(true);
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
}

function cancelBlockEditor() {
  if (!state.editor.active) return;
  state.editor = { active: false, isNew: false, originalId: null, draft: null };
  showEditorView(false);
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
}

function saveBlockEditor() {
  if (!state.editor.active) return;
  pushHistory();
  const d = state.editor.draft;
  const name = ($('be-name').value || '').trim() || 'Bez nazwy';
  let id = ($('be-id').value || '').trim() || slugify(name);
  const width = Math.max(10, parseInt($('be-width').value, 10) || d.width || 100);
  const height = Math.max(10, parseInt($('be-height').value, 10) || d.height || 60);

  d.name = name;
  d.width = width;
  d.height = height;

  const origId = state.editor.originalId;
  const taken = (candidate) =>
    state.blocksLib.some((b) => b.id === candidate && !(!state.editor.isNew && b.id === origId));

  let finalId = id;
  let n = 2;
  while (taken(finalId)) finalId = `${id}-${n++}`;
  d.id = finalId;

  if (state.editor.isNew) {
    state.blocksLib.push(d);
  } else {
    const idx = state.blocksLib.findIndex((b) => b.id === origId);
    if (idx >= 0) state.blocksLib[idx] = d;
    if (origId !== finalId) {
      for (const placed of state.placed) {
        if (placed.blockId === origId) placed.blockId = finalId;
      }
    }
  }

  state.editor = { active: false, isNew: false, originalId: null, draft: null };
  showEditorView(false);
  renderPalette();
  renderCanvas();
  renderObjectsList();
  updateObjectDetails();
  persistDefaultConfig(true);
  showToast('Zapisano bloczek: ' + d.name);
}

function renderBlockElementsList() {
  const container = $('be-elements');
  container.innerHTML = '';
  if (!state.editor.active) return;
  const d = state.editor.draft;

  const colorOptions = Object.keys(state.theme.colors || {});
  const fontOptions = Object.keys(state.theme.fonts || {});
  const graphKinds = [
    'cpugraph', 'memgraph', 'upspeedgraph', 'downspeedgraph',
    'loadgraph', 'execgraph', 'fs_bar', 'cpubar', 'membar', 'battery_bar',
  ];

  const live = () => { renderCanvas(); renderObjectsList(); };

  d.elements.forEach((elem, idx) => {
    const card = document.createElement('div');
    card.className = 'be-element';

    const head = document.createElement('div');
    head.className = 'be-elem-head';
    head.innerHTML = `<span>Element #${idx + 1} — ${escapeHtml(elem.kind)}</span>`;
    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn';
    delBtn.type = 'button';
    delBtn.textContent = 'Usuń';
    delBtn.addEventListener('click', () => {
      d.elements.splice(idx, 1);
      renderBlockElementsList();
      live();
    });
    head.appendChild(delBtn);
    card.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'be-grid';

    function field(labelText, inputEl, spanClass = '') {
      const label = document.createElement('label');
      if (spanClass) label.className = spanClass;
      label.textContent = labelText;
      label.appendChild(inputEl);
      grid.appendChild(label);
    }
    function numInput(val, onChange, min = null) {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.value = val ?? 0;
      if (min !== null) inp.min = String(min);
      inp.addEventListener('input', () => onChange(parseFloat(inp.value) || 0));
      return inp;
    }
    function textInput(val, onChange, placeholder = '') {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = val ?? '';
      inp.placeholder = placeholder;
      inp.addEventListener('input', () => onChange(inp.value));
      return inp;
    }
    function textareaInput(val, onChange, placeholder = '') {
      const ta = document.createElement('textarea');
      ta.className = 'be-textarea';
      ta.rows = 2;
      ta.value = val ?? '';
      ta.placeholder = placeholder;
      ta.addEventListener('input', () => onChange(ta.value));
      return ta;
    }

    const kindSel = document.createElement('select');
    for (const k of ['text', 'graph', 'bar', 'hr']) {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = k;
      if (elem.kind === k) opt.selected = true;
      kindSel.appendChild(opt);
    }
    kindSel.addEventListener('change', () => {
      elem.kind = kindSel.value;
      if (elem.kind === 'graph' || elem.kind === 'bar') {
        if (!elem.graph_kind) elem.graph_kind = elem.kind === 'bar' ? 'cpubar' : 'cpugraph';
        if (!elem.width) elem.width = 170;
        if (!elem.height) elem.height = elem.kind === 'bar' ? 8 : 30;
      }
      if (elem.kind === 'text' && !elem.text) elem.text = 'tekst: $cpu%';
      if (elem.kind === 'hr' && !elem.width) elem.width = 200;
      renderBlockElementsList();
      live();
    });
    field('Rodzaj', kindSel);

    if (elem.kind === 'text') {
      const colorSel = document.createElement('select');
      const emptyOpt = document.createElement('option');
      emptyOpt.value = ''; emptyOpt.textContent = '(domyślny)';
      colorSel.appendChild(emptyOpt);
      for (const c of colorOptions) {
        const opt = document.createElement('option');
        opt.value = c; opt.textContent = c;
        if (elem.color === c) opt.selected = true;
        colorSel.appendChild(opt);
      }
      const customOpt = document.createElement('option');
      customOpt.value = '__custom__'; customOpt.textContent = '(hex/CSS)';
      colorSel.appendChild(customOpt);
      if (elem.color && !colorOptions.includes(elem.color)) colorSel.value = '__custom__';
      colorSel.addEventListener('change', () => {
        if (colorSel.value === '__custom__') {
          elem.color = prompt('Kolor (hex lub nazwa CSS):', elem.color || '#ffffff') || '';
        } else {
          elem.color = colorSel.value;
        }
        live();
      });
      field('Kolor', colorSel);

      field('X', numInput(elem.x, (v) => { elem.x = v; live(); }, 0));
      field('Y', numInput(elem.y, (v) => { elem.y = v; live(); }, 0));

      const fontSel = document.createElement('select');
      const defOpt = document.createElement('option');
      defOpt.value = ''; defOpt.textContent = '(default_font)';
      fontSel.appendChild(defOpt);
      for (const f of fontOptions) {
        const opt = document.createElement('option');
        opt.value = f; opt.textContent = f;
        if (elem.font === f) opt.selected = true;
        fontSel.appendChild(opt);
      }
      fontSel.addEventListener('change', () => {
        elem.font = fontSel.value || undefined;
        live();
      });
      field('Font', fontSel, 'span-2');

      field('Treść (zmienne Conky)', textareaInput(elem.text, (v) => { elem.text = v; live(); }, 'np. cpu: $cpu%'), 'span-2');
    }

    if (elem.kind === 'graph' || elem.kind === 'bar') {
      const gkSel = document.createElement('select');
      for (const gk of graphKinds) {
        const opt = document.createElement('option');
        opt.value = gk; opt.textContent = gk;
        if (elem.graph_kind === gk) opt.selected = true;
        gkSel.appendChild(opt);
      }
      gkSel.addEventListener('change', () => { elem.graph_kind = gkSel.value; live(); });
      field('Typ', gkSel);

      if (elem.kind === 'bar') {
        const colorSel = document.createElement('select');
        const emptyOpt = document.createElement('option');
        emptyOpt.value = ''; emptyOpt.textContent = '(domyślny)';
        colorSel.appendChild(emptyOpt);
        for (const c of colorOptions) {
          const opt = document.createElement('option');
          opt.value = c; opt.textContent = c;
          if (elem.color === c) opt.selected = true;
          colorSel.appendChild(opt);
        }
        colorSel.addEventListener('change', () => { elem.color = colorSel.value || undefined; live(); });
        field('Kolor', colorSel);
      } else {
        field('Flagi', textInput(elem.flags, (v) => { elem.flags = v; }, '-t / -l'));
      }

      field('X', numInput(elem.x, (v) => { elem.x = v; live(); }, 0));
      field('Y', numInput(elem.y, (v) => { elem.y = v; live(); }, 0));
      field('Szerokość', numInput(elem.width ?? 170, (v) => { elem.width = v; live(); }, 1));
      field('Wysokość', numInput(elem.height ?? (elem.kind === 'bar' ? 8 : 30), (v) => { elem.height = v; live(); }, 1));

      if (elem.kind === 'graph') {
        field('Kolory (hex hex)', textInput(elem.colors, (v) => { elem.colors = v; live(); }, 'ffffff 888888'), 'span-2');
      }

      const ifacePlaceholder = state.defaultInterface || 'wlan0';
      field(
        'Interfejs / ścieżka',
        textInput(elem.interface, (v) => { elem.interface = v; }, ifacePlaceholder),
        'span-2'
      );

      if (elem.kind === 'graph') {
        field('Komenda (execgraph)', textareaInput(elem.command, (v) => { elem.command = v; }, 'dla execgraph'), 'span-2');
      }
    }

    if (elem.kind === 'hr') {
      field('X', numInput(elem.x, (v) => { elem.x = v; live(); }, 0));
      field('Y', numInput(elem.y, (v) => { elem.y = v; live(); }, 0));
      field('Szerokość', numInput(elem.width ?? 200, (v) => { elem.width = v; live(); }, 1), 'span-2');
    }

    card.appendChild(grid);
    container.appendChild(card);
  });
}

/* =========================== EKSPORT / ZAPIS / ODCZYT =========================== */

function buildExportElements() {
  const elements = [];
  for (const placed of state.placed) {
    const block = getBlockById(placed.blockId);
    if (!block) continue;
    for (const elem of block.elements || []) {
      elements.push({
        ...elem,
        x: placed.x + (elem.x || 0),
        y: placed.y + (elem.y || 0),
        line_height: lineHeightFor(elem),
      });
    }
  }
  return elements;
}

async function exportLua() {
  try {
    const elements = buildExportElements();
    const request = { elements, theme: state.theme, config: state.config };
    const lua = await window.__TAURI__.core.invoke('export_lua', { request });
    state.lastExportType = 'lua';
    $('export-output').value = lua;
    $('export-modal').classList.add('open');
  } catch (err) {
    console.error(err);
    showToast('Błąd eksportu: ' + (err?.message || err));
  }
}

async function exportConkyrc() {
  try {
    const elements = buildExportElements();
    const request = { elements, theme: state.theme, config: state.config };
    const rc = await window.__TAURI__.core.invoke('export_conkyrc', { request });
    state.lastExportType = 'rc';
    $('export-output').value = rc;
    $('export-modal').classList.add('open');
  } catch (err) {
    console.error(err);
    showToast('Błąd eksportu conkyrc: ' + (err?.message || err));
  }
}

async function saveExportToFile() {
  try {
    const content = $('export-output').value;
    const isRC = state.lastExportType === 'rc';
    const path = await window.__TAURI__.dialog.save({
      title: isRC ? 'Zapisz conkyrc' : 'Zapisz konfigurację Conky',
      defaultPath: isRC ? '.conkyrc' : 'conky.conf',
      filters: isRC
        ? [{ name: 'Conky config', extensions: ['conkyrc', 'rc', '*'] }]
        : [{ name: 'Conky Lua', extensions: ['conf', 'lua'] }],
    });
    if (!path) return;
    await window.__TAURI__.core.invoke('write_text_file', { path, content });
    showToast('Zapisano plik: ' + path);
  } catch (err) {
    console.error(err);
    showToast('Nie udało się zapisać pliku: ' + (err?.message || err));
  }
}

async function saveProject(asNew = false) {
  try {
    const data = {
      version: 5,
      theme: state.theme,
      config: state.config,
      desktop: state.desktop,
      blocksLib: state.blocksLib,
      placed: state.placed,
    };
    let path = state.projectPath;
    if (asNew || !path) {
      path = await window.__TAURI__.dialog.save({
        title: asNew ? 'Zapisz projekt jako' : 'Zapisz projekt',
        defaultPath: state.projectPath || 'conky-project.json',
        filters: [{ name: 'Projekt JSON', extensions: ['json'] }],
      });
      if (!path) return;
      state.projectPath = path;
    }
    await window.__TAURI__.core.invoke('write_text_file', {
      path,
      content: JSON.stringify(data, null, 2),
    });
    state.dirty = false;
    showToast('Zapisano projekt: ' + path);
  } catch (err) {
    console.error(err);
    showToast('Nie udało się zapisać projektu: ' + (err?.message || err));
  }
}

async function loadProject() {
  try {
    const path = await window.__TAURI__.dialog.open({
      title: 'Wczytaj projekt',
      multiple: false,
      filters: [{ name: 'Projekt JSON', extensions: ['json'] }],
    });
    if (!path) return;
    const text = await window.__TAURI__.core.invoke('read_text_file', { path });
    const data = JSON.parse(text);

    if (state.editor.active) cancelBlockEditor();

    pushHistory();
    if (data.theme) state.theme = data.theme;
    if (data.config) state.config = data.config;
    if (data.desktop) state.desktop = data.desktop;
    if (data.blocksLib) state.blocksLib = data.blocksLib;
    if (data.placed) state.placed = data.placed;
    state.projectPath = path;
    setSelection([]);

    state.zoomMode = 'fit';
    fitToViewport();
    renderPalette();
    renderCanvas();
    renderObjectsList();
    updateObjectDetails();
    updateArrangeButtons();
    showToast('Wczytano projekt: ' + path);
  } catch (err) {
    console.error(err);
    showToast('Nie udało się wczytać projektu: ' + (err?.message || err));
  }
}

init().catch(console.error);
