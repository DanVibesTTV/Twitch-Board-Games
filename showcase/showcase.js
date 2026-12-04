// Rules Showcase: a static, clickable board for explaining a game's rules (tutorial videos,
// screenshots, later a Rules tab). No gameplay runs here; the board and rule text come from the
// game's own modules through an adapter in showcase/games/<id>.js.
//
// URL: showcase/?game=megacity&mode=classic&chapter=district&present=1

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const gameId = /^[a-z0-9-]+$/.test(params.get('game') ?? '') ? params.get('game') : 'megacity';

const SWATCHES = ['#22d3ee', '#ff4fb4', '#a3e635', '#ffcf5a', '#a970ff', '#ff8a3d', '#ffffff'];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

const showcaseGames = await fetch('./games/index.json').then((r) => r.json()).catch(() => []);
const adapter = await import(`./games/${gameId}.js`);
const manifest = await fetch(adapter.manifest).then((r) => r.json()).catch(() => ({ modes: [] }));
const modes = manifest.modes?.length ? manifest.modes : [{ id: 'default', name: 'Default', rules: {} }];

const state = {
  mode: modes.find((m) => m.id === params.get('mode')) ?? modes[0],
  pick: 'square',
  color: SWATCHES[0],
  spotlight: true,
  highlights: [],   // { key } | { group }, each with a colour
  detail: null,     // the highlight shown in the Details panel
  chapter: -1,
  hover: null,
  view: { zoom: 1, cx: 0.5, cy: 0.5 },
  target: { zoom: 1, cx: 0.5, cy: 0.5 },
};
let game;

// ── UI setup ──
document.title = `${adapter.name} · Rules Showcase`;
$('game-name').textContent = `${adapter.name} · Rules`;
if (showcaseGames.length > 1) {
  // more than one game has a showcase: the title becomes a game menu
  const sel = document.createElement('select');
  sel.id = 'game-pick';
  sel.innerHTML = showcaseGames.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
  sel.value = gameId;
  sel.onchange = () => { location.search = `?game=${encodeURIComponent(sel.value)}`; };
  $('game-name').replaceChildren(sel, ' · Rules');
}
$('mode').innerHTML = modes.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
$('mode').value = state.mode.id;
$('mode').title = state.mode.description ?? '';
$('mode').onchange = () => { state.mode = modes.find((m) => m.id === $('mode').value); $('mode').title = state.mode.description ?? ''; load(); };

$('pick').innerHTML = adapter.pickModes.map((p, n) => `<button data-p="${p.id}" title="${n + 1}">${esc(p.label)}</button>`).join('');
$('pick').onclick = (e) => { const b = e.target.closest('button'); if (b) setPick(b.dataset.p); };
function setPick(p) { state.pick = p; for (const b of $('pick').children) b.classList.toggle('on', b.dataset.p === p); }
setPick('square');

$('swatches').innerHTML = SWATCHES.map((c) => `<button data-c="${c}" style="background:${c}"></button>`).join('');
$('swatches').onclick = (e) => { const b = e.target.closest('button'); if (b) setColor(b.dataset.c); };
function setColor(c) { state.color = c; for (const b of $('swatches').children) b.classList.toggle('on', b.dataset.c === c); }
setColor(SWATCHES[0]);

$('btn-spot').onclick = () => { state.spotlight = !state.spotlight; $('btn-spot').classList.toggle('on', state.spotlight); };
$('btn-fit').onclick = () => fitTo(state.highlights);
$('btn-reset').onclick = () => fitTo([]);
$('btn-clear').onclick = () => clear();
$('btn-present').onclick = () => togglePresent();
$('cap-prev').onclick = () => step(-1);
$('cap-next').onclick = () => step(1);
$('cap-exit').onclick = () => togglePresent(false);

function load() {
  game = adapter.build(state.mode.rules ?? {});
  renderChapters();
  renderLegend();
  renderCards();
  const ch = game.rulebook.chapters.findIndex((c) => c.id === params.get('chapter'));
  if (state.chapter >= 0 || ch >= 0) selectChapter(state.chapter >= 0 ? state.chapter : ch, { fit: false });
  else renderInfo();
}

function renderChapters() {
  $('chapters').innerHTML = game.rulebook.chapters.map((c, n) =>
    `<li data-n="${n}" class="${n === state.chapter ? 'on' : ''}"><div class="ch-head">${esc(c.title)}</div><div class="ch-body">${c.text.map((t) => `<p>${md(t)}</p>`).join('')}</div></li>`).join('');
  $('chapters').onclick = (e) => {
    const li = e.target.closest('li');
    if (!li || (e.target.closest('.ch-body') && li.classList.contains('on'))) return;
    const n = Number(li.dataset.n);
    if (n === state.chapter) { selectChapter(-1); clear(); } else selectChapter(n);
  };
}

function renderLegend() {
  $('legend').innerHTML = game.legend.map((sec) => `<h4>${esc(sec.title)}</h4>` + sec.items.map((it) =>
    `<button data-g="${esc(it.group)}" style="color:${it.color}"><span class="sw" style="background:${it.color}"></span><span style="color:var(--text)">${esc(it.label)}</span></button>`).join('')).join('');
  $('legend').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) toggleHighlight({ group: b.dataset.g }, e.shiftKey || e.ctrlKey || e.metaKey);
  };
  syncLegend();
}
function syncLegend() {
  for (const b of $('legend').querySelectorAll('button')) b.classList.toggle('on', state.highlights.some((h) => h.group === b.dataset.g));
}

function renderCards() {
  $('cards').innerHTML = Object.entries(game.rulebook.cards ?? {}).map(([deck, list]) =>
    `<h4>${esc(deck)}</h4><ul>${[...new Set(list)].map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`).join('');
}

function renderInfo() {
  const h = state.detail;
  const ch = game.rulebook.chapters[state.chapter];
  const inf = h ? game.info(h) : null;
  if (inf) {
    const color = h.group ? game.groups.get(h.group)?.color : h.color;
    $('info').innerHTML = `<h3><span class="chip" style="background:${color}"></span>${esc(inf.title)}</h3><div class="sub">${esc(inf.subtitle ?? '')}</div>`
      + (inf.text ?? []).map((t) => `<p>${md(t)}</p>`).join('')
      + (inf.table ? `<table>${inf.table.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table>` : '');
  } else if (ch) {
    $('info').innerHTML = `<h3>${esc(ch.title)}</h3>${ch.text.map((t) => `<p>${md(t)}</p>`).join('')}`;
  } else {
    $('info').innerHTML = '<p class="muted">Click a square, a district name or a legend entry.</p>';
  }
  // presenter caption
  if (ch) {
    $('cap-step').textContent = `${state.chapter + 1} / ${game.rulebook.chapters.length}`;
    $('cap-title').textContent = ch.title;
    $('cap-text').innerHTML = ch.text.map((t) => `<p>${md(t)}</p>`).join('');
  }
  $('caption').hidden = !(document.body.classList.contains('present') && ch);
}

// ── highlights ──
const sameH = (a, b) => (a.key && a.key === b.key) || (a.group && a.group === b.group);
function colorFor(h) { return h.group ? game.groups.get(h.group)?.color ?? state.color : state.color; }

function toggleHighlight(h, add) {
  h = { ...h, color: colorFor(h) };
  const has = state.highlights.findIndex((x) => sameH(x, h));
  if (add) {
    if (has >= 0) state.highlights.splice(has, 1); else state.highlights.push(h);
  } else {
    state.highlights = has >= 0 && state.highlights.length === 1 ? [] : [h];
  }
  state.detail = state.highlights.some((x) => sameH(x, h)) ? h : state.highlights.at(-1) ?? null;
  syncLegend();
  renderInfo();
}
function clear() { state.highlights = []; state.detail = null; syncLegend(); renderInfo(); }

function selectChapter(n, { fit = true } = {}) {
  state.chapter = n;
  for (const li of $('chapters').children) li.classList.toggle('on', Number(li.dataset.n) === n);
  $('chapters').children[n]?.scrollIntoView({ block: 'nearest' });
  const ch = game.rulebook.chapters[n];
  if (ch) {
    state.highlights = game.focus(ch.focus).map((h) => ({ ...h, color: colorFor(h) }));
    state.detail = null;
    if (fit) fitTo(ch.focus?.all ? [] : state.highlights);
    const u = new URL(location.href); u.searchParams.set('chapter', ch.id); history.replaceState(null, '', u);
  }
  syncLegend();
  renderInfo();
}
function step(d) {
  const len = game.rulebook.chapters.length;
  selectChapter(state.chapter < 0 ? (d > 0 ? 0 : len - 1) : Math.min(len - 1, Math.max(0, state.chapter + d)));
}

function togglePresent(on = !document.body.classList.contains('present')) {
  document.body.classList.toggle('present', on);
  setTimeout(() => {
    resize();
    if (on && state.chapter < 0) step(1);
    else { const ch = game.rulebook.chapters[state.chapter]; fitTo(ch?.focus?.all || !state.highlights.length ? [] : state.highlights); }
  }, 0);
  renderInfo();
}

// Region keys a highlight covers.
function keysOf(h) { return h.group ? game.groups.get(h.group)?.keys ?? [] : [h.key]; }

// ── board drawing ──
const canvas = $('board');
const g = canvas.getContext('2d');
const layer = document.createElement('canvas');
const lg = layer.getContext('2d');
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  const r = canvas.getBoundingClientRect();
  W = Math.max(1, Math.round(r.width * DPR));
  H = Math.max(1, Math.round(r.height * DPR));
  canvas.width = layer.width = W;
  canvas.height = layer.height = H;
}
new ResizeObserver(resize).observe(canvas);

// Board square side in device pixels, and texture uv → screen.
const side = () => Math.min(W, H) * 0.96 * state.view.zoom;
const toScreen = ([u, v]) => [W / 2 + (u - state.view.cx) * side(), H / 2 + (v - state.view.cy) * side()];
const toUV = (x, y) => [state.view.cx + (x - W / 2) / side(), state.view.cy + (y - H / 2) / side()];

function path(ctx, poly) {
  ctx.beginPath();
  poly.forEach((p, n) => { const [x, y] = toScreen(p); if (n) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
}

function fitTo(hs) {
  const pts = hs.flatMap(keysOf).map((k) => game.regions.get(k)).filter(Boolean).flatMap((r) => r.poly);
  // In presenter view the caption covers the bottom: aim the focus higher up and leave room.
  const present = document.body.classList.contains('present');
  const lift = (zoom) => (present ? (0.13 * H) / (Math.min(W, H) * 0.96 * zoom) : 0);
  if (!pts.length) { const zoom = present ? 0.8 : 1; state.target = { zoom, cx: 0.5, cy: 0.5 + lift(zoom) }; return; }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const zoom = Math.max(1, Math.min(2, (present ? 0.5 : 0.62) / Math.max(x1 - x0, y1 - y0)));
  state.target = { zoom, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + lift(zoom) };
}

function frame(t) {
  const v = state.view, tg = state.target, k = 0.14;
  v.zoom += (tg.zoom - v.zoom) * k; v.cx += (tg.cx - v.cx) * k; v.cy += (tg.cy - v.cy) * k;

  g.clearRect(0, 0, W, H);
  const s = side();
  const [ox, oy] = toScreen([0, 0]);
  g.imageSmoothingQuality = 'high';
  g.drawImage(game.texture, ox, oy, s, s);

  const lit = state.highlights.map((h) => ({ h, regions: keysOf(h).map((key) => game.regions.get(key)).filter(Boolean) }));
  if (lit.length && state.spotlight) {
    lg.clearRect(0, 0, W, H);
    lg.globalCompositeOperation = 'source-over';
    lg.fillStyle = 'rgba(6, 4, 14, 0.66)';
    lg.fillRect(0, 0, W, H);
    lg.globalCompositeOperation = 'destination-out';
    lg.fillStyle = '#000';
    for (const { regions } of lit) for (const r of regions) { path(lg, r.poly); lg.fill(); }
    g.drawImage(layer, 0, 0);
  }

  const pulse = 0.5 + 0.5 * Math.sin(t / 380);
  g.lineJoin = 'round';
  for (const { h, regions } of lit) {
    for (const r of regions) {
      path(g, r.poly);
      g.save();
      g.shadowColor = h.color;
      g.shadowBlur = (10 + 14 * pulse) * DPR;
      g.strokeStyle = h.color;
      g.lineWidth = (r.hidden ? 1.5 : 3 + pulse) * DPR;
      g.globalAlpha = r.hidden ? 0.5 : 1;
      g.stroke();
      g.globalAlpha = 0.12 + 0.08 * pulse;
      g.fillStyle = h.color;
      if (!r.hidden) g.fill();
      g.restore();
    }
  }

  if (state.hover && !dragging) {
    for (const key of keysOf(state.hover)) {
      const r = game.regions.get(key);
      if (!r || r.hidden) continue;
      path(g, r.poly);
      g.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      g.lineWidth = 1.5 * DPR;
      g.stroke();
    }
  }
  requestAnimationFrame(frame);
}

// ── input ──
function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function hit(e) {
  const r = canvas.getBoundingClientRect();
  const p = toUV((e.clientX - r.left) * DPR, (e.clientY - r.top) * DPR);
  for (const reg of game.regions.values()) if (reg.clickable && inside(p, reg.poly)) return game.pick(reg.key, state.pick);
  return null;
}

let dragging = false, down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, cx: state.target.cx, cy: state.target.cy }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (down) {
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!dragging && Math.hypot(dx, dy) > 5) { dragging = true; canvas.classList.add('dragging'); }
    if (dragging) {
      const s = side() / DPR;
      state.target.cx = state.view.cx = down.cx - dx / s;
      state.target.cy = state.view.cy = down.cy - dy / s;
    }
    return;
  }
  state.hover = hit(e);
});
canvas.addEventListener('pointerup', (e) => {
  if (down && !dragging) {
    const h = hit(e);
    if (h) toggleHighlight(h, e.shiftKey || e.ctrlKey || e.metaKey);
    else if (!e.shiftKey) clear();
  }
  down = null; dragging = false; canvas.classList.remove('dragging');
});
canvas.addEventListener('pointerleave', () => { state.hover = null; });
canvas.addEventListener('dblclick', () => fitTo([]));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * DPR, my = (e.clientY - r.top) * DPR;
  const before = toUV(mx, my);
  const zoom = Math.max(0.6, Math.min(5, state.target.zoom * Math.exp(-e.deltaY * 0.0015)));
  state.view.zoom = state.target.zoom = zoom;
  const after = toUV(mx, my);
  state.target.cx = state.view.cx += before[0] - after[0];
  state.target.cy = state.view.cy += before[1] - after[1];
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.target.closest('select, input')) return;
  const k = e.key;
  if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ') { e.preventDefault(); step(1); }
  else if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); step(-1); }
  else if (k === 'Escape') { if (document.body.classList.contains('present')) togglePresent(false); else clear(); }
  else if (k === 'p' || k === 'P') togglePresent();
  else if (k === 'c' || k === 'C') document.body.classList.toggle('clean'); // presenter: hide the caption
  else if (k === 'f' || k === 'F') fitTo(state.highlights);
  else if (k === '0') fitTo([]);
  else if (k === 'h' || k === 'H') $('btn-spot').click();
  else if (/^[1-9]$/.test(k) && adapter.pickModes[Number(k) - 1]) setPick(adapter.pickModes[Number(k) - 1].id);
});

load();
resize();
if (params.get('present') === '1') togglePresent(true);
requestAnimationFrame(frame);
