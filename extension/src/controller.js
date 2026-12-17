// Stream Board Games — Twitch extension front end (video component, panel and mobile view).
//
// The game runs in the streamer's overlay. This page is only a controller: it connects to the
// session server with Twitch's extension token, receives a snapshot of what this viewer may see
// (the table, their own cards and buttons, crowd votes) and sends the same commands chat uses
// (!join, !leave, !1 … !9).
//
// Flow: Twitch.ext.onAuthorized → wss /ws/ext {t:'auth', jwt, helixToken} → auth-ok →
// {t:'hello', client:'controller', protocol} → welcome, then ctrl {state, you} on every change.

const SERVER = window.__BOARDGAMES_SERVER__ ?? 'wss://games.danvibes.net/ws/ext'; // override: local preview only
const PROTOCOL = 1;
const VIEW = document.body.dataset.view; // component | panel | mobile | config

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const twitch = window.Twitch?.ext;

let auth = null;          // last onAuthorized payload
let ws = null;
let you = null;           // { id, name, watcher } from the overlay
let state = null;         // controller snapshot
let conn = 'connecting';  // connecting | live | no-session | host-gone | error | offline
let connText = '';
let retry = 0;
let retryTimer = null;
let visible = true;
let latencyMs = 0;        // stream delay: hold back public news (the winner) so the extension doesn't spoil it
let overSeenAt = 0;
let lastSent = '';
let sentAt = 0;
let pending = null;       // the button just tapped, until the next snapshot
let lastTurnKey = '';
let wantJoin = false;     // tapped Join before sharing their identity: join once Twitch hands over the user id
let blocked = false;      // the streamer blocked this viewer: say so, and only check back every few minutes

// ───────────────────────── connection ─────────────────────────

function connect() {
  clearTimeout(retryTimer);
  if (!auth || ws) return;
  conn = 'connecting';
  render();
  const sock = new WebSocket(SERVER);
  ws = sock;
  sock.onopen = () => sock.send(JSON.stringify({ t: 'auth', jwt: auth.token, helixToken: auth.helixToken }));
  sock.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    onMessage(m);
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    ws = null;
    if (ev.code === 4404) { conn = 'no-session'; scheduleRetry(20000); }
    else if (ev.code === 4003 || blocked) { conn = 'error'; connText = blocked ? 'The streamer blocked you from playing on this channel.' : (ev.reason || 'The streamer removed you.'); scheduleRetry(300000); }
    else if (ev.code === 4001) { conn = 'error'; connText = connText || 'Couldn\'t log in to the game server.'; scheduleRetry(15000); }
    else if (ev.code === 4004) { conn = 'error'; connText = 'This stream is full right now.'; scheduleRetry(30000); }
    else { if (conn === 'live' || conn === 'connecting') conn = 'connecting'; scheduleRetry(); }
    render();
  };
  sock.onerror = () => { /* onclose follows */ };
}

function scheduleRetry(ms) {
  clearTimeout(retryTimer);
  if (!shouldConnect()) return;
  const wait = ms ?? Math.min(15000, 1000 * 2 ** retry++);
  retryTimer = setTimeout(connect, wait);
}

function disconnect() {
  clearTimeout(retryTimer);
  if (ws) { const s = ws; ws = null; s.close(1000, 'hidden'); }
}

// Collapsed component or a hidden panel: stay connected only while seated (a player keeps their seat).
function shouldConnect() {
  return !!auth && (visible || !!state?.seat || !!state?.me);
}

function onMessage(m) {
  switch (m.t) {
    case 'auth-ok':
      retry = 0;
      blocked = false;
      connText = '';
      ws?.send(JSON.stringify({ t: 'hello', client: 'controller', protocol: PROTOCOL }));
      conn = m.live === false ? 'host-gone' : 'connecting';
      break;
    case 'auth-fail':
      connText = m.reason ?? '';
      break;
    case 'welcome':
      conn = 'live';
      break;
    case 'ctrl':
      conn = 'live';
      if (m.state?.phase === 'over' && state?.phase !== 'over') overSeenAt = Date.now();
      state = m.state;
      you = m.you ?? you;
      pending = null;
      break;
    case 'host-gone':
      conn = 'host-gone';
      break;
    case 'host-back':
      ws?.send(JSON.stringify({ t: 'hello', client: 'controller', protocol: PROTOCOL }));
      break;
    case 'refuse':
      conn = 'error';
      connText = m.reason ?? 'The game refused the connection.';
      if (m.blocked) blocked = true;
      break;
    default:
      return;
  }
  render();
}

function send(cmd, key) {
  if (!ws || ws.readyState !== 1) return;
  const prefix = state?.prefix ?? '!';
  const text = prefix + cmd.replace(/^!/, '');
  ws.send(JSON.stringify({ t: 'cmd', text }));
  lastSent = text;
  sentAt = Date.now();
  pending = key ?? cmd;
  render();
}

// ───────────────────────── identity ─────────────────────────

const linked = () => !!twitch?.viewer?.isLinked;
const loggedIn = () => !!auth && !String(twitch?.viewer?.opaqueId ?? 'A').startsWith('A');

function join() {
  if (!loggedIn()) return;
  if (!linked()) {
    // Twitch shows its own dialog; onAuthorized fires again with the user id once they agree.
    wantJoin = true;
    twitch.actions.requestIdShare();
    return;
  }
  send('!join', 'join');
}

// ───────────────────────── rendering ─────────────────────────

const PHASE = { menu: 'between games', lobby: 'lobby', playing: 'playing', over: 'game over' };

function render() {
  if (VIEW === 'config') return renderConfig();
  const s = state;
  $('title').innerHTML = s?.game && s.phase !== 'menu' && !s.unavailable
    ? `${esc(s.game.name)}${s.mode ? ` <span class="mode">· ${esc(s.mode.name)}</span>` : ''}`
    : 'Stream Board Games';
  $('phase').textContent = conn === 'live' && s ? PHASE[s.phase] ?? s.phase : conn === 'connecting' ? 'connecting…' : 'offline';
  $('dot').className = `dot${conn === 'live' ? ' ok' : conn === 'error' || conn === 'no-session' ? ' bad' : ''}`;

  const blocker = blockerHtml();
  $('blocker').hidden = !blocker;
  $('blocker').innerHTML = blocker;
  for (const id of ['status', 'action', 'table']) $(id).hidden = !!blocker;
  if (!blocker) {
    renderStatus(s);
    renderAction(s);
    renderTable(s);
    const turnKey = s.me?.options ? `${s.turn?.seat}:${s.turn?.endsAt}` : '';
    if (turnKey && turnKey !== lastTurnKey) $('my-moves')?.scrollIntoView({ block: 'nearest' });
    lastTurnKey = turnKey;
  }
  $('sent').textContent = lastSent && Date.now() - sentAt < 8000 ? `Sent ${lastSent}` : '';
  tick();
}

function blockerHtml() {
  const logo = '<img src="img/logo-100.png" alt="">';
  if (!auth) return `<div class="empty-state">${logo}<b>Loading…</b></div>`;
  if (conn === 'no-session') return `<div class="empty-state">${logo}<b>No board game running</b><span class="muted small">Stream Board Games isn't open on this channel right now. This updates by itself when the streamer starts it.</span></div>`;
  if (conn === 'error' && blocked) return `<div class="empty-state">${logo}<b>Blocked</b><span class="muted small">${esc(connText)}</span></div>`;
  if (conn === 'error') return `<div class="empty-state">${logo}<b>Can't connect</b><span class="muted small">${esc(connText || 'The game server is not reachable. Trying again…')}</span></div>`;
  if (conn === 'host-gone') return `<div class="empty-state">${logo}<b>Waiting for the stream…</b><span class="muted small">The streamer's game overlay is reconnecting.</span></div>`;
  if (!state) return `<div class="empty-state">${logo}<b>Connecting…</b></div>`;
  if (state.unavailable) return `<div class="empty-state">${logo}<b>This one is played in chat</b><span class="muted small">The current game isn't available in the extension. Your buttons come back with the next game.</span></div>`;
  return '';
}

function renderStatus(s) {
  const line = $('line');
  const sub = $('sub');
  const bar = $('bar');
  let text = '';
  let small = '';
  let ends = null;
  let total = null;
  let mine = false;
  if (s.phase === 'menu') {
    text = 'Next game soon';
    small = 'The streamer is picking a game.';
  } else if (s.phase === 'lobby') {
    text = s.draw ? 'Lobby — seats are drawn' : 'Lobby open';
    small = `${s.seats.filter((x) => x.type && x.type !== 'reserved').length}/${s.game?.max ?? s.seats.length} seats taken`;
    ends = s.lobbyEndsAt;
  } else if (s.phase === 'playing') {
    if (s.me?.options) { text = 'Your turn'; mine = true; small = s.me.prompt ?? ''; }
    else if (s.vote) { text = 'Chat\'s turn — vote!'; small = s.vote.prompt ?? ''; }
    else if (s.turn) { text = `${s.turn.label}'s turn`; small = s.turn.prompt && !s.game?.hidden ? s.turn.prompt : ''; }
    else text = 'Playing';
    ends = s.turn?.endsAt ?? null;
  } else if (s.phase === 'over') {
    text = 'Game over';
  }
  line.textContent = text;
  line.classList.toggle('mine', mine);
  sub.textContent = small;
  sub.hidden = !small;
  bar.hidden = !ends;
  bar.dataset.ends = ends ?? '';
  if (ends && bar.dataset.from !== String(ends)) { bar.dataset.from = String(ends); bar.dataset.total = String(Math.max(1, ends - Date.now())); }
}

function seatTaken(seat) { return seat.type && seat.type !== 'reserved'; }

function renderAction(s) {
  const el = $('action');
  let html = '';
  if (s.phase === 'lobby') html = lobbyHtml(s);
  else if (s.phase === 'playing') html = playingHtml(s);
  else if (s.phase === 'over') html = overHtml(s);
  else html = `<div class="card"><span class="muted">When the streamer opens a lobby, tap <b>Join</b> here to play — no typing in chat needed.</span></div>`;
  el.innerHTML = html;
}

function lobbyHtml(s) {
  if (s.seat) {
    const seat = s.seats[s.seat - 1];
    return `<div class="card"><h2>You're in <small>seat ${s.seat} · ${esc(seat?.name ?? '')}</small></h2>
      <span class="muted small">The game starts when the streamer is ready. Keep this open — your moves show up here.</span>
      <button class="big secondary" data-cmd="!leave" data-key="leave">Leave</button></div>`;
  }
  if (s.entered) {
    return `<div class="card"><h2>You entered the draw</h2>
      <span class="muted small">Seats are drawn when the game starts.</span>
      <button class="big secondary" data-cmd="!leave" data-key="leave">Leave the draw</button></div>`;
  }
  const full = !s.draw && s.seats.length > 0 && s.seats.every((x) => seatTaken(x) && x.type !== 'bot');
  if (!loggedIn()) return `<div class="card"><span class="muted center">Log in to Twitch to play. You can watch along here.</span></div>`;
  const label = s.draw ? 'Enter the draw' : 'Join the game';
  const why = linked() ? '' : '<div class="why">Twitch asks to share your username, so the game and chat know it\'s you.</div>';
  return `<div class="card">
    <button class="big" data-join="1" ${full || pending === 'join' ? 'disabled' : ''}>${full ? 'Game is full' : pending === 'join' ? 'Joining…' : label}</button>
    ${why}</div>`;
}

function cardHtml(c, small = false) {
  return `<span class="pcard${c.red ? ' red' : ''}${small ? ' small' : ''}">${esc(c.text)}</span>`;
}

function privateHtml(p, myTurn = false) {
  if (!p) return '';
  const board = p.board
    ? `<div class="board"><span class="muted small">Board</span><div class="cards">${
      [...p.board.map((c) => cardHtml(c, true)), ...Array(Math.max(0, 5 - p.board.length)).fill('<span class="pcard small empty"></span>')].join('')}</div></div>`
    : '';
  // On your turn the status line already says the facts, and the buttons need the room.
  const facts = !myTurn && p.facts?.length ? `<div class="facts">${p.facts.map(([k, v]) => `<div><span class="muted">${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : '';
  return `<div class="card"><h2>Only you see this</h2>
    <div class="hand-title">${esc(p.title)}</div>
    <div class="cards">${p.cards?.length ? p.cards.map((c) => cardHtml(c)).join('') : '<span class="muted">no cards right now</span>'}</div>
    ${board}${facts}</div>`;
}

function movesHtml(options, { votes = false, mine = null } = {}) {
  return `<div class="moves">${options.map((o) => {
    const key = `${o.n}`;
    const cls = votes && mine === o.n ? 'picked' : pending === key ? 'sent' : '';
    return `<button data-cmd="!${o.n}" data-key="${key}" class="${cls}" ${o.disabled ? 'disabled' : ''}>
      <span class="n">${o.n}</span><span>${esc(o.label)}</span>${votes ? `<span class="votes">${o.votes}</span>` : ''}</button>`;
  }).join('')}</div>`;
}

// Side vote (runs while play goes on) and backing a player: for viewers who aren't seated.
function sideHtml(s) {
  const out = [];
  if (s.sideVote) {
    const v = s.sideVote;
    out.push(`<div class="card"><h2>🗳️ ${esc(v.prompt)} <small>tap to vote</small></h2><div class="moves">${v.options.map((o) => {
      const key = `vote${o.n}`;
      const cls = v.mine === o.n ? 'picked' : pending === key ? 'sent' : '';
      return `<button data-cmd="!vote ${o.n}" data-key="${key}" class="${cls}" ${loggedIn() ? '' : 'disabled'}><span class="n">${o.n}</span><span>${esc(o.label)}</span><span class="votes">${o.votes}</span></button>`;
    }).join('')}</div></div>`);
  }
  if (s.backing) {
    const b = s.backing;
    const seatOf = (n) => s.seats.find((x) => x.n === n);
    const note = b.mine ? (b.canSwitch ? 'You may switch once.' : 'Your pick is final.') : 'Pick a player — you can switch once.';
    out.push(`<div class="card"><h2>📣 Cheer on a player <small>${note}</small></h2><div class="moves">${b.seats.map((x) => {
      const seat = seatOf(x.n);
      if (!seat) return '';
      const key = `back${x.n}`;
      const cls = b.mine === x.n ? 'picked' : pending === key ? 'sent' : '';
      const off = !loggedIn() || b.mine === x.n || (b.mine && !b.canSwitch);
      return `<button data-cmd="!back ${esc(seat.id)}" data-key="${key}" class="${cls}" ${off ? 'disabled' : ''}><span class="n">${x.n}</span><span>${esc(seat.label ?? seat.name)}</span><span class="votes">${x.count}</span></button>`;
    }).join('')}</div></div>`);
  }
  return out.join('');
}

function playingHtml(s) {
  const out = [];
  if (s.me) {
    out.push(privateHtml(s.me.private, !!s.me.options));
    if (s.me.options) out.push(`<div class="card" id="my-moves"><h2>Your move <small>same as !1 … in chat</small></h2>${movesHtml(s.me.options)}</div>`);
    else if (!s.me.private) out.push(`<div class="card"><span class="muted">You play <b>${esc(s.me.name)}</b>. Your buttons appear here on your turn.</span></div>`);
  } else if (s.vote) {
    if (!loggedIn()) out.push(`<div class="card"><span class="muted">Log in to Twitch to vote.</span></div>`);
    else if (you?.watcher) out.push(`<div class="card"><h2>Chat's move</h2>${movesHtml(s.vote.options, { votes: true, mine: s.vote.mine })}<button class="big secondary" data-share="1">Share your username to vote</button></div>`);
    else out.push(`<div class="card"><h2>Chat's move <small>tap to vote</small></h2>${movesHtml(s.vote.options, { votes: true, mine: s.vote.mine })}</div>`);
  } else {
    if (!s.sideVote && !s.backing) out.push(`<div class="card"><span class="muted">You're watching this game. Join the next lobby to play.</span></div>`);
  }
  out.push(sideHtml(s));
  return out.join('');
}

function overHtml(s) {
  // Wait out the stream delay so the extension doesn't announce the winner before the video shows it.
  if (Date.now() - overSeenAt < latencyMs) {
    setTimeout(render, latencyMs - (Date.now() - overSeenAt) + 50);
    return `<div class="card"><span class="muted">Final moves on stream…</span></div>`;
  }
  const r = s.result;
  if (!r) return `<div class="card"><b>Game over</b></div>`;
  const youWon = !r.draw && r.ranking[0]?.n === s.seat;
  return `<div class="card result">
    <div class="winner${youWon ? ' you-won' : ''}">${r.draw ? '🤝 Draw!' : youWon ? '🏆 You win!' : `🏆 ${esc(r.ranking[0]?.label ?? '')} wins`}</div>
    ${r.ranking.length > 1 ? `<ol>${r.ranking.map((x) => `<li${x.n === s.seat ? ' class="you-won"' : ''}>${esc(x.label)}</li>`).join('')}</ol>` : ''}
    <span class="muted small">The streamer starts the next game.</span></div>`;
}

function renderTable(s) {
  const show = s.phase !== 'menu' && s.seats.length > 0;
  $('table').hidden = !show;
  if (!show) return;
  const turnSeat = s.turn?.seat;
  $('seat-head').innerHTML = `Table <small>${s.seats.filter(seatTaken).length}/${s.game?.max ?? s.seats.length}</small>`;
  $('seats').innerHTML = s.seats.map((seat) => {
    const who = seat.label && seat.type !== 'reserved'
      ? esc(seat.label.replace(new RegExp(`\\s*\\(${seat.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)$`), ''))
      : seat.type === 'reserved' ? '<small>reserved for the streamer</small>' : '<small>open</small>';
    const cls = [seat.n === turnSeat ? 'turn' : '', seat.n === s.seat ? 'me' : '', seat.active ? '' : 'inactive'].filter(Boolean).join(' ');
    const status = seat.status ? `<span class="status">${esc(seat.status)}</span>` : '';
    return `<li class="${cls}"><span class="num">${seat.n}</span><span class="who"><small>${esc(seat.name)}</small> ${who}</span>${status}${seat.n === s.seat ? '<span class="tag">you</span>' : ''}</li>`;
  }).join('');
}

function tick() {
  const bar = $('bar');
  if (bar && !bar.hidden) {
    const ends = Number(bar.dataset.ends);
    const total = Number(bar.dataset.total) || 1;
    const left = Math.max(0, ends - Date.now());
    bar.firstElementChild.style.transform = `scaleX(${Math.min(1, left / total)})`;
    const secs = Math.ceil(left / 1000);
    $('secs').textContent = ends ? `${secs}s` : '';
  } else if ($('secs')) $('secs').textContent = '';
}
setInterval(tick, 250);

// ───────────────────────── config page ─────────────────────────

function renderConfig() {
  const el = $('config-state');
  if (!el) return;
  const map = {
    live: ['ok', 'Connected', 'Stream Board Games is running on your channel. Viewers can join from the extension.'],
    'host-gone': ['', 'Session open, overlay offline', 'Open the game overlay in OBS so viewers can play.'],
    'no-session': ['bad', 'Not running', 'Turn on <b>Phone players</b> in the Stream Board Games companion app (control panel), and open the overlay in OBS.'],
    connecting: ['', 'Checking…', ''],
    error: ['bad', 'Can\'t reach the game server', esc(connText)],
  };
  const [cls, title, text] = map[conn] ?? map.connecting;
  el.innerHTML = `<div class="row"><span class="dot ${cls}"></span><b>${title}</b></div><p class="muted">${text}</p>`;
}

// ───────────────────────── input ─────────────────────────

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.join) return join();
  if (b.dataset.share) { twitch?.actions.requestIdShare(); return; }
  if (b.dataset.cmd) send(b.dataset.cmd, b.dataset.key);
});

// ───────────────────────── Twitch hooks ─────────────────────────

if (twitch) {
  twitch.onAuthorized((a) => {
    const before = auth;
    auth = a;
    // A new identity (the viewer just shared it) needs a fresh login; token refreshes don't.
    const identityChanged = !before || before.userId !== a.userId || before.channelId !== a.channelId;
    if (identityChanged && ws) { const s = ws; ws = null; s.close(1000, 'new identity'); }
    if (shouldConnect()) connect();
    if (wantJoin && a.userId) {
      wantJoin = false;
      const waitLive = setInterval(() => { if (conn === 'live' && state) { clearInterval(waitLive); if (state.phase === 'lobby' && !state.seat) send('!join', 'join'); } }, 200);
      setTimeout(() => clearInterval(waitLive), 10000);
    }
    render();
  });
  twitch.onContext?.((ctx, changed) => {
    if (changed.includes('hlsLatencyBroadcaster') && typeof ctx.hlsLatencyBroadcaster === 'number') {
      latencyMs = Math.min(15000, Math.max(0, ctx.hlsLatencyBroadcaster * 1000));
    }
  });
  twitch.onVisibilityChanged?.((isVisible) => {
    visible = isVisible;
    if (visible) { if (!ws) connect(); }
    else if (!shouldConnect()) setTimeout(() => { if (!visible && !shouldConnect()) disconnect(); }, 5000);
  });
} else {
  connText = 'Open this page inside Twitch.';
  conn = 'error';
}

render();
