// Join links for same-WiFi games — what the host's QR code contains.
//
//   https://<site>/join/#a=192.168.1.23:47823&n=Dan
//
// Scanned inside the app (📷 Scan QR code) the address is read straight from the link. Scanned with
// the phone's normal camera, the link opens join/index.html on GitHub Pages, which offers "Open in
// the app" (streamboardgames://join?a=…&n=…, handled by the Lan plugin) or the APK download.

export const APP_SCHEME = 'streamboardgames';

// The site the app's files come from (the update URL ends in /app/), so forks get their own link.
export function siteBase(updateUrl) {
  const u = String(updateUrl ?? '').trim();
  if (!u) return 'https://danvibesttv.github.io/Twitch-Board-Games/';
  return u.replace(/app\/?$/, '').replace(/\/?$/, '/');
}

export function joinLink(address, name = '', base = siteBase()) {
  const q = new URLSearchParams({ a: address });
  if (name) q.set('n', String(name).slice(0, 20));
  return `${base}join/#${q}`;
}

// Address (+ host name) from anything a QR code or deep link may carry: the https join link, the
// app link, or a bare "192.168.1.23[:port]". Returns null for anything else.
export function parseJoinLink(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  let params = null;
  const hash = /\/join\/?#(.*)$/.exec(t);
  if (hash) params = new URLSearchParams(hash[1]);
  const app = new RegExp(`^${APP_SCHEME}://join/?\\?(.*)$`, 'i').exec(t);
  if (app) params = new URLSearchParams(app[1]);
  if (params) {
    const address = cleanAddress(params.get('a'));
    return address ? { address, name: (params.get('n') ?? '').slice(0, 20) || null } : null;
  }
  const address = cleanAddress(t);
  return address ? { address, name: null } : null;
}

// Only plain IPv4 (optionally :port), [IPv6]:port, or a test-tab address (bc:…) — never a URL.
function cleanAddress(a) {
  const s = String(a ?? '').trim();
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?$/.test(s)) return s;
  if (/^\[[0-9a-f:.%a-z]+\](:\d{1,5})?$/i.test(s)) return s;
  if (/^bc:[a-z0-9]{4,16}$/i.test(s)) return s;
  return null;
}
