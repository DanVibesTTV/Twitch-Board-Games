// S.H.I.T. (Streamers Having Intrusive Thoughts): rules, the card bank, simultaneous decisions in
// the Session, chat votes (table decisions), and that nobody ever sees another player's hand or
// who played which answer before the winner is picked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Emitter } from '../core/emitter.js';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { createRng } from '../core/rng.js';
import { DevBridge } from '../bridges/dev.js';
import { LocalBridge } from '../bridges/local.js';
import { LanHost, LanClient } from '../net/lan.js';
import * as logic from '../games/shit/logic.js';
import { alerts } from '../games/shit/alerts.js';
import { CardBank, normalize, familyCards, DEFAULT_PACKS, BLOCKED_PACKS, API } from '../games/shit/cards.js';

const { createGame, fillText, fillParts } = logic;
const manifest = JSON.parse(readFileSync(new URL('../games/shit/manifest.json', import.meta.url)));
const module = { ...logic, alerts };
const registry = () => createRegistry([manifest], async () => module);
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fast = {
  setTimeout: (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 5)); t.unref?.(); return t; },
  clearTimeout: (t) => clearTimeout(t),
};

// Plays a game with bots only (answers through decisionFor / apply({ seat })).
function botGame(seed, judge, n = 4) {
  const rng = createRng(seed);
  const g = createGame({ seats: Array.from({ length: n }, (_, i) => `s${i}`), rng, rules: { judge } });
  for (let guard = 0; guard < 5000; guard++) {
    const d = g.decision();
    if (!d) return g;
    if (d.parallel) {
      if (!d.waiting.length) throw new Error('parallel decision with nobody waiting');
      const s = d.waiting[0];
      g.apply(g.botChoice(s), { seat: s });
    } else g.apply(g.botChoice(d.seat));
  }
  throw new Error('game did not finish');
}

test('filling in the blanks', () => {
  assert.equal(fillText('I drink to forget _.', ['My ex.']), 'I drink to forget My ex.');
  assert.equal(fillText('_ + _ = trouble', ['Cats', 'Lasers!']), 'Cats + Lasers = trouble');
  assert.equal(fillText('What is my secret power?', ['Naps.']), 'What is my secret power? Naps.');
  assert.deepEqual(fillParts('A _ day', []), [{ text: 'A ' }, { blank: true }, { text: ' day' }]);
});

test('bots finish 150 seeded games in both modes; someone reaches 5 or the rounds run out', () => {
  for (const judge of ['player', 'chat']) {
    for (let seed = 1; seed <= 150; seed++) {
      const g = botGame(seed, judge, 3 + (seed % 4));
      const top = Math.max(...g.state.scores);
      assert.ok(top >= 5 || g.state.round >= 12, `${judge} seed ${seed}`);
      assert.equal(g.ranking().length, g.state.scores.length);
      assert.equal(g.state.scores[g.ranking()[0]], top);
    }
  }
});

test('Classic: the judge rotates and never answers; hands stay at 10 cards', () => {
  const rng = createRng(7);
  const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng });
  const judges = [];
  for (let r = 0; r < 6; r++) {
    const d = g.decision();
    assert.ok(d.parallel);
    judges.push(g.state.judge);
    assert.ok(!d.seats.includes(g.state.judge));
    for (const s of d.seats) assert.equal(g.state.hands[s].length, 10);
    for (const s of d.seats) while (g.decision().parallel && g.decision().waiting.includes(s)) g.apply(g.botChoice(s), { seat: s });
    while (g.decision() && !g.decision().parallel) g.apply(g.botChoice(g.decision().seat));
  }
  for (let k = 1; k < judges.length; k++) assert.equal(judges[k], (judges[k - 1] + 1) % 4);
});

test('Classic: look at a card, Back, look again, Commit; change your mind; reveal when all are in', () => {
  const g = createGame({ seats: ['a', 'b', 'c'], rng: createRng(3) });
  // force a pick-1 prompt for a predictable flow
  g.state.prompt = { text: 'My worst habit: _.', pick: 1 };
  const [x, y] = g.decision().seats;
  let d = g.decisionFor(x);
  assert.equal(d.step, 'hand');
  assert.equal(d.options.filter((o) => !o.hidden).length, 10);
  g.apply(4, { seat: x });                       // look at card 5
  d = g.decisionFor(x);
  assert.equal(d.step, 'inspect');
  assert.match(d.prompt, /^My worst habit: /);
  assert.equal(d.options[0].alias, 'back');
  g.apply(0, { seat: x });                       // back
  assert.equal(g.decisionFor(x).step, 'hand');
  g.apply(2, { seat: x });                       // look at card 3
  const r1 = g.apply(1, { seat: x });            // commit
  assert.deepEqual(r1.events, [{ type: 'ready', seat: x, ready: true }]);
  assert.deepEqual(g.state.sel[x], [g.state.hands[x][2]]);
  assert.deepEqual(g.decision().waiting, [y]);
  g.apply(7, { seat: x }); g.apply(1, { seat: x }); // change to card 8
  assert.deepEqual(g.state.sel[x], [g.state.hands[x][7]]);
  // the other player commits directly with !pick 1 → the answers are revealed
  const idx = g.command('pick', '1', y);
  assert.ok(g.decisionFor(y).options[idx].hidden);
  const r2 = g.apply(idx, { seat: y });
  const reveal = r2.events.find((e) => e.type === 'reveal');
  assert.equal(reveal.answers.length, 2);
  assert.equal(g.state.phase, 'judge');
  for (const a of reveal.answers) assert.ok(!('seats' in a) && !('seat' in a), 'the reveal is anonymous');
  // played cards leave the hand
  assert.equal(g.state.hands[x].length, 9);
});

test('Classic judge: look, back, choose; the winner scores and a new round starts', () => {
  const g = createGame({ seats: ['a', 'b', 'c'], rng: createRng(11) });
  for (const s of g.decision().seats) while (g.decision().parallel && g.decision().waiting.includes(s)) g.apply(g.botChoice(s), { seat: s });
  let d = g.decision();
  assert.equal(d.kind, 'judge');
  assert.equal(d.seat, g.state.judge);
  let r = g.apply(1, {});
  assert.deepEqual(r.events, [{ type: 'look', index: 1 }]);
  d = g.decision();
  assert.equal(d.step, 'inspect');
  g.apply(0, {});
  assert.equal(g.decision().step, 'list');
  g.apply(0, {});
  const winners = g.state.answers[0].seats;
  r = g.apply(1, {});
  const w = r.events.find((e) => e.type === 'winner');
  assert.deepEqual(w.seats, winners);
  for (const s of winners) assert.equal(g.state.scores[s], 1);
  assert.ok(r.events.some((e) => e.type === 'round' && e.round === 2));
  assert.equal(g.state.phase, 'answer');
});

test('Viewers Choice: shared row, direct picks, chat vote; players can\'t vote for their own answer', () => {
  const g = createGame({ seats: ['a', 'b', 'c'], rng: createRng(5), rules: { judge: 'chat' } });
  g.state.prompt = { text: '_ and _: a love story.', pick: 2 };
  assert.equal(g.state.row.length, 10);
  const d = g.decisionFor(0);
  assert.equal(d.step, 'hand');
  assert.equal(d.options.length, 10);
  g.apply(3, { seat: 0 });
  assert.equal(g.decisionFor(0).options[3].disabled, true, 'a picked card can\'t be picked twice');
  g.apply(5, { seat: 0 });
  assert.deepEqual(g.state.sel[0], [g.state.row[3], g.state.row[5]]);
  // the same two cards from another player merge into one answer
  g.apply(3, { seat: 1 }); g.apply(5, { seat: 1 });
  const r = g.apply(0, { seat: 2 }) && g.apply(1, { seat: 2 });
  assert.ok(r.events.some((e) => e.type === 'reveal'));
  const v = g.decision();
  assert.equal(v.seat, null);
  assert.equal(v.crowd, true);
  assert.equal(v.options.length, 2);
  const merged = g.state.answers.findIndex((a) => a.seats.length === 2);
  assert.equal(g.canVote(0, merged), false);
  assert.equal(g.canVote(2, merged), true);
  g.apply(merged);
  assert.equal(g.state.scores[0], 1);
  assert.equal(g.state.scores[1], 1);
  assert.equal(g.state.row.length, 10, 'the row refills');
});

test('time up: random cards for everyone who hasn\'t committed', () => {
  const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(9) });
  const [x] = g.decision().seats;
  g.apply(g.botChoice(x), { seat: x });
  const r = g.timeUp();
  assert.ok(r.events.some((e) => e.type === 'timeUp'));
  assert.ok(r.events.some((e) => e.type === 'reveal'));
  for (const s of g.state.answerers) assert.equal(g.state.sel[s].length, g.state.prompt.pick);
});

test('views: nobody sees another hand or answer; owners stay secret until the winner is picked', () => {
  for (const judge of ['player', 'chat']) {
    const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(21), rules: { judge } });
    for (let step = 0; step < 400 && g.decision(); step++) {
      for (let s = 0; s < 4; s++) {
        const v = g.viewFor(s);
        // own hand only: no card of another seat's hand is in this view
        if (judge === 'player') {
          const others = new Set(g.state.hands.flatMap((h, o) => (o === s ? [] : h)).map((c) => familyCards().white[c]));
          for (const t of v.me.hand) assert.ok(!others.has(t) || g.state.hands[s].some((c) => familyCards().white[c] === t));
        }
        assert.ok(!('sel' in v) && !('hands' in v) && !('whiteDeck' in v));
        if (v.answers) for (const a of v.answers) assert.deepEqual(Object.keys(a), ['cards']);
      }
      const pub = g.viewFor(null);
      assert.equal(pub.me, null);
      if (judge === 'player') assert.equal(pub.row, null);
      const d = g.decision();
      if (d.parallel) { const s = d.waiting[0]; g.apply(g.botChoice(s), { seat: s }); } else g.apply(g.botChoice(d.seat));
    }
  }
});

test('events never carry a hand or a committed answer before the reveal', () => {
  const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(4) });
  const W = familyCards().white;
  for (let step = 0; step < 300 && g.decision(); step++) {
    const d = g.decision();
    const r = d.parallel ? (() => { const s = d.waiting[0]; return g.apply(g.botChoice(s), { seat: s }); })() : g.apply(g.botChoice(d.seat));
    for (const e of r.events) {
      if (e.type === 'reveal' || e.type === 'winner' || e.type === 'round' || e.type === 'over' || e.type === 'look') continue;
      const text = JSON.stringify(e);
      assert.ok(!W.some((w) => w.length > 12 && text.includes(w)), `${e.type} leaks a card`);
    }
  }
});

test('card bank: family pack by default, API in adult mode (cached), family fallback when offline', async () => {
  const fam = familyCards();
  assert.ok(fam.black.length >= 60 && fam.white.length >= 300);
  assert.ok(fam.black.every((c) => c.pick === 1 || c.pick === 2));
  // the family-friendly set really is: no swearing, alcohol/drugs, nudity or politics
  for (const t of [...fam.white, ...fam.black.map((c) => c.text)]) assert.doesNotMatch(t, /fuck|bitch|drunk|drugs|beer|boob|naked|sexy|racism|democrat|republican/i);
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const urls = [];
  const api = { black: [...Array(20)].map((_, i) => ({ text: `Prompt ${i} _.`, pick: 1 })).concat([{ text: 'Three _ _ _', pick: 3 }]), white: [...Array(80)].map((_, i) => ({ text: `Answer ${i}.` })) };
  const fetch = async (url) => { urls.push(url); return { ok: true, json: async () => api }; };
  const bank = new CardBank({ fetch, storage });
  assert.equal((await bank.cards('sfw')).source, 'builtin');
  assert.equal(urls.length, 0, 'family-friendly needs no request');
  const adult = await bank.cards('adult');
  assert.equal(adult.source, 'api');
  assert.equal(adult.black.length, 20, 'pick-3 cards are dropped');
  assert.ok(urls[0].startsWith(`${API}/cards?`));
  assert.ok(decodeURIComponent(urls[0]).includes(DEFAULT_PACKS.join(',')), 'packs comma-separated without spaces');
  await bank.cards('adult');
  assert.equal(urls.length, 1, 'cached');
  const offline = new CardBank({ fetch: async () => { throw new Error('offline'); }, storage: { getItem: () => null, setItem: () => {} } });
  const fb = await offline.cards('adult');
  assert.equal(fb.source, 'builtin');
  assert.equal(fb.offline, true);
  assert.deepEqual(bank.setPacks([...BLOCKED_PACKS, 'Geek Pack']), ['Geek Pack'], 'blocked packs never get in');
  assert.equal(normalize({ black: [{ text: 'a _ b _', pick: 1 }], white: [] }).black.length, 0, 'blank count must match pick');
});

// ── Session ──

// Short timers run at once; long ones (≥ 1 s) keep their real length, so they never fire in a test.
const slowLong = {
  setTimeout: (fn, ms) => { const t = setTimeout(fn, ms >= 1000 ? ms : Math.min(ms, 5)); t.unref?.(); return t; },
  clearTimeout: (t) => clearTimeout(t),
};

function chatSession({ mode = 'viewers', bridge = new DevBridge(), config = {}, scheduler = fast } = {}) {
  bridge.capabilities = { ...bridge.capabilities, predictions: false };
  const s = new Session({ bridge, registry: registry(), scheduler,
    config: { afterGame: 'menu', predictions: false, botDelayMs: 1, autoSingleMoveMs: 1, overSeconds: 0.01, ...config } });
  return { s, bridge, say: (who, text) => bridge.inject(`${who}: ${text}`), mode };
}

test('Session: Classic falls back to Viewers Choice without private screens', async () => {
  const { s, bridge } = chatSession();
  const said = [];
  s.on('toast', (t) => said.push(t));
  bridge.inject('!bg play shit');
  await tick();
  assert.equal(s.mode.id, 'viewers', 'default mode needs privateView → first mode that works');
  bridge.inject('!bg play shit classic');
  await tick();
  assert.equal(s.mode.id, 'viewers');
  assert.ok(said.some((t) => /Classic needs a private screen/.test(t)));
  assert.equal(s.privateHands, false, 'Viewers Choice: chat players can join');
  s.toMenu();
});

test('Session: Viewers Choice over chat — simultaneous answers, bots, chat vote, the game ends', async () => {
  const { s, say, bridge } = chatSession({ config: { turnSeconds: 0.05, voteSeconds: 0.05 } });
  const decisions = [];
  let over = null;
  s.on('gameOver', (o) => { over = o; });
  const aliceSeat = () => s.activeSeatIdx.findIndex((i) => s.seats[i].occupant?.user?.id === 'alice');
  // alice answers by chat whenever a round asks her to (timers are only a few ms here)
  s.on('decision', (p) => {
    if (!p) return;
    decisions.push(p);
    if (p.parallel && p.parallel.seats.some((x) => x.g === aliceSeat() && !x.done)) {
      say('alice', '!3');
      if (s.game.state.prompt.pick === 2) say('alice', '!4');
      say('carol', '!1'); // not seated: ignored
    }
  });
  const ready = [];
  s.on('gameEvents', (events) => { for (const e of events) if (e.type === 'ready' && e.ready) ready.push(e.seat); });
  bridge.inject('!bg play shit viewers');
  await tick();
  say('alice', '!join');
  say('bob', '!join');
  bridge.inject('!bg start');
  for (let i = 0; i < 3000 && !over; i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(over, 'the game finished');
  const first = decisions.find((p) => p.parallel);
  assert.equal(first.seat, null, 'the stream shows the public decision');
  assert.equal(first.parallel.seats.length, 3, 'alice, bob + 1 bot');
  assert.ok(ready.includes(aliceSeat()), 'alice answered from chat');
  assert.ok(!s.seats.some((x) => x.occupant?.user?.id === 'carol'));
  assert.ok(decisions.some((p) => p.decision.crowd && p.seat?.id === 'chat'), 'chat votes on the answers');
});

test('Session: votes — seated players can vote, but not for their own answer', async () => {
  const { s, say, bridge } = chatSession({ config: { turnSeconds: 30, voteSeconds: 30 }, scheduler: slowLong });
  bridge.inject('!bg play shit viewers');
  await tick();
  say('alice', '!join');
  say('bob', '!join');
  say('cat', '!join');
  bridge.inject('!bg start');
  await tick(20);
  const seatOf = (id) => s.activeSeatIdx.findIndex((i) => s.seats[i].occupant?.user?.id === id);
  const pick = s.game.state.prompt.pick;
  // three different answers
  say('alice', '!1'); if (pick === 2) say('alice', '!2');
  say('bob', '!3'); if (pick === 2) say('bob', '!4');
  say('cat', '!5'); if (pick === 2) say('cat', '!6');
  for (let i = 0; i < 200 && !(s.decision?.crowd); i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(s.decision?.crowd, 'vote started');
  let tally = null;
  s.on('votes', (t) => { tally = t; });
  const own = s.game.state.answers.findIndex((a) => a.seats.includes(seatOf('alice')));
  say('alice', `!${own + 1}`);
  await tick();
  assert.equal(tally, null, 'own answer: vote ignored');
  const other = (own + 1) % 3;
  say('alice', `!${other + 1}`);
  say('viewer1', `!${other + 1}`);
  await tick();
  assert.equal(tally[other], 2);
  s.toMenu();
});

test('Session: Classic on phones over WiFi — each phone gets only its own steps and cards', async () => {
  const received = [];
  const host = new Emitter();
  const clients = new Map();
  let nextId = 0;
  Object.assign(host, {
    host: async () => ({ port: 47823, addresses: ['10.0.0.2'] }),
    stopHost: async () => {},
    sendTo: async (peerId, data) => { const c = clients.get(peerId); if (c) { received.push({ peerId, m: JSON.parse(data) }); setImmediate(() => c.emit('message', { data })); } },
  });
  const client = () => {
    const c = new Emitter();
    const peerId = `p${++nextId}`;
    Object.assign(c, {
      connect: async () => { clients.set(peerId, c); setImmediate(() => host.emit('peer', { peerId })); },
      send: async (data) => setImmediate(() => host.emit('peerMessage', { peerId, data })),
      disconnect: async () => { clients.delete(peerId); setImmediate(() => host.emit('peerLeft', { peerId })); },
    });
    return c;
  };
  const hostBridge = new LocalBridge({ playerName: 'Dan', playerId: 'phone-dan' });
  const hostShown = [];
  const view = { mount: async () => {}, present: async () => {}, decision: (d) => hostShown.push(d) };
  const s = new Session({ bridge: hostBridge, registry: registry(), view, scheduler: fast,
    config: { afterGame: 'menu', afkLimit: Infinity, predictions: false, botDelayMs: 1, autoSingleMoveMs: 1, overSeconds: 0.01, turnSeconds: 0.03, voteSeconds: 0.03 } });
  const lan = new LanHost({ session: s, transport: host, hostName: 'Dan', appVersion: '1' });
  const guests = ['Alex', 'Bea'].map((name) => {
    const b = new LocalBridge({ playerName: name, playerId: `phone-${name.toLowerCase()}` });
    const g = new Session({ bridge: b, registry: registry(), follower: true });
    return { name, bridge: b, session: g, client: new LanClient({ session: g, transport: client(), user: b.user, appVersion: '1' }) };
  });
  await lan.start();
  for (const g of guests) await g.client.join('10.0.0.2');
  await tick();
  let over = false;
  s.on('gameOver', () => { over = true; });
  // the guests' followers must also see their own steps
  const guestSaw = new Map(guests.map((g) => [g.name, []]));
  for (const g of guests) g.session.on('decision', (p) => p && guestSaw.get(g.name).push(p));
  // Dan joins the moment the lobby opens. Opening it is async (the game module loads first) and the
  // fast test scheduler closes it again almost at once, so a fixed wait raced on busy CI runners:
  // !join arrived before or after the lobby and Dan never got a seat.
  let joined = false;
  s.on('phase', (ph) => {
    if (ph !== 'lobby' || joined) return;
    joined = true;
    hostBridge.send('!bg bots 3');
    hostBridge.send('!join');
    hostBridge.send('!bg start');
  });
  hostBridge.send('!bg play shit classic');
  for (let i = 0; i < 500 && !joined; i++) await tick();
  assert.equal(s.mode.id, 'classic');
  // Alex taps through: look at card 1, commit
  let tapped = false;
  for (let i = 0; i < 4000 && !over; i++) {
    await new Promise((r) => setTimeout(r, 2));
    const alex = guests[0];
    const last = guestSaw.get('Alex').at(-1);
    if (!tapped && last?.decision?.parallel && last.decision.seat != null && last.decision.step === 'hand') {
      tapped = true;
      alex.client.send('!1');
      await tick(10);
      alex.client.send('!2');
    }
  }
  assert.ok(over, 'the game finished');
  assert.ok(tapped, 'Alex got his own hand step');
  // Leak check: every decision a phone received is its own (or public), and its cards are its own hand.
  const seatOfPeer = new Map();
  for (const { peerId, m } of received) {
    if (m.t === 'hstart') {
      const sp = m.spec;
      const user = peerId === 'p1' ? 'phone-alex' : 'phone-bea';
      seatOfPeer.set(peerId, sp.activeSeatIdx.findIndex((x) => sp.seats[x]?.occupant?.user?.id === user));
    }
    if (m.t === 'decision' && m.decision?.parallel && m.decision.seat != null) {
      assert.equal(m.decision.seat, seatOfPeer.get(peerId), 'a phone only gets its own steps');
    }
    const v = m.t === 'hstart' ? m.spec.view : m.t === 'hupdate' ? m.view : null;
    if (v) {
      assert.ok(v.me === null || v.me.seat === seatOfPeer.get(peerId));
      if (v.answers) for (const a of v.answers) assert.deepEqual(Object.keys(a), ['cards'], 'answers stay anonymous');
    }
    for (const e of m.events ?? []) assert.ok(!('hand' in e) && !('sel' in e));
  }
  // the host screen (Dan) shows Dan's own steps while he answers, never another seat's
  const danSeat = s.activeSeatIdx.findIndex((x) => s.seats[x]?.occupant?.user?.id === 'phone-dan');
  const own = hostShown.filter((d) => d?.parallel && d.seat != null);
  assert.ok(own.length > 0, 'Dan answered on the host phone');
  for (const d of own) assert.equal(d.seat, danSeat);
});

test('alerts: prompt (TTS-ready), each revealed answer, round winner', () => {
  const g = createGame({ seats: ['a', 'b', 'c'], rng: createRng(2) });
  g.state.prompt = { text: 'Why am I sticky? _.', pick: 1 };
  const api = { name: (i) => ['Ann', 'Ben', 'Cy'][i], seat: () => '', view: () => g.viewFor(null) };
  const start = alerts({ decision: g.decision() }, api);
  assert.equal(start[0].key, 'shit_round_started');
  assert.equal(start[0].vars.prompt, 'Why am I sticky? blank.');
  assert.equal(start[0].vars.judgeName, api.name(g.state.judge));
  let reveal = [];
  for (const s of g.decision().seats) {
    const r = g.apply(g.botChoice(s), { seat: s });
    reveal = reveal.concat(alerts({ events: r.events }, api));
  }
  assert.equal(reveal.filter((a) => a.key === 'shit_answer').length, 2);
  assert.match(reveal[0].vars.answer, /^Why am I sticky\? /);
  g.apply(0);           // the judge looks at answer 1…
  const r = g.apply(1); // …and picks it
  const w = alerts({ events: r.events }, api).find((a) => a.key === 'shit_round_won');
  assert.ok(w.vars.playerName);
  assert.equal(w.vars.score, 1);
});
