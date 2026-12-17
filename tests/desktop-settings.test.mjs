// Desktop app settings (desktop/display.js): cleaning settings.json, resolutions, UI zoom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSettings, resolutionsFor, effectiveResolution, zoomFor, DEFAULT_SETTINGS } from '../desktop/display.js';

test('desktop settings: anything becomes valid settings', () => {
  assert.deepEqual(sanitizeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(sanitizeSettings('nonsense'), { ...DEFAULT_SETTINGS });
  const s = sanitizeSettings({ windowMode: 'fullscreen', resolution: { width: 1920, height: 1080 }, uiScale: 1.25, sfxVolume: 3, muted: true, evil: 1 });
  assert.deepEqual(s, { version: 1, windowMode: 'fullscreen', resolution: { width: 1920, height: 1080 }, uiScale: 1.25, sfxVolume: 1, muted: true, streamerMode: false });
  assert.equal(sanitizeSettings({ streamerMode: true }).streamerMode, true);
  assert.equal(sanitizeSettings({ streamerMode: 'yes' }).streamerMode, false);
  assert.equal(sanitizeSettings({ windowMode: 'maximised' }).windowMode, 'windowed');
  assert.equal(sanitizeSettings({ resolution: { width: 640, height: 480 } }).resolution, null, 'below the minimum');
  assert.equal(sanitizeSettings({ uiScale: 7 }).uiScale, 'auto');
  assert.equal(sanitizeSettings({ sfxVolume: -1 }).sfxVolume, 0);
});

test('desktop settings: resolutions that fit the screen; windowed picks the largest that fits', () => {
  const screen = { width: 1920, height: 1080, scaleFactor: 1 };
  const win = resolutionsFor(screen, 'windowed');
  assert.ok(win.every((r) => r.width < 1920 && r.height < 1080));
  assert.deepEqual(win[0], { width: 1680, height: 1050 });
  assert.deepEqual(resolutionsFor(screen, 'fullscreen')[0], { width: 1920, height: 1080 });
  assert.deepEqual(effectiveResolution({ ...DEFAULT_SETTINGS }, screen), { width: 1680, height: 1050 });
  assert.deepEqual(effectiveResolution({ ...DEFAULT_SETTINGS, resolution: { width: 1280, height: 720 } }, screen), { width: 1280, height: 720 });
  assert.deepEqual(effectiveResolution({ ...DEFAULT_SETTINGS, resolution: { width: 2560, height: 1440 } }, screen), { width: 1680, height: 1050 }, 'too big for this screen');
  assert.deepEqual(effectiveResolution({ ...DEFAULT_SETTINGS, windowMode: 'borderless' }, screen), { width: 1920, height: 1080 });
});

test('desktop settings: automatic UI scale grows with the screen, after the system scaling', () => {
  const auto = { ...DEFAULT_SETTINGS };
  assert.equal(zoomFor(auto, { width: 1920, height: 1080, scaleFactor: 1 }), 1);
  assert.equal(zoomFor(auto, { width: 2560, height: 1440, scaleFactor: 1 }), 1.25);
  assert.equal(zoomFor(auto, { width: 3840, height: 2160, scaleFactor: 2 }), 1, '4K at 200 %: already scaled');
  assert.equal(zoomFor(auto, { width: 3840, height: 2160, scaleFactor: 1 }), 2);
  assert.equal(zoomFor(auto, { width: 1366, height: 768, scaleFactor: 1 }), 1, 'never below 1');
  assert.equal(zoomFor({ ...auto, uiScale: 0.9 }, { width: 3840, height: 2160, scaleFactor: 1 }), 0.9);
});
