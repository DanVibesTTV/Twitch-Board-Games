// The web app: the app's files opened in a phone's browser (GitHub Pages /app/), mainly for
// iPhones, which get no APK. Safari can add it to the home screen (mobile/build-www.mjs writes
// the manifest and the Apple meta tags). Two things the Android app gets from Android:
//   - landscape only: iOS doesn't let a web page lock the rotation, so in portrait a screen asks
//     to turn the phone sideways (the boards and the side panel are laid out for 16:9);
//   - installing: in Safari (not yet on the home screen) a hint shows how to add it, once per
//     start, until it's closed for good.

const KEY_HINT = 'boardgames.webapp.installHint'; // 'closed' = don't show again

const ICON_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>';

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => navigator.standalone === true || !!globalThis.matchMedia?.('(display-mode: standalone)').matches;

// The "turn your phone sideways" screen (CSS shows it in portrait on phone-sized screens).
export function startWebApp() {
  document.body.classList.add('web-app');
  if (isInstalled()) document.body.classList.add('installed');
  const el = document.createElement('div');
  el.className = 'rotate-hint';
  el.setAttribute('role', 'alert');
  el.innerHTML = `
    <div class="rotate-phone" aria-hidden="true"><i></i></div>
    <b>Turn your phone sideways</b>
    <span>The board games are made for landscape.</span>
    ${isIos() ? '<small>Nothing happens? Swipe down from the top right and turn off the rotation lock (the 🔒 icon).</small>' : ''}`;
  document.body.append(el);
}

// Safari on an iPhone/iPad, not on the home screen yet: how to add it. Returns true when shown.
export function showInstallHint({ ms = 30000 } = {}) {
  if (!isIos() || isInstalled()) return false;
  try { if (localStorage.getItem(KEY_HINT) === 'closed') return false; } catch { /* private mode */ }
  const el = document.createElement('div');
  el.className = 'install-hint hide';
  el.setAttribute('role', 'complementary');
  el.innerHTML = `
    <img src="ui/img/apple-touch-icon.png" alt="">
    <div><b>Add it to your home screen</b>
      <span>Tap ${ICON_SHARE} <b>Share</b>, then <b>Add to Home Screen</b>. It opens full screen like an app.</span></div>
    <button class="hint-close" type="button" aria-label="Don't show again">×</button>`;
  document.body.append(el);
  const hide = () => { el.classList.add('hide'); setTimeout(() => el.remove(), 400); };
  el.querySelector('.hint-close').addEventListener('click', () => {
    try { localStorage.setItem(KEY_HINT, 'closed'); } catch { /* ignore */ }
    hide();
  });
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('hide')));
  setTimeout(hide, ms);
  return true;
}
