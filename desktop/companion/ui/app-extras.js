// Phone app extras: a splash screen while the app starts, and a small "shameless self-promo"
// pop-up with links to DanVibes' Twitch channel and website on the game select screen.
// Only in the Android app (or with ?splash=1 / ?promo=1 for testing) — never in OBS.

export const PROMO = {
  twitch: { label: 'twitch.tv/danvibes', url: 'https://www.twitch.tv/danvibes' },
  site: { label: 'danvibes.me', url: 'https://danvibes.me' },
};

const SPLASH_MS = 2600;   // shown at least this long
const PROMO_MS = 20000;   // the pop-up hides itself after this long

// Shows the splash at once; call the returned done() when the app is ready. It fades out once
// both the minimum time has passed and done() was called. A tap skips the wait.
export function showSplash({ minMs = SPLASH_MS } = {}) {
  const el = document.createElement('div');
  el.className = 'app-splash';
  el.innerHTML = `
    <img src="ui/img/logo-512.png" alt="">
    <h1>Stream Board Games</h1>
    <p>by <b>DanVibes</b></p>
    <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>`;
  document.body.append(el);
  let ready = false, waited = false, gone = false;
  let resolveClosed;
  const closed = new Promise((r) => { resolveClosed = r; });
  const close = () => {
    if (gone) return;
    gone = true;
    el.classList.add('hide');
    setTimeout(() => { el.remove(); resolveClosed(); }, 550);
  };
  const check = () => { if (ready && waited) close(); };
  setTimeout(() => { waited = true; check(); }, minMs);
  el.addEventListener('click', () => { waited = true; check(); });
  return { done: () => { ready = true; check(); }, closed };
}

const ICON_STREAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M10 8.5v5l4-2.5z"/></svg>';
const ICON_GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';

// The pop-up shows on the game select screen once per app start, until closed, until a game
// is picked, or for PROMO_MS.
export function startPromo(session, { ms = PROMO_MS } = {}) {
  const el = document.createElement('div');
  el.className = 'app-promo hide';
  el.setAttribute('role', 'complementary');
  el.innerHTML = `
    <div class="promo-title">Shameless self-promo<small>#NoAdsInThisApp :)</small></div>
    <a class="twitch" href="${PROMO.twitch.url}" target="_blank" rel="noopener">${ICON_STREAM}${PROMO.twitch.label}</a>
    <a class="site" href="${PROMO.site.url}" target="_blank" rel="noopener">${ICON_GLOBE}${PROMO.site.label}</a>
    <button class="promo-close" type="button" aria-label="Close">×</button>`;
  document.body.append(el);
  let shown = false, done = false, timer = null;
  const hide = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    el.classList.add('hide');
    setTimeout(() => el.remove(), 400);
  };
  const show = () => {
    if (shown || done) return;
    shown = true;
    requestAnimationFrame(() => el.classList.remove('hide'));
    timer = setTimeout(hide, ms);
  };
  el.querySelector('.promo-close').addEventListener('click', hide);
  session.on('phase', (phase) => { if (phase !== 'menu') hide(); });
  if (session.phase === 'menu') show();
  return { show, hide, el };
}
