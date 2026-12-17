// Glyph Hunt renderer: crisp DOM letters over the (empty, transparent) 3D stage, like S.H.I.T.
// Left: the letter grid; found words get a neon capsule in the finder's colour. Right: the theme,
// one blank per hidden word (filled in as they're found), hints, and the scores.
//
// Hints (state.hints, seconds into a round): first letters on the blanks, then the start cell of
// one missing word glows. They're shown from this screen's own clock — display only, so every
// phone may be a second apart without anything going out of sync.
//
// Touch: swipe across the letters of a word (straight line, 8 directions); the letters go out
// through stage.sendText, exactly like a chat guess.

const STYLE_ID = 'glyph-style';
const ROUND_END_MS = 4200;
const PALETTE = ['#22d3ee', '#ff4fb4', '#a3e635', '#ffcf5a', '#a970ff', '#ff8a3d', '#4ade80', '#f87171', '#60a5fa', '#e879f9'];

const CSS = `
.glyph { position: absolute; inset: 3vh calc(min(30vw, 460px) + 4vw) 3vh 2.5vw; display: flex; gap: 2.2vw; align-items: stretch;
  font-family: "Inter", "Segoe UI", system-ui, sans-serif; color: #eef2ff; pointer-events: none; }
body.touch .glyph { inset: 1.5vh 1.5vw; gap: 1.6vw; }
.glyph * { box-sizing: border-box; }
.glyph-board { position: relative; flex: none; align-self: center; border-radius: 1.6vh; padding: 1.2vh;
  background: linear-gradient(160deg, rgba(14,12,30,.94), rgba(22,16,44,.94)); border: 1px solid rgba(169,112,255,.35);
  box-shadow: 0 0 0 1px rgba(34,211,238,.12) inset, 0 1.5vh 4vh rgba(0,0,0,.55), 0 0 5vh rgba(169,112,255,.18); touch-action: none; }
.glyph-board.new { animation: glyph-in .55s ease-out; }
.glyph-board.tap { pointer-events: auto; cursor: crosshair; }
.glyph-cells { position: relative; display: grid; }
.glyph-cell { margin: 0; display: grid; place-items: center; font-weight: 800; color: #e8e6ff; letter-spacing: 0; user-select: none;
  text-shadow: 0 0 .4em rgba(169,112,255,.35); position: relative; z-index: 2; }
/* not ".hint": the HUD styles that class (it added a top margin and shifted the row) */
.glyph-cell.glyph-hinted { animation: glyph-glow 1.4s ease-in-out infinite; color: #ffcf5a; }
.glyph-cell.sel { color: #0b0a14; }
.glyph-caps { position: absolute; inset: 0; z-index: 1; pointer-events: none; }
.glyph-cap { position: absolute; border-radius: 999px; transform-origin: 0 50%; background: color-mix(in srgb, var(--c) 30%, transparent);
  border: .25vh solid var(--c); box-shadow: 0 0 1.4vh var(--c); }
.glyph-cap.sweep { animation: glyph-sweep .55s ease-out; }
.glyph-cap.missed { background: transparent; border-style: dashed; box-shadow: none; opacity: .9; }
.glyph-cap.drag { background: color-mix(in srgb, var(--c) 70%, transparent); }
.glyph-pop { position: absolute; z-index: 5; transform: translate(-50%, -100%); padding: .5vh 1vw; border-radius: 1vh; background: var(--c); color: #0b0a14;
  font-weight: 900; font-size: max(12px, 2vh); white-space: nowrap; animation: glyph-pop 1.8s ease-out forwards; }
.glyph-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1.4vh; }
.glyph-head { display: flex; flex-direction: column; gap: .4vh; }
.glyph-round { font-size: max(11px, 1.6vh); font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: #22d3ee; }
.glyph-theme { font-size: max(18px, 3.6vh); font-weight: 900; line-height: 1.1; color: #fff; text-shadow: 0 0 2vh rgba(255,79,180,.45); }
.glyph-howto { font-size: max(11px, 1.6vh); color: rgba(238,242,255,.7); }
.glyph-howto b { color: #ffcf5a; }
.glyph-words { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .7vh .8vw; align-content: start; }
.glyph.narrow .glyph-words { grid-template-columns: minmax(0, 1fr); gap: .6vh; }
.glyph.narrow .glyph-word { padding: .5vh .6vw; font-size: max(10px, 1.6vh); }
.glyph.narrow .glyph-word .bl { letter-spacing: .02em; }
.glyph.narrow .glyph-theme { font-size: max(15px, 3vh); }
.glyph.narrow .glyph-score { font-size: max(10px, 1.6vh); padding: .3vh .6vw; }
body.touch .glyph-board { padding: 8px; }
body.touch .glyph-side { gap: 1vh; overflow: hidden; }
body.touch .glyph-howto { display: none; }
.glyph-word { display: flex; align-items: center; gap: .6em; min-width: 0; padding: .6vh .7vw; border-radius: .9vh; background: rgba(20,16,36,.85);
  border: 1px solid rgba(255,255,255,.07); font-size: max(11px, 1.75vh); }
.glyph-word .bl { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-weight: 800; letter-spacing: .18em; color: rgba(238,242,255,.55); white-space: nowrap; overflow: hidden; }
.glyph-word .bl b { color: #ffcf5a; }
.glyph-word .n { margin-left: auto; font-size: .8em; opacity: .5; font-variant-numeric: tabular-nums; }
.glyph-word.found { border-color: var(--c); background: color-mix(in srgb, var(--c) 16%, rgba(20,16,36,.9)); }
.glyph-word.found .w { font-weight: 900; text-transform: uppercase; letter-spacing: .04em; white-space: nowrap; }
.glyph-word.found .by { margin-left: auto; font-size: .8em; color: var(--c); font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.glyph-word.missed { opacity: .65; border-style: dashed; }
.glyph-word.fresh { animation: glyph-bump .7s ease-out; }
.glyph-scores { display: flex; flex-direction: column; gap: .5vh; margin-top: auto; }
.glyph-scores h4 { margin: 0 0 .3vh; font-size: max(10px, 1.4vh); letter-spacing: .12em; text-transform: uppercase; color: rgba(238,242,255,.55); }
.glyph-score { display: flex; align-items: center; gap: .6em; padding: .5vh .7vw; border-radius: .8vh; background: rgba(20,16,36,.8); font-size: max(11px, 1.7vh); }
.glyph-score i { width: .75em; height: .75em; border-radius: 50%; background: var(--c); flex: none; box-shadow: 0 0 .8vh var(--c); }
.glyph-score .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.glyph-score .pt { font-weight: 900; font-variant-numeric: tabular-nums; }
.glyph-score.bump .pt { animation: glyph-bump .8s ease-out; color: #ffcf5a; }
.glyph-score.team { font-size: max(13px, 2.2vh); padding: .8vh .9vw; border: 1px solid color-mix(in srgb, var(--c) 55%, transparent); background: color-mix(in srgb, var(--c) 12%, rgba(20,16,36,.85)); }
.glyph-score.team .nm { font-weight: 800; }
.glyph-banner { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 6; padding: 2.4vh 3vw; border-radius: 2vh; text-align: center;
  background: rgba(10,8,22,.92); border: 2px solid #a970ff; box-shadow: 0 0 5vh rgba(169,112,255,.5); animation: glyph-in .4s ease-out; }
.glyph-banner .t { font-size: max(18px, 3.6vh); font-weight: 900; color: #fff; }
.glyph-banner .s { font-size: max(12px, 1.9vh); color: rgba(238,242,255,.75); margin-top: .6vh; }
@keyframes glyph-in { from { opacity: 0; transform: scale(.92); } to { opacity: 1; transform: none; } }
.glyph-banner { animation-name: glyph-banner; }
@keyframes glyph-banner { from { opacity: 0; transform: translate(-50%, -50%) scale(.9); } to { opacity: 1; transform: translate(-50%, -50%); } }
@keyframes glyph-sweep { from { clip-path: inset(0 100% 0 0 round 999px); } to { clip-path: inset(0 0 0 0 round 999px); } }
@keyframes glyph-pop { 0% { opacity: 0; margin-top: 1vh; } 15% { opacity: 1; margin-top: 0; } 75% { opacity: 1; } 100% { opacity: 0; margin-top: -2vh; } }
@keyframes glyph-glow { 50% { text-shadow: 0 0 1.2vh #ffcf5a, 0 0 2.4vh #ffcf5a; } }
@keyframes glyph-bump { from { transform: scale(1.12); } to { transform: none; } }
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
  root.className = 'glyph';
  (stage.container ?? document.body).append(root);

  let view = null;            // game.state
  let shownRound = null;      // { grid, words, theme, round } — normally the live round; the old one during the round-end pause
  let banner = null;          // { title, sub }
  let roundStartedAt = Date.now();
  let roundId = null;
  let fresh = new Set();      // word indices that were just found (sweep animation)
  let bump = new Set();       // score keys that just went up
  let drag = null;            // touch: { from, to }
  let cell = 0;               // px per cell (set by layout)
  let lastGridKey = null;

  const colorOf = (found) => {
    if (!found) return '#888';
    if (found.seat != null) return seats[found.seat]?.color ?? PALETTE[found.seat % PALETTE.length];
    return PALETTE[hash(found.key) % PALETTE.length];
  };
  const seatName = (g) => {
    const o = seats[g]?.occupant;
    return o?.type === 'human' ? o.user.name : o?.type === 'bot' ? `${seats[g]?.name ?? `Seat ${g + 1}`} 🤖` : seats[g]?.name ?? `Seat ${g + 1}`;
  };
  const teamMode = () => view?.rules?.mode === 'teams';
  // Team battle: the colour is the team's, the name the finder's.
  const nameOf = (found) => (found?.seat != null && !teamMode() ? seatName(found.seat) : found?.name ?? '');
  const seated = () => view?.rules?.mode === 'seated';
  const live = () => ({ grid: view.grid, words: view.words, theme: view.theme, round: view.round });

  // Hint level from this screen's clock: 0 none, 1 first letters, 2 + a start cell.
  const hintLevel = () => {
    if (!view?.hints || shownRound?.round !== view.round || view.phase === 'over') return 0;
    const s = (Date.now() - roundStartedAt) / 1000;
    return s >= view.hints.start ? 2 : s >= view.hints.letters ? 1 : 0;
  };
  let lastHint = 0;
  const ticker = setInterval(() => { const h = hintLevel(); if (h !== lastHint) { lastHint = h; render(); } }, 1000);

  // ── layout: the board is a square as big as the space allows ──
  // Stream: the board takes up to 58 % of the width. Touch (phones, tablets): as big as the height
  // allows — big cells are easier to swipe — and the word list gets what's left (one column when narrow).
  let narrow = false;
  function measure() {
    const n = shownRound?.grid?.size ?? 12;
    const r = root.getBoundingClientRect();
    let side;
    if (stage.touchEnabled) {
      const listMin = r.width < 700 ? 165 : Math.min(420, Math.max(220, r.width * 0.26)); // phones: a slim word list
      side = Math.min(r.height, r.width - listMin);
      narrow = r.width - side < 400;
    } else {
      side = Math.min(r.height, r.width * 0.58);
      narrow = false;
    }
    cell = Math.floor((Math.max(120, side) - 24) / n);
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => render()) : null;
  ro?.observe(root);

  // Capsule over cells a → b (inclusive).
  function capsule(a, b, color, cls = '') {
    const n = shownRound.grid.size;
    const [r1, c1, r2, c2] = [Math.floor(a / n), a % n, Math.floor(b / n), b % n];
    const x1 = (c1 + 0.5) * cell; const y1 = (r1 + 0.5) * cell;
    const x2 = (c2 + 0.5) * cell; const y2 = (r2 + 0.5) * cell;
    const len = Math.hypot(x2 - x1, y2 - y1) + cell * 0.86;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const h = cell * 0.78;
    const left = x1 - Math.cos(ang) * cell * 0.43; const top = y1 - Math.sin(ang) * cell * 0.43;
    return `<div class="glyph-cap ${cls}" style="--c:${esc(color)};left:${left}px;top:${top - h / 2}px;width:${len}px;height:${h}px;transform:rotate(${ang}rad);transform-origin:0 50%"></div>`;
  }

  // Cells on the straight line from a towards b (snapped to the nearest of 8 directions).
  function lineCells(a, b) {
    const n = shownRound.grid.size;
    const dr0 = Math.floor(b / n) - Math.floor(a / n); const dc0 = (b % n) - (a % n);
    if (!dr0 && !dc0) return [a];
    const ang = Math.round(Math.atan2(dr0, dc0) / (Math.PI / 4)) * (Math.PI / 4);
    const dr = Math.round(Math.sin(ang)); const dc = Math.round(Math.cos(ang));
    const steps = Math.max(Math.abs(dr0), Math.abs(dc0));
    const out = [];
    for (let k = 0; k <= steps; k++) {
      const r = Math.floor(a / n) + dr * k; const c = (a % n) + dc * k;
      if (r < 0 || r >= n || c < 0 || c >= n) break;
      out.push(r * n + c);
    }
    return out;
  }

  function boardHtml() {
    const { grid, words } = shownRound;
    const n = grid.size;
    const hint = hintLevel();
    const missing = words.map((w, i) => [w, i]).filter(([w]) => !w.found);
    const glow = hint >= 2 && missing.length ? missing[0][0].cells[0] : -1;
    const sel = drag ? new Set(lineCells(drag.from, drag.to)) : null;
    const caps = words.map((w, i) => (w.found ? capsule(w.cells[0], w.cells.at(-1), colorOf(w.found), fresh.has(i) ? 'sweep' : '')
      : w.missed ? capsule(w.cells[0], w.cells.at(-1), '#ffcf5a', 'missed') : '')).join('')
      + (drag ? capsule(drag.from, lineCells(drag.from, drag.to).at(-1), '#22d3ee', 'drag') : '');
    const font = Math.max(10, Math.round(cell * 0.56));
    const cells = [...grid.cells].map((ch, i) => `<div class="glyph-cell${i === glow ? ' glyph-hinted' : ''}${sel?.has(i) ? ' sel' : ''}" data-i="${i}" style="width:${cell}px;height:${cell}px;font-size:${font}px">${ch}</div>`).join('');
    return `<div class="glyph-cells" style="grid-template-columns:repeat(${n}, ${cell}px)"><div class="glyph-caps">${caps}</div>${cells}</div>`;
  }

  function wordsHtml() {
    const hint = hintLevel();
    return shownRound.words.map((w, i) => {
      if (w.found) {
        return `<div class="glyph-word found${fresh.has(i) ? ' fresh' : ''}" style="--c:${esc(colorOf(w.found))}"><span class="w">${esc(w.text)}</span><span class="by">${esc(nameOf(w.found))}</span></div>`;
      }
      if (w.missed) return `<div class="glyph-word missed"><span class="w">${esc(w.text)}</span></div>`;
      const blanks = [...w.letters].map((ch, k) => (k === 0 && hint >= 1 ? `<b>${ch}</b>` : '_')).join(' ');
      return `<div class="glyph-word"><span class="bl">${blanks}</span><span class="n">${w.letters.length}</span></div>`;
    }).join('');
  }

  function scoresHtml() {
    if (teamMode()) {
      const order = seats.map((_, g) => g).sort((a, b) => (view.seatPoints[b] ?? 0) - (view.seatPoints[a] ?? 0));
      const mvp = Object.values(view.players).sort((a, b) => b.points - a.points).slice(0, 3);
      return `<h4>Teams</h4>${order.map((g) => `<div class="glyph-score team${bump.has(`t:${g}`) ? ' bump' : ''}" style="--c:${esc(seats[g]?.color ?? '#888')}"><i></i><span class="nm">Team ${esc(seats[g]?.name ?? '')}</span><span class="pt">${view.seatPoints[g] ?? 0}</span></div>`).join('')}
        ${mvp.length ? `<h4>Top hunters</h4>${mvp.map((p) => `<div class="glyph-score" style="--c:${esc(seats[p.seat]?.color ?? '#888')}"><i></i><span class="nm">${esc(p.name)}</span><span class="pt">${p.points}</span></div>`).join('')}` : ''}`;
    }
    if (seated()) {
      const order = seats.map((_, g) => g).sort((a, b) => (view.seatPoints[b] ?? 0) - (view.seatPoints[a] ?? 0));
      return `<h4>Scores</h4>${order.map((g) => `<div class="glyph-score${bump.has(`s:${g}`) ? ' bump' : ''}" style="--c:${esc(seats[g]?.color ?? '#888')}"><i></i><span class="nm">${esc(seatName(g))}</span><span class="pt">${view.seatPoints[g] ?? 0}</span></div>`).join('')}`;
    }
    const top = Object.values(view.players).sort((a, b) => b.points - a.points || b.words - a.words).slice(0, 5);
    if (!top.length) return '';
    return `<h4>Top hunters</h4>${top.map((p) => `<div class="glyph-score${bump.has(p.key) ? ' bump' : ''}" style="--c:${esc(PALETTE[hash(p.key) % PALETTE.length])}"><i></i><span class="nm">${esc(p.name)}</span><span class="pt">${p.points}</span></div>`).join('')}`;
  }

  function render() {
    if (!view || !shownRound) return;
    measure();
    const gridKey = `${shownRound.round}:${shownRound.grid.cells}`;
    const isNew = gridKey !== lastGridKey;
    lastGridKey = gridKey;
    const touch = !!stage.touchEnabled;
    const howto = view.phase === 'over' ? 'Game over!'
      : touch ? 'Swipe across the letters of a word you spot.'
        : seated() ? 'Seated players: type the words you find — <b>no ! needed</b>.'
          : teamMode() ? 'Type the words you find — <b>they score for your team</b>. Pick a side: <b>!join cyan</b> / <b>!join magenta</b>.'
          : 'Spot a word? <b>Type it in chat</b> — no ! needed. First finder scores.';
    root.classList.toggle('narrow', narrow);
    root.innerHTML = `
      <div class="glyph-board${isNew ? ' new' : ''}${touch && stage.sendText ? ' tap' : ''}">${boardHtml()}</div>
      <div class="glyph-side">
        <div class="glyph-head">
          <div class="glyph-round">Grid ${shownRound.round} of ${view.rules.rounds} · ${esc(view.rules.difficulty)}</div>
          <div class="glyph-theme">${esc(shownRound.theme?.name ?? '')}</div>
          <div class="glyph-howto">${howto}</div>
        </div>
        <div class="glyph-words">${wordsHtml()}</div>
        <div class="glyph-scores">${scoresHtml()}</div>
      </div>
      ${banner ? `<div class="glyph-banner"><div class="t">${esc(banner.title)}</div>${banner.sub ? `<div class="s">${esc(banner.sub)}</div>` : ''}</div>` : ''}`;
  }

  function popAt(cellIndex, text, color) {
    const board = root.querySelector('.glyph-cells');
    if (!board) return;
    const n = shownRound.grid.size;
    const el = document.createElement('div');
    el.className = 'glyph-pop';
    el.style.setProperty('--c', color);
    el.style.left = `${((cellIndex % n) + 0.5) * cell}px`;
    el.style.top = `${Math.floor(cellIndex / n) * cell}px`;
    el.textContent = text;
    board.append(el);
    setTimeout(() => el.remove(), 1900);
  }

  // ── touch: swipe a word ──
  // The cell under a finger, worked out from the position on the board: a touch between two cells or
  // just outside the grid still counts (clamped to the edge; `slack` px around the grid for a start).
  const cellAt = (x, y, slack = Infinity) => {
    const box = root.querySelector('.glyph-cells')?.getBoundingClientRect();
    if (!box || !shownRound) return null;
    const n = shownRound.grid.size;
    if (x < box.left - slack || x > box.right + slack || y < box.top - slack || y > box.bottom + slack) return null;
    // measured from the grid itself, so it stays right even if a row ever renders taller
    const c = Math.min(n - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * n)));
    const r = Math.min(n - 1, Math.max(0, Math.floor(((y - box.top) / box.height) * n)));
    return r * n + c;
  };
  // While dragging only the highlight changes — re-rendering the board would lose the finger.
  function showDrag() {
    const caps = root.querySelector('.glyph-caps');
    if (!caps) return;
    caps.querySelector('.glyph-cap.drag')?.remove();
    for (const el of root.querySelectorAll('.glyph-cell.sel')) el.classList.remove('sel');
    if (!drag) return;
    const cells = lineCells(drag.from, drag.to);
    caps.insertAdjacentHTML('beforeend', capsule(drag.from, cells.at(-1), '#22d3ee', 'drag'));
    for (const i of cells) root.querySelector(`.glyph-cell[data-i="${i}"]`)?.classList.add('sel');
  }
  root.addEventListener('pointerdown', (e) => {
    if (!stage.touchEnabled || !stage.sendText || view?.phase === 'over' || banner) return;
    const i = cellAt(e.clientX, e.clientY, cell * 0.6);
    if (i == null) return;
    e.preventDefault();
    drag = { from: i, to: i, id: e.pointerId };
    root.querySelector('.glyph-board')?.setPointerCapture?.(e.pointerId);
    showDrag();
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const i = cellAt(e.clientX, e.clientY);
    if (i != null && i !== drag.to) { drag.to = i; showDrag(); }
  });
  const finish = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const cells = lineCells(drag.from, drag.to);
    drag = null;
    showDrag();
    if (cells.length >= 3) stage.sendText?.(cells.map((i) => shownRound.grid.cells[i]).join(''));
  };
  root.addEventListener('pointerup', finish);
  root.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) { drag = null; showDrag(); } });

  return {
    async intro(game) {
      view = game.state;
      shownRound = live();
      roundStartedAt = Date.now();
      render();
      stage.sfx?.play?.('whoosh');
      await stage.wait(600);
    },

    async present(events, game) {
      for (const e of events) {
        if (e.type === 'found') {
          fresh = new Set([e.index]);
          bump = new Set([e.key, e.seat != null ? `t:${e.seat}` : '']);
          view = game.state;
          // Guesses can arrive faster than their animations: the game may already be on the next
          // grid. The board only changes grids at a roundEnd event, so update the grid on screen.
          if (shownRound.round === e.round) {
            const words = shownRound.words.map((w, i) => (i === e.index ? { ...w, found: { key: e.key, name: e.name, seat: e.seat, points: e.points } } : w));
            shownRound = { ...shownRound, words };
          }
          render();
              popAt(e.cells[0], `${e.seat != null && !teamMode() ? seatName(e.seat) : e.name} +${e.points}`, colorOf({ key: e.key, seat: e.seat }));
          stage.sfx?.play?.('correct');
          await stage.wait(350);
        }
        if (e.type === 'roundEnd') {
          // the finished grid with every word, then the next one
          shownRound = { round: e.round, theme: e.theme, grid: e.grid, words: e.words.map((w) => ({ ...w, missed: !w.found })) };
          fresh = new Set();
          const found = e.words.filter((w) => w.found).length;
          banner = { title: e.last ? 'Final grid done!' : `Grid ${e.round} done!`, sub: `${found} of ${e.words.length} words found${e.last ? '' : ' — next grid coming up'}` };
          view = game.state;
          render();
          stage.sfx?.play?.(e.last ? 'win' : 'wedge');
          await stage.wait(ROUND_END_MS);
          banner = null;
          if (!e.last) {
            shownRound = live();
            roundStartedAt = Date.now();
            lastHint = 0;
            stage.sfx?.play?.('whoosh');
          }
        }
      }
      view = game.state;
      // Every find updates the grid on screen itself; a newer grid waits for its roundEnd event.
      render();
      fresh = new Set();
      bump = new Set();
    },

    // Called after every guess too (before its animation has played), so it only switches to a new
    // grid when a new round's decision arrives — the found words come from the animations.
    showDecision(d, game) {
      view = game.state;
      if (d?.id && d.id !== roundId) {
        roundId = d.id;
        if (!banner && shownRound?.round !== view.round) shownRound = live();
        roundStartedAt = Date.now();
        lastHint = 0;
      }
      render();
    },

    dispose() {
      clearInterval(ticker);
      ro?.disconnect();
      root.remove();
    },
  };
}
