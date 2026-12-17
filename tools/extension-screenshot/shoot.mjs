// Renders extension/assets/screenshot-1024x768.png: three extension views (lobby, your move, chat
// vote) with sample data, above the name banner. Needs Google Chrome or Chromium on the PATH.
//   node tools/extension-screenshot/shoot.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildExtension } from '../build-extension.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const here = fileURLToPath(new URL('.', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ext-shot-'));
buildExtension(join(dir, 'ext'));
cpSync(join(here, 'harness.js'), join(dir, 'ext', 'harness.js'));
// The mobile view, with the harness instead of Twitch's helper.
const page = readFileSync(join(dir, 'ext', 'mobile.html'), 'utf8')
  .replace(/<script src="https:\/\/extension-files[^>]*><\/script>/, '<script src="harness.js"></script>')
  .replace(/<link[^>]*fonts\.g[^>]*>\n?/g, '');
writeFileSync(join(dir, 'ext', 'shot.html'), page);
cpSync(join(root, 'extension', 'assets', 'logo-100.png'), join(dir, 'logo.png'));

const soon = Date.now() + 25500; // a realistic timer
const seat = (n, id, name, label, type = 'human', extra = {}) => ({ n, id, name, type, label, host: false, active: true, status: null, ...extra });
const base = { prefix: '!', entrants: 0, botFillTo: null, lobbyEndsAt: null, seat: null, entered: false, me: null, vote: null, result: null, draw: false, sideVote: null, backing: null, turn: null };
const states = [
  { ...base, phase: 'lobby', game: { id: 'megacity', name: 'Megacity Tycoon', max: 6 }, mode: { id: 'classic', name: 'Classic' }, lobbyEndsAt: soon,
    seats: [seat(1, 'pink', 'Pink', 'PixelPanda (Pink)'), seat(2, 'cyan', 'Cyan', 'GrumpyGoose (Cyan)'), seat(3, 'lime', 'Lime', null, null), seat(4, 'violet', 'Violet', null, null), seat(5, 'orange', 'Orange', null, null), seat(6, 'yellow', 'Yellow', null, null)] },
  { ...base, phase: 'playing', game: { id: 'four', name: 'Four in a Row', max: 2 }, mode: { id: 'duel', name: 'Viewer Duel' }, seat: 2,
    seats: [seat(1, 'red', 'Red', 'PixelPanda (Red)'), seat(2, 'yellow', 'Yellow', 'NeonNova (Yellow)')],
    turn: { seat: 2, label: 'NeonNova (Yellow)', prompt: 'Drop a disc', endsAt: soon },
    me: { seat: 2, name: 'Yellow', private: null, prompt: 'Drop a disc', options: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ n, label: `Column ${n}`, disabled: n === 4 })) } },
  { ...base, phase: 'playing', game: { id: 'ludo', name: 'Ludo', max: 4 }, mode: null,
    seats: [seat(1, 'red', 'Red', 'DanVibes (Red)', 'human', { host: true }), seat(2, 'green', 'Green', 'Chat (Green)', 'crowd'), seat(3, 'yellow', 'Yellow', 'Bot', 'bot'), seat(4, 'blue', 'Blue', 'GrumpyGoose (Blue)')],
    turn: { seat: 2, label: 'Chat (Green)', prompt: 'You rolled a 6', endsAt: soon },
    vote: { prompt: 'You rolled a 6 — which piece?', mine: 2, options: [{ n: 1, label: 'Bring out a new piece', votes: 14, disabled: false }, { n: 2, label: 'Piece 1: 6 steps', votes: 9, disabled: false }, { n: 3, label: 'Piece 2: 6 steps', votes: 3, disabled: false }] } },
];
const frames = states.map((s) => `<iframe src="ext/shot.html?state=${encodeURIComponent(JSON.stringify(s))}"></iframe>`).join('');
writeFileSync(join(dir, 'index.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: 1024px; height: 768px; overflow: hidden; font-family: Inter, sans-serif; }
  body { background: radial-gradient(120% 90% at 50% 0%, #2c2840 0%, #17141f 70%); }
  .frames { position: absolute; top: 34px; left: 0; right: 0; display: flex; justify-content: center; gap: 28px; }
  iframe { width: 300px; height: 510px; border: 0; border-radius: 18px; box-shadow: 0 0 0 6px #0d0b13, 0 18px 40px rgba(0,0,0,.55); background: #15131c; }
  .banner { position: absolute; left: 0; right: 0; bottom: 0; height: 192px; background: #140f23; display: flex; align-items: center; gap: 24px; padding: 0 40px; }
  .banner img { width: 104px; height: 104px; border-radius: 22px; }
  .banner b { display: block; color: #fff; font-size: 46px; font-weight: 800; letter-spacing: -.01em; }
  .banner span { color: #c9b8ff; font-size: 22px; font-weight: 600; }
</style></head><body><div class="frames">${frames}</div>
<div class="banner"><img src="logo.png" alt=""><div><b>Stream Board Games</b><span>Join and play from the player — no typing in chat</span></div></div></body></html>`);

const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find((c) => { try { execFileSync('which', [c]); return true; } catch { return false; } });
if (!chrome) { console.error('Needs Google Chrome or Chromium.'); process.exit(1); }
const out = join(root, 'extension', 'assets', 'screenshot-1024x768.png');
execFileSync(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=3000',
  '--window-size=1024,768', `--screenshot=${out}`, `file://${join(dir, 'index.html')}`], { stdio: 'ignore' });
rmSync(dir, { recursive: true, force: true });
console.log(`→ ${out}`);
