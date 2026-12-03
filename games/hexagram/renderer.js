// Hexagram renderer: DOM over the transparent stage (crisp letters), like Glyph Hunt.
// Hive Mind: one big board + letter keyboard + top guessers. Team Duel: two boards side by side,
// the open row shows how many teammates voted (never the words — the other team watches too).
// Touch screens: the keyboard is tappable — build a word, Enter sends it like a chat message.
// The answers are never drawn before a word ends (wordEnd event).

import { letterStates, LEN, ROWS } from './logic.js';

const STYLE_ID = 'hexagram-style';
const WORD_END_MS = 4500;
const KEYS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const PALETTE = ['#22d3ee', '#ff4fb4', '#a3e635', '#ffcf5a', '#a970ff', '#ff8a3d', '#4ade80', '#f87171', '#60a5fa', '#e879f9'];
const COLORS = { g: '#3ddc84', y: '#f5c542', x: '#3a3552' };

const CSS = `
.hexa { position: absolute; inset: 3vh calc(min(30vw, 460px) + 4vw) 3vh 2.5vw; display: flex; gap: 2.4vw; align-items: center; justify-content: center;
  font-family: "Inter", "Segoe UI", system-ui, sans-serif; color: #eef2ff; pointer-events: none; --t: 64px; }
body.touch .hexa { inset: 1.5vh 1.5vw; gap: 1.6vw; }
.hexa * { box-sizing: border-box; }
.hexa-col { display: flex; flex-direction: column; align-items: center; gap: calc(var(--t) * .16); padding-right: calc(var(--t) * 2.6); /* room for names next to the rows */ }
.hexa-head { display: flex; align-items: baseline; gap: .6em; font-weight: 900; font-size: calc(var(--t) * .36); }
.hexa-head .team { color: var(--c); text-shadow: 0 0 1.4vh var(--c); }
.hexa-head .won { font-size: .75em; color: rgba(238,242,255,.7); }
.hexa-board { display: flex; flex-direction: column; gap: calc(var(--t) * .08); padding: calc(var(--t) * .22); border-radius: calc(var(--t) * .3);
  background: linear-gradient(160deg, rgba(14,12,30,.94), rgba(22,16,44,.94)); border: 1px solid color-mix(in srgb, var(--c, #a970ff) 45%, transparent);
  box-shadow: 0 1.5vh 4vh rgba(0,0,0,.55), 0 0 5vh color-mix(in srgb, var(--c, #a970ff) 22%, transparent); }
.hexa-row { display: flex; align-items: center; gap: calc(var(--t) * .06); position: relative; }
.hexa-row.open .hexa-tile { border-color: color-mix(in srgb, var(--c, #a970ff) 70%, transparent); }
.hexa-row.lost .hexa-tile { opacity: .35; }
.hexa-tile { width: var(--t); height: calc(var(--t) * .9); display: grid; place-items: center; font-weight: 900; font-size: calc(var(--t) * .5); text-transform: uppercase;
  clip-path: polygon(25% 2%, 75% 2%, 100% 50%, 75% 98%, 25% 98%, 0 50%); background: rgba(255,255,255,.07); color: #fff; position: relative; }
.hexa-tile.g { background: ${COLORS.g}; color: #062312; }
.hexa-tile.y { background: ${COLORS.y}; color: #2a1d00; }
.hexa-tile.x { background: ${COLORS.x}; color: rgba(255,255,255,.85); }
.hexa-tile.flip { animation: hexa-flip .5s ease-out both; }
.hexa-by { position: absolute; left: calc(100% + var(--t) * .18); white-space: nowrap; font-size: calc(var(--t) * .26); font-weight: 800; color: var(--c, #ccc); }
.hexa-by small { color: #ffcf5a; margin-left: .3em; }
.hexa-votes { position: absolute; left: calc(100% + var(--t) * .18); white-space: nowrap; font-size: calc(var(--t) * .26); color: rgba(238,242,255,.75); }
.hexa .hexa-keys { display: flex; flex-direction: column; align-items: center; gap: calc(var(--t) * .07); margin-top: calc(var(--t) * .1); }
.hexa .hexa-keys > div { display: flex; /* only the key rows and the entry row, not the tiles inside it */ gap: calc(var(--t) * .06); }
.hexa .hexa-key { min-width: calc(var(--t) * .44); height: calc(var(--t) * .52); padding: 0 calc(var(--t) * .08); border-radius: calc(var(--t) * .1); display: grid; place-items: center;
  font-weight: 800; font-size: calc(var(--t) * .26); text-transform: uppercase; background: rgba(255,255,255,.12); color: #fff; border: 0; font-family: inherit; }
.hexa .hexa-key.g { background: ${COLORS.g}; color: #062312; } .hexa-key.y { background: ${COLORS.y}; color: #2a1d00; } .hexa-key.x { background: rgba(255,255,255,.04); color: rgba(255,255,255,.3); }
.hexa .hexa-keys.tap { pointer-events: auto; } .hexa .hexa-keys.tap .hexa-key { cursor: pointer; min-width: calc(var(--t) * .62); height: calc(var(--t) * .7); font-size: calc(var(--t) * .32); }
.hexa .hexa-keys .wide { min-width: calc(var(--t) * 1.1) !important; }
.hexa-entry { display: flex; gap: calc(var(--t) * .06); }
.hexa .hexa-entry .hexa-tile { display: grid; place-items: center; width: calc(var(--t) * .8); height: calc(var(--t) * .72); font-size: calc(var(--t) * .4); background: rgba(34,211,238,.18); }
.hexa-side { display: flex; flex-direction: column; gap: 1.2vh; min-width: 0; max-width: 28vw; align-self: stretch; justify-content: center; }
.hexa-side h4 { margin: 0; font-size: max(10px, 1.4vh); letter-spacing: .12em; text-transform: uppercase; color: rgba(238,242,255,.55); }
.hexa-title { font-size: max(16px, 3.2vh); font-weight: 900; } .hexa-title b { color: #a970ff; }
.hexa-howto { font-size: max(11px, 1.7vh); color: rgba(238,242,255,.75); } .hexa-howto b { color: #ffcf5a; }
.hexa-legend { display: flex; flex-wrap: wrap; gap: .3em .8em; font-size: max(10px, 1.5vh); } .hexa-legend span { white-space: nowrap; } .hexa-legend i { display: inline-block; width: 1em; height: 1em; border-radius: 3px; vertical-align: -0.15em; margin-right: .3em; }
.hexa-score { display: flex; align-items: center; gap: .6em; padding: .5vh .7vw; border-radius: .8vh; background: rgba(20,16,36,.8); font-size: max(11px, 1.8vh); }
.hexa-score i { width: .75em; height: .75em; border-radius: 50%; background: var(--c); flex: none; }
.hexa-score .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .hexa-score .pt { font-weight: 900; }
.hexa-past { font-size: max(11px, 1.6vh); color: rgba(238,242,255,.7); } .hexa-past b { color: #fff; letter-spacing: .06em; }
/* Touch: board on the left at full height, keyboard + info on the right (no dead space) */
.hexa.touch { justify-content: center; gap: 2vw; }
.hexa-right { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--t) * .25); min-width: 0; }
.hexa.touch .hexa-side { max-width: none; align-self: center; align-items: center; text-align: center; gap: .8vh; }
.hexa.touch .hexa-legend { justify-content: center; }
.hexa .hexa-col.mini { padding-right: 0; }
/* touch: no names beside the rows (the side panel lists who typed what) → the board can be bigger */
.hexa.touch .hexa-col { padding-right: 0; }
.hexa.touch .hexa-by, .hexa.touch .hexa-votes { display: none; }
.hexa.touch .hexa-row.open::after { content: attr(data-votes); position: absolute; left: 50%; bottom: calc(100% - var(--t) * .1); transform: translateX(-50%); font-size: calc(var(--t) * .22); color: rgba(238,242,255,.7); white-space: nowrap; }
.hexa .hexa-col.mini .hexa-by, .hexa .hexa-col.mini .hexa-votes { display: none; }
.hexa .hexa-col.mini .hexa-head { font-size: max(12px, calc(var(--t) * .9)); }
.hexa-banner { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 6; padding: 2.4vh 3vw; border-radius: 2vh; text-align: center; white-space: nowrap;
  background: rgba(10,8,22,.94); border: 2px solid #a970ff; box-shadow: 0 0 5vh rgba(169,112,255,.5); animation: hexa-in .4s ease-out; }
.hexa-banner .t { font-size: max(14px, 2.2vh); color: rgba(238,242,255,.75); } .hexa-banner .w { font-size: max(24px, 5vh); font-weight: 900; letter-spacing: .14em; color: #3ddc84; }
.hexa-banner .s { font-size: max(12px, 1.9vh); margin-top: .6vh; }
@keyframes hexa-flip { 0% { transform: rotateX(90deg); filter: brightness(1.8); } 100% { transform: none; } }
@keyframes hexa-in { from { opacity: 0; transform: translate(-50%, -50%) scale(.9); } to { opacity: 1; transform: translate(-50%, -50%); } }
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

export function createRenderer(stage, { seats }) {
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.append(st);
  }
  const root = document.createElement('div');
  root.className = 'hexa';
  (stage.container ?? document.body).append(root);

  let view = null;         // game.state
  let shown = null;        // boards on screen: [{ rows, solved }] — the live ones, or the finished word during its banner
  let shownRound = 0;
  let banner = null;
  let flip = new Set();    // `${board}:${row}` rows that just appeared
  let entry = '';          // touch: the word being typed on the keyboard
  let lastAnswers = [];

  const teams = () => view?.rules?.mode === 'teams';
  const live = () => view.boards.map((b) => ({ rows: b.rows, solved: b.solved }));
  const colorOfKey = (key) => PALETTE[hash(key) % PALETTE.length];

  // Which layout: 'stream' (keyboards under the boards), 'touch' (my board + keyboard beside it),
  // 'table' (touch, Team Duel, nobody on this screen: both boards, no keyboard).
  const myTeam = () => (teams() ? stage.myTeam?.() ?? null : 0);
  const layout = () => (!stage.touchEnabled ? 'stream' : teams() && myTeam() == null ? 'table' : 'touch');

  function size() {
    const r = root.getBoundingClientRect();
    const boards = teams() ? 2 : 1;
    const head = teams() ? 0.7 : 0;
    let t;
    if (layout() === 'touch') {
      // the board takes the height; the keyboard gets its own size from the room beside it
      kb = Math.max(240, Math.min(520, r.width * 0.36));
      t = Math.min(r.height / (ROWS * 0.98 + 0.9 + head), (r.width - kb - 24) / (LEN * 1.06 + 0.6));
    } else if (layout() === 'table') {
      t = Math.min(r.height / (ROWS * 0.98 + 1.4 + head), r.width / (boards * (LEN * 1.06 + 2.8)));
    } else {
      // rows + keyboard under them must fit the height; boards + names the width
      t = Math.min(r.height / (ROWS * 0.98 + 2.6 + 1.2), (r.width * (teams() ? 0.98 : 0.62)) / (boards * (LEN * 1.06 + 2.6)));
    }
    root.style.setProperty('--t', `${Math.max(22, Math.min(110, Math.floor(t)))}px`);
    return parseFloat(root.style.getPropertyValue('--t'));
  }
  let kb = 0; // touch: keyboard width in px (its keys are sized from this, not from the tiles)
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => render()) : null;
  ro?.observe(root);

  function rowHtml(b, row, i, open) {
    const color = teams() ? seats[b]?.color : row?.by ? colorOfKey(row.by.key) : '#ccc';
    if (!row) {
      const votes = open && teams() ? (Object.keys(view.voters[b] ?? {}).length) : 0;
      return `<div class="hexa-row${open ? ' open' : ''}"${open && teams() ? ` data-votes="🗳 ${votes} vote${votes === 1 ? '' : 's'}"` : ''}>${'<div class="hexa-tile"></div>'.repeat(LEN)}${open && teams() ? `<span class="hexa-votes">🗳 ${votes} vote${votes === 1 ? '' : 's'}</span>` : ''}</div>`;
    }
    if (!row.word) return `<div class="hexa-row lost">${'<div class="hexa-tile">·</div>'.repeat(LEN)}<span class="hexa-votes">no votes</span></div>`;
    const anim = flip.has(`${b}:${i}`);
    const tiles = [...row.word].map((ch, k) => `<div class="hexa-tile ${row.marks[k]}${anim ? ' flip' : ''}" style="${anim ? `animation-delay:${k * 0.09}s` : ''}">${ch}</div>`).join('');
    const pts = !teams() && row.points ? `<small>+${row.points}</small>` : '';
    return `<div class="hexa-row">${tiles}<span class="hexa-by" style="--c:${esc(color)}">${esc(row.by?.name ?? '')}${pts}</span></div>`;
  }

  function keysHtml(rows) {
    const known = letterStates(rows.filter((r) => r.word));
    const tap = stage.touchEnabled && stage.sendText && view.phase !== 'over' && !banner;
    const key = (ch) => `<button class="hexa-key ${known[ch] ?? ''}" data-k="${ch}">${ch}</button>`;
    const rowsHtml = KEYS.map((line, i) => `<div>${i === 2 && tap ? '<button class="hexa-key wide" data-k="enter">Enter</button>' : ''}${[...line].map(key).join('')}${i === 2 && tap ? '<button class="hexa-key wide" data-k="back">⌫</button>' : ''}</div>`).join('');
    return `<div class="hexa-keys${tap ? ' tap' : ''}">${tap ? `<div class="hexa-entry">${Array.from({ length: LEN }, (_, k) => `<div class="hexa-tile">${entry[k] ?? ''}</div>`).join('')}</div>` : ''}${rowsHtml}</div>`;
  }

  function boardHtml(b, { keys = true, mini = 0 } = {}) {
    const bd = shown[b];
    const openRow = teams() ? (view.boards[b]?.solved == null && !banner ? view.row : -1) : (!banner ? bd.rows.length : -1);
    const rows = Array.from({ length: ROWS }, (_, i) => rowHtml(b, bd.rows[i], i, i === openRow && shownRound === view.round && view.phase !== 'over'));
    const head = teams() ? `<div class="hexa-head"><span class="team" style="--c:${esc(seats[b]?.color)}">Team ${esc(seats[b]?.name)}</span><span class="won">${view.seatPoints[b]} won</span></div>` : '';
    return `<div class="hexa-col${mini ? ' mini' : ''}"${mini ? ` style="--t:${mini}px"` : ''}>${head}<div class="hexa-board" style="--c:${esc(teams() ? seats[b]?.color : '#a970ff')}">${rows.join('')}</div>${keys ? keysHtml(bd.rows) : ''}</div>`;
  }

  function sideHtml() {
    const words = view.rules.words;
    const title = teams() ? `Word <b>${shownRound}</b> · best of ${words}` : `Word <b>${shownRound}</b> of ${words}`;
    const how = teams()
      ? (stage.touchEnabled ? 'Tap a word on the keyboard — it\'s your vote.' : 'Type a 6-letter word — <b>the most typed one</b> becomes your team\'s guess. <b>!join cyan</b> / <b>!join magenta</b>')
      : (stage.touchEnabled ? 'Tap a word on the keyboard and press Enter.' : 'Type a 6-letter word in chat — <b>no ! needed</b>. The first valid guess fills the next row.');
    const legend = `<div class="hexa-legend"><span><i style="background:${COLORS.g}"></i>right place</span><span><i style="background:${COLORS.y}"></i>elsewhere</span><span><i style="background:${COLORS.x}"></i>not in it</span></div>`;
    let scores = '';
    if (!teams()) {
      const top = Object.values(view.players).filter((p) => p.points > 0).sort((a, b) => b.points - a.points).slice(0, 5);
      if (top.length) scores = `<h4>Top guessers</h4>${top.map((p) => `<div class="hexa-score" style="--c:${esc(colorOfKey(p.key))}"><i></i><span class="nm">${esc(p.name)}</span><span class="pt">${p.points}</span></div>`).join('')}`;
    }
    const past = view.history.length ? `<h4>Earlier words</h4><div class="hexa-past">${view.history.map((h) => `<b>${h.answers.map((a) => a.toUpperCase()).join(' / ')}</b>`).join(' · ')}</div>` : '';
    return `<div class="hexa-side"><div class="hexa-title">${title}</div><div class="hexa-howto">${how}</div>${legend}${scores}${past}</div>`;
  }

  function render() {
    if (!view || !shown) return;
    const t = size();
    const mode = layout();
    root.classList.toggle('touch', mode !== 'stream');
    let body;
    if (mode === 'stream') {
      body = `${shown.map((_, b) => boardHtml(b)).join('')}${teams() ? '' : sideHtml()}`;
    } else if (mode === 'table') {
      body = shown.map((_, b) => boardHtml(b, { keys: false })).join('');
    } else {
      // my board big; keyboard, the other team's board (small) and the info beside it
      const mine = myTeam();
      const other = teams() ? 1 - mine : null;
      const k = Math.floor(Math.min(kb / 7.1, t * 1.15)); // key "tile size": a row of 10 keys ≈ 7 × k
      body = `${boardHtml(mine, { keys: false })}<div class="hexa-right" style="--t:${k}px">${keysHtml(shown[mine].rows)}${other != null ? boardHtml(other, { keys: false, mini: Math.max(12, Math.floor(t * 0.3)) }) : sideHtml()}</div>`;
    }
    root.innerHTML = `${body}
      ${banner ? `<div class="hexa-banner"><div class="t">${esc(banner.title)}</div><div class="w">${esc(banner.word)}</div>${banner.sub ? `<div class="s">${esc(banner.sub)}</div>` : ''}</div>` : ''}`;
    flip = new Set();
  }

  // touch keyboard
  root.addEventListener('click', (e) => {
    const k = e.target.closest?.('[data-k]')?.dataset.k;
    if (!k || !stage.touchEnabled || !stage.sendText) return;
    if (k === 'back') entry = entry.slice(0, -1);
    else if (k === 'enter') { if (entry.length === LEN) { stage.sendText(entry); entry = ''; } }
    else if (entry.length < LEN) entry += k;
    render();
  });

  return {
    async intro(game) {
      view = game.state;
      shown = live();
      shownRound = view.round;
      render();
      stage.sfx?.play?.('whoosh');
      await stage.wait(500);
    },

    async present(events, game) {
      view = game.state;
      for (const e of events) {
        if (e.type === 'row' && e.round === shownRound) {
          const boards = shown.map((b) => ({ ...b, rows: [...b.rows] }));
          boards[e.board].rows[e.index] = { word: e.word, marks: e.marks, by: e.by, points: e.points };
          shown = boards;
          flip.add(`${e.board}:${e.index}`);
          render();
          stage.sfx?.play?.(e.solved ? 'win' : e.word ? 'clack' : 'wrong');
          await stage.wait(e.word ? 650 : 250);
        } else if (e.type === 'vote') {
          render();
        } else if (e.type === 'wordEnd') {
          shown = e.boards;
          lastAnswers = e.answers;
          const r = e.result;
          const sub = teams()
            ? ((r.winners ?? []).length === 1 ? `Team ${seats[r.winners[0]]?.name} wins the word in ${r.rows} row${r.rows === 1 ? '' : 's'}!` : (r.winners ?? []).length ? 'Tie — both solved it in the same row' : 'Nobody cracked it')
            : (r.solvedBy ? `${r.solvedBy} solved it in ${r.rows} row${r.rows === 1 ? '' : 's'}!` : r.timeUp ? 'Time\'s up!' : 'Out of guesses!');
          banner = { title: lastAnswers.length > 1 ? 'The words were' : 'The word was', word: lastAnswers.map((a) => a.toUpperCase()).join(' · '), sub };
          render();
          stage.sfx?.play?.((r.solvedBy || (r.winners ?? []).length) ? 'correct' : 'wrong');
          await stage.wait(WORD_END_MS);
          banner = null;
          if (!e.last) { shown = live(); shownRound = view.round; entry = ''; stage.sfx?.play?.('whoosh'); }
        }
      }
      render();
    },

    showDecision(d, game) {
      view = game.state;
      if (!banner && shownRound !== view.round) { shown = live(); shownRound = view.round; }
      render();
    },

    dispose() { ro?.disconnect(); root.remove(); },
  };
}
