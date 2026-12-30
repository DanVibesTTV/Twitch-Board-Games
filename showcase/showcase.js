// Rules Showcase: a static, clickable board for explaining a game's rules (tutorial videos,
// screenshots, later a Rules tab). No gameplay runs here; the board and rule text come from the
// game's own modules through an adapter in showcase/games/<id>.js.
//
// URL: showcase/?game=megacity&mode=classic&chapter=district&present=1

import { BoardView, esc, md, loadAdapter } from './board-view.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const gameId = /^[a-z0-9-]+$/.test(params.get('game') ?? '') ? params.get('game') : 'megacity';

const SWATCHES = ['#22d3ee', '#ff4fb4', '#a3e635', '#ffcf5a', '#a970ff', '#ff8a3d', '#ffffff'];

const showcaseGames = await fetch('./games/index.json').then((r) => r.json()).catch(() => []);
const adapter = await loadAdapter(gameId);
const manifest = await fetch(adapter.manifest).then((r) => r.json()).catch(() => ({ modes: [] }));
const modes = manifest.modes?.length ? manifest.modes : [{ id: 'default', name: 'Default', rules: {} }];

const state = {
  mode: modes.find((m) => m.id === params.get('mode')) ?? modes[0],
  pick: 'square',
  color: SWATCHES[0],
  highlights: [],   // { key } | { group }, each with a colour
  detail: null,     // the highlight shown in the Details panel
  chapter: -1,
};
let game;
let board = null;

// ── UI setup ──
document.title = `${adapter.name} · Rules Showcase`;
$('game-name').textContent = `${adapter.name} · Rules`;
if (adapter.credits) { $('credits').hidden = false; $('credits').firstElementChild.href = adapter.credits; }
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

$('btn-spot').onclick = () => { board.spotlight = !board.spotlight; $('btn-spot').classList.toggle('on', board.spotlight); };
$('btn-fit').onclick = () => fitTo(state.highlights);
$('btn-reset').onclick = () => fitTo([]);
$('btn-clear').onclick = () => clear();
$('btn-present').onclick = () => togglePresent();
$('cap-prev').onclick = () => step(-1);
$('cap-next').onclick = () => step(1);
$('cap-exit').onclick = () => togglePresent(false);

function load() {
  game = adapter.build(state.mode.rules ?? {});
  board?.setGame(game);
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
  if (board) board.highlights = state.highlights;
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
    state.highlights = game.focus(ch.focus).map((h) => ({ ...h, color: h.color ?? colorFor(h) }));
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
    board.resize();
    if (on && state.chapter < 0) step(1);
    else { const ch = game.rulebook.chapters[state.chapter]; fitTo(ch?.focus?.all || !state.highlights.length ? [] : state.highlights); }
  }, 0);
  renderInfo();
}

// ── board ──
game = adapter.build(state.mode.rules ?? {});
board = new BoardView($('board'), game, {
  // presenter view: keep the board clear of the caption
  insets: () => (document.body.classList.contains('present') && !document.body.classList.contains('clean') && !$('caption').hidden
    ? { top: 0, bottom: $('caption').offsetHeight + 40 } : { top: 0, bottom: 0 }),
});
board.onHover = (e) => board.hit(e, state.pick);
board.onPick = (e) => {
  const h = board.hit(e, state.pick);
  if (h) toggleHighlight(h, e.shiftKey || e.ctrlKey || e.metaKey);
  else if (!e.shiftKey) clear();
};
function fitTo(hs) {
  if (!board) return;
  board.highlights = state.highlights;
  board.fitTo(hs, { fill: document.body.classList.contains('present') ? 0.55 : 0.62, maxZoom: adapter.view?.maxZoom ?? 2 });
}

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
if (params.get('present') === '1') togglePresent(true);
