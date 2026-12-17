// Desktop app settings: the pure part (no DOM, no Electron), shared by the Electron main process,
// the Setup menu (ui/setup.js) and the tests. Taken from Megacity Tycoon - Standalone
// (src/settings/display.js) without its Megacity-only graphics options.
//
// Saved as settings.json in the app-data folder (%APPDATA%\stream-board-games on Windows).

export const SETTINGS_VERSION = 1;

export const WINDOW_MODES = [
  { id: 'windowed', name: 'Windowed', hint: 'A normal window with a title bar. The resolution is the window size.' },
  { id: 'borderless', name: 'Borderless', hint: 'Fills the screen without borders. Quick to switch apps.' },
  { id: 'fullscreen', name: 'Fullscreen', hint: 'Fills the screen in fullscreen mode.' },
];

// Zoom of the whole page (board and panel), on top of the system's own scaling.
export const UI_SCALES = ['auto', 0.75, 0.9, 1, 1.25, 1.5, 1.75, 2];

// Common PC resolutions (physical pixels). Offered: the ones that fit the screen, plus the screen's own.
export const COMMON_RESOLUTIONS = [
  [1280, 720], [1280, 800], [1366, 768], [1440, 900], [1600, 900], [1680, 1050],
  [1920, 1080], [1920, 1200], [2560, 1080], [2560, 1440], [2560, 1600], [3440, 1440],
  [3840, 1600], [3840, 2160], [5120, 1440], [5120, 2880],
];

export const MIN_RESOLUTION = { width: 1024, height: 600 };

export const DEFAULT_SETTINGS = Object.freeze({
  version: SETTINGS_VERSION,
  windowMode: 'windowed',
  resolution: null, // null = a window that fits the screen (windowed) or the screen itself
  uiScale: 'auto',
  sfxVolume: 0.8,   // linear 0..1
  muted: false,
  // Streamer mode: the companion (OBS overlay, Dock, Twitch login, control panel) runs inside the app.
  streamerMode: false,
});

const isRes = (r) => r && Number.isInteger(r.width) && Number.isInteger(r.height)
  && r.width >= MIN_RESOLUTION.width && r.height >= MIN_RESOLUTION.height && r.width <= 16384 && r.height <= 16384;

// Anything (a hand-edited or old settings.json) → valid settings. Unknown keys are dropped.
export function sanitizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return s;
  if (WINDOW_MODES.some((m) => m.id === raw.windowMode)) s.windowMode = raw.windowMode;
  if (raw.resolution === null || isRes(raw.resolution)) s.resolution = raw.resolution ? { width: raw.resolution.width, height: raw.resolution.height } : null;
  if (UI_SCALES.includes(raw.uiScale)) s.uiScale = raw.uiScale;
  if (typeof raw.sfxVolume === 'number' && Number.isFinite(raw.sfxVolume)) s.sfxVolume = Math.min(1, Math.max(0, raw.sfxVolume));
  if (typeof raw.muted === 'boolean') s.muted = raw.muted;
  if (typeof raw.streamerMode === 'boolean') s.streamerMode = raw.streamerMode;
  return s;
}

// Resolutions to offer for a screen ({ width, height } in physical pixels), largest first.
// Windowed: only sizes smaller than the screen (a window needs room for its frame and the taskbar).
export function resolutionsFor(screen, mode = 'windowed') {
  const fits = COMMON_RESOLUTIONS
    .filter(([w, h]) => (mode === 'windowed' ? w < screen.width && h < screen.height : w <= screen.width && h <= screen.height))
    .map(([width, height]) => ({ width, height }));
  if (mode !== 'windowed' && !fits.some((r) => r.width === screen.width && r.height === screen.height)) fits.push({ width: screen.width, height: screen.height });
  return fits.sort((a, b) => b.width * b.height - a.width * a.height);
}

// The resolution actually used. Windowed without a choice: the largest common size that fits
// (at least the minimum); borderless and fullscreen: the screen itself.
export function effectiveResolution(settings, screen) {
  if (settings.windowMode !== 'windowed') return { width: screen.width, height: screen.height };
  const list = resolutionsFor(screen, 'windowed');
  const chosen = settings.resolution && list.find((r) => r.width === settings.resolution.width && r.height === settings.resolution.height);
  return chosen ?? list[0] ?? { ...MIN_RESOLUTION };
}

// Zoom factor for the page. 'auto': 1 up to 1080p, then grows with the screen so the panel stays
// readable on 1440p and 4K (the system's own scaling is already included by Electron).
export function zoomFor(settings, screen) {
  if (settings.uiScale !== 'auto') return settings.uiScale;
  const sf = screen.scaleFactor || 1;
  const cssHeight = screen.height / sf; // what the page sees
  return Math.min(2, Math.max(1, Math.round((cssHeight / 1080) * 4) / 4));
}
