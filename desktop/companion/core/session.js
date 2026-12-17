// The Session runs everything game-independent: menu/game vote, lobby & seats,
// turn timers, crowd votes, bots taking over for AFK players, predictions,
// and talking to chat. Games only provide rules (see docs/GAME_API.md).
//
// Phases: 'menu' → 'lobby' → 'playing' → 'over' → back to 'lobby' (rematch) or 'menu'.
//
// Same-WiFi play (net/lan.js): the host's Session runs as usual and also emits 'lanStart'
// (seed, seats, rules) and 'lanApply' (option index + RNG state) so the other phones can run an
// identical copy of the game. Their Sessions are followers: no chat, no timers, no bots — they
// only replay what the host sends (followMenu / followLobby / followStart / followApply /
// followDecision).
//
// Hidden-information games (manifest "hidden": true, e.g. Texas Hold 'em): the renderer never
// gets the full game, only `game.viewFor(perspective)` — the cards this screen may show. Over
// WiFi there is no replay (the RNG state would reveal the deck): the host sends every phone its
// own view plus the public events ('lanHiddenStart' / 'lanHiddenUpdate', followHidden*).

import { Emitter } from './emitter.js';
import { parseCommand } from './commands.js';
import { BlockList } from './blocklist.js';
import { SaveStore, SAVE_VERSION, ago } from './saves.js';
import { LookStore } from './looks.js';
import { createRng } from './rng.js';

export const CORE_VERSION = '1.0.0';

// Table decisions (decision.seat === null, decision.crowd === true) belong to nobody in particular:
// chat votes, e.g. S.H.I.T.'s "Viewers Choice" picking the funniest answer.
const CHAT_SEAT = Object.freeze({ id: 'chat', name: 'everyone votes', color: '#a970ff' });
const CHAT_OCCUPANT = Object.freeze({ type: 'crowd' });

// Same Twitch user: by id when it is a real one, otherwise by login.
function sameUser(saved, user) {
  const realId = (id) => id && !String(id).startsWith('pending:') && !String(id).startsWith('opaque:');
  if (realId(saved?.id) && realId(user?.id)) return String(saved.id) === String(user.id);
  return !!saved?.login && !!user?.login && saved.login.toLowerCase() === user.login.toLowerCase();
}

// Resolves when `promise` does, or after `ms` — the game keeps going even if an animation hangs.
function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => { console.warn(`[session] ${what} took over ${ms / 1000}s, continuing`); resolve(); }, ms);
    }),
  ]);
}

export const DEFAULT_CONFIG = {
  prefix: '!',
  lobbySeconds: 45,        // countdown after the first player joins
  fullStartSeconds: 4,     // short countdown once every seat is taken
  turnSeconds: 30,         // per human decision
  voteSeconds: 15,         // crowd-seat decisions and game votes
  botDelayMs: 900,         // bots "think" briefly so moves are watchable
  autoSingleMoveMs: 1200,  // a human with exactly one legal move gets it played for them
  autoRoll: false,         // true = humans don't need to type !roll
  afkLimit: 3,             // consecutive timeouts before a bot takes the seat
  fillBots: true,          // fill empty seats with bots when the lobby closes
  minHumans: 1,
  predictions: true,
  predictionSeconds: 60,
  overSeconds: 15,         // how long the winner screen shows before moving on
  afterGame: 'menu',
  content: 'sfw',          // 'sfw' or 'adult' (games with mature cards, e.g. S.H.I.T.); only the streamer sets it (URL / companion panel)
  statsCooldownMs: 2500,   // !bgstats turns the page at most this often
  resumeLobbySeconds: 60,  // lobby for original players to reclaim their seats (!bg resume)
  // Free-text guesses (decision.freeText, e.g. Glyph Hunt): this many wrong guesses within
  // guessWindowMs mutes a viewer's guesses for guessMuteMs (silently — no chat reply).
  guessWrongLimit: 4,
  guessWindowMs: 10000,
  guessMuteMs: 10000,
  rulesResumeSeconds: 20,  // after the rules presenter closes, the lobby runs at least this long
  lobbyReminders: [30, 10], // chat reminders this many seconds before the lobby closes       // 'menu' (back to game select) or 'lobby' (rematch of the same game)
};

// Plain commands that turn the rules presenter's pages (streamer and mods, only while it is open).
const RULES_KEYS = { next: 'next', previous: 'prev', prev: 'prev', close: 'close' };

export class Session extends Emitter {
  constructor({ bridge, registry, view = null, config = {}, scheduler = globalThis, stats = null, blocks = null, saves = null, looks = null, follower = false }) {
    super();
    this.follower = follower; // true on a phone that joined someone else's game
    this.lanHost = false;     // true while this phone hosts a same-WiFi game (set by net/lan.js)
    this.bridge = bridge;
    this.registry = registry;
    this.view = view;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.sched = scheduler;
    this.stats = stats;       // StatsStore or null
    this.blocks = blocks ?? new BlockList({ storage: null }); // viewers who may not play (!bg block)
    this.saves = saves ?? new SaveStore({ storage: null });   // saved games (!bg save, !bg resume)
    this.looks = looks ?? new LookStore({ storage: null });   // how this screen draws each game (!bg look)
    this.resume = null;       // the save a resume lobby is restoring, until its game starts
    this.statsIndex = 0;      // which leaderboard page the game select screen shows
    this.statsTurnedAt = 0;
    // Extra receivers for alerts (key, vars), next to bridge.alert — e.g. the Lumia Stream plugin.
    this.alertSinks = [];

    this.phase = 'menu';
    this.manifest = null;
    this.module = null;
    this.game = null;
    this.seats = [];
    this.decision = null;
    this.votes = new Map();   // userId → option index (crowd seat or game vote)
    this.gameVote = null;     // { options: manifest[] } while a game vote runs
    this.prediction = null;   // set while a prediction is open
    this.mode = null;         // current game mode (manifest.modes entry) or null
    this.entrants = new Map(); // userId → user, for modes that draw players at random
    this.sideVote = null;     // a chat vote running alongside play (game.sideVote(), !vote 1–n)
    this.backing = new Map(); // userId → { g, name, switched } (manifest "backing": !back <seat>)
    this.rulesShow = null;    // rules presenter on screen (lobby only): { page, total, paused }
    this.#busy = false;

    bridge.on('chat', (msg) => this.handleChat(msg));
  }

  #busy;
  #sideQueue = [];  // side inputs waiting for a safe moment: [kind, payload]
  #sideTimer = null;
  #lanRecords = []; // game data the host recorded during a move (e.g. trivia questions), see game module `lan`
  #starting = false;
  #startedAt = 0; // when the current game started (alerts: durationSeconds)
  #timer = null;
  #reminders = [];
  #token = 0; // invalidates stale timers/votes whenever the decision changes
  #decisionStartedAt = null; // when the current decision began (chess clocks: apply gets elapsedMs)
  // Simultaneous decisions (decision.parallel, see docs/GAME_API.md): every listed seat decides at
  // once under one shared timer. Bots get their own timers; animations of those moves queue up
  // without blocking anyone else's input.
  #botTimers = new Map();   // game seat → timer
  #parallelTotal = 0;
  #presentQueue = Promise.resolve();
  ownSeat = null;           // game seat this screen answers for during a simultaneous decision
  #guessSpam = new Map();   // userId → { wrong: [times], until } (free-text guesses, see #freeText)
  #teams = new Map();       // userId → { seat (index in this.seats), user } — mode.teams (e.g. Glyph Hunt Team battle)

  // ───────────────────────────── chat ─────────────────────────────

  handleChat(msg) {
    if (this.follower) return; // a joined phone sends its commands to the host instead
    this.#claimPlaceholder(msg.user);
    const cmd = parseCommand(msg, this.config.prefix);
    if (!cmd) return this.#freeText(msg);
    if (cmd.kind === 'admin') return this.#admin(cmd, msg);
    if (this.blocks.has(msg.user)) return; // blocked: no joining, voting, moves or stats
    if (msg.platform === 'extension' && this.offInExtension) return; // casino / adult games: chat and phone app only
    if (cmd.kind === 'stats') return this.#statsCommand(msg.user, cmd.arg);
    // While the rules are on screen, the streamer and mods turn the pages with !next / !previous / !close.
    if (this.rulesShow && cmd.kind === 'alias' && RULES_KEYS[cmd.alias] && (msg.user?.isMod || msg.user?.isBroadcaster)) {
      return this.rulesCommand(RULES_KEYS[cmd.alias]);
    }

    switch (this.phase) {
      case 'menu':
        if (this.gameVote && cmd.kind === 'choose') this.#castVote(msg.user, cmd.index - 1, this.gameVote.options.length);
        break;
      case 'lobby':
        if (cmd.kind === 'join') this.join(msg.user, cmd.arg);
        else if (cmd.kind === 'leave') this.leave(msg.user);
        break;
      case 'playing':
        if (cmd.kind === 'sidevote') this.#castSideVote(msg.user, cmd.index - 1);
        else if (cmd.kind === 'join' && this.#isTeams()) this.join(msg.user, cmd.arg); // late joiners pick a team
        else if (cmd.kind === 'back') this.#back(msg.user, cmd.arg);
        else if (cmd.kind === 'leave') this.leave(msg.user);
        else if (cmd.kind === 'choose' || cmd.kind === 'alias') this.#playerInput(msg.user, cmd);
        break;
    }
  }

  #admin(cmd, msg) {
    const { sub, arg } = cmd;
    if (sub === 'menu') return this.toMenu();
    if (sub === 'rules') return this.rulesCommand(arg ?? 'open');
    if (sub === 'play' && arg) {
      const [gameId, modeId] = arg.split(/\s+/);
      return this.openLobby(gameId, modeId, msg?.user);
    }
    if (sub === 'mode' && this.phase === 'lobby') {
      if (!arg) return this.say(this.#modeHelp());
      return this.openLobby(this.manifest.id, arg, msg?.user);
    }
    if (sub === 'vote') return this.startGameVote();
    if (sub === 'start') return this.phase === 'lobby' ? this.start() : null;
    if (sub === 'stop') return this.stop();
    if (sub === 'crowd' && this.phase === 'lobby') return this.setCrowdSeat(arg);
    if (sub === 'bot' && this.phase === 'lobby') return this.setBotSeat(arg);
    if (sub === 'bots' && this.phase === 'lobby') return this.setBotFill(arg);
    if (sub === 'seat') return this.seatUser(cmd.rawArg ?? arg);
    if (sub === 'kick') return this.kick(arg);
    if (sub === 'block') return this.block(cmd.rawArg ?? arg, msg?.user);
    if (sub === 'unblock') return this.unblock(cmd.rawArg ?? arg);
    if (sub === 'blocked' || sub === 'blocklist') return this.#blockedList();
    if (sub === 'stats') return this.#statsAdmin(arg);
    if (sub === 'look' || sub === 'pieces') return this.setLook(arg);
    if (sub === 'save') return this.saveGame({ manual: true });
    if (sub === 'resume') return this.resumeCommand(arg);
    if (sub === 'open' && this.phase === 'lobby' && this.resume) return this.openSavedSeats();
    if (this.phase === 'lobby' && this.module?.adminCommand?.(sub, arg, {
      say: (t) => this.say(t),
      prefix: this.config.prefix,
      refresh: () => this.emit('lobbyInfo'),
    })) return;
    this.say(`Board games: !bg play <${this.registry.list.map((m) => m.id).join('|')}> [mode], !bg mode <mode>, !bg vote, !bg start, !bg stop, !bg seat <seat> <username>, !bg kick <seat|username>, !bg block <seat|username>, !bg unblock <username>, !bg blocked, !bg crowd <seat>, !bg bot <seat>, !bg bots <total seats|0>, !bg stats reset [game] confirm, !bg save, !bg resume [game], !bg rules, !bg menu`);
  }

  say(text) {
    this.emit('toast', text);
    if (this.bridge.capabilities.sendChat) this.bridge.sendChat(text).catch?.(() => {});
  }

  // ───────────────────────────── menu ─────────────────────────────

  toMenu() {
    if (this.phase === 'playing') this.#cancelPrediction();
    this.#clearTimer();
    this.#teardownGame();
    this.phase = 'menu';
    this.resume = null;
    this.gameVote = null;
    this.emit('phase', this.phase);
  }

  startGameVote() {
    if (this.phase !== 'menu') this.toMenu();
    const options = this.registry.list.filter((m) => this.registry.isPlayable(m, this.bridge.capabilities));
    if (options.length === 0) return this.say('No playable games installed.');
    if (options.length === 1) return this.openLobby(options[0].id);
    this.gameVote = { options };
    this.votes.clear();
    const token = ++this.#token;
    this.emit('gameVote', { options, endsAt: Date.now() + this.config.voteSeconds * 1000, total: this.config.voteSeconds });
    this.say(`Vote for the next game: ${options.map((m, i) => `!${i + 1} ${m.name}`).join(' · ')}`);
    this.#setTimer(this.config.voteSeconds * 1000, () => {
      if (token !== this.#token) return;
      const winner = this.#tally(options.length) ?? 0;
      this.gameVote = null;
      this.openLobby(options[winner].id);
    });
  }

  // ───────────────────────────── lobby ─────────────────────────────

  // modeId: one of manifest.modes (default: the first). byUser: who opened it — if that's the
  // broadcaster and the mode reserves a seat for them, they're seated right away.
  async openLobby(gameId, modeId = null, byUser = null, { resume = null } = {}) {
    const manifest = this.registry.get(gameId);
    if (!manifest) return this.say(`Unknown game "${gameId}".`);
    if (!this.registry.isPlayable(manifest, this.bridge.capabilities)) {
      return this.say(`${manifest.name} needs ${manifest.needs.join(', ')}, which the current connection can't provide.`);
    }
    this.#clearTimer();
    this.#teardownGame();
    this.manifest = manifest;
    this.module = await this.registry.load(gameId);
    const modes = manifest.modes ?? [];
    this.mode = modes.find((m) => m.id === modeId) ?? modes[0] ?? null;
    // A mode can need more than its game (S.H.I.T. Classic: secret hands → private screens). If the
    // connection can't provide it, the first mode that works is used instead.
    if (this.mode?.needs?.length && !this.registry.isPlayable({ needs: this.mode.needs }, this.bridge.capabilities)) {
      const wanted = this.mode;
      const fallback = modes.find((m) => this.registry.isPlayable({ needs: m.needs ?? [] }, this.bridge.capabilities));
      if (!fallback) return this.say(`${manifest.name} needs ${this.registry.missing({ needs: wanted.needs }, this.bridge.capabilities).join(', ')} for every mode.`);
      this.mode = fallback;
      if (modeId === wanted.id) this.say(`${wanted.name} needs ${this.registry.missing({ needs: wanted.needs }, this.bridge.capabilities).join(', ')} — playing ${fallback.name} instead.`);
    }
    // Games that need data (e.g. trivia questions) start loading while the lobby fills.
    try { this.module.preload?.({ manifest, mode: this.mode, content: this.config.content }); } catch (err) { console.warn('[session] preload failed', err); }
    if (modeId && this.mode?.id !== modeId) this.say(`Unknown mode "${modeId}" — using ${this.mode?.name ?? 'the default'}. ${this.#modeHelp()}`);
    this.seats = manifest.seats.map((s) => {
      const role = this.mode?.seats?.[s.id];
      const occupant = role === 'host' ? { type: 'reserved', role: 'host' } : role === 'crowd' ? { type: 'crowd' } : null;
      return { ...s, occupant };
    });
    // Everyone plays (mode.everyone): one chat seat stands for the whole chat, no other seats.
    // Team modes (mode.teams: seat ids): one chat seat per team instead.
    this.#teams.clear();
    if (this.mode?.everyone === true && !resume) {
      const teamSeats = Array.isArray(this.mode.teams) ? this.seats.filter((s) => this.mode.teams.includes(s.id)) : [];
      for (const s of teamSeats.length >= 2 ? teamSeats : [this.seats[0]]) s.occupant = { type: 'crowd' };
    }
    this.resume = null;
    if (resume && !this.#seatsFromSave(resume)) return this.toMenu();
    this.entrants.clear();
    // Bots fill empty seats until this many seats are taken (games with many seats default lower).
    // A mode may set its own (Glyph Hunt "everyone": no bots at all).
    this.botFillTo = this.config.fillBots ? (this.mode?.botFillTo ?? manifest.players.botFillTo ?? manifest.players.max) : 0;
    this.phase = 'lobby';
    this.lobbyEndsAt = null;
    this.emit('phase', this.phase);
    this.#emitSeats();
    this.#emitEntrants();
    const p = this.config.prefix;
    if (this.resume) {
      const waiting = this.seats.filter((s) => s.occupant?.type === 'saved').map((s) => `${s.occupant.user.name} (${s.name})`);
      this.say(`▶ Resuming ${manifest.name}${resume.label ? ` (${resume.label})` : ''}! ${waiting.length ? `${waiting.join(', ')}: type ${p}join to take your seat back.` : ''} Seats nobody reclaims go to bots.`.replace('  ', ' '));
      this.#lobbyCountdown();
      return;
    }
    if (this.#everyone()) {
      // Everyone in chat plays (mode.everyone, e.g. Glyph Hunt): nobody joins, the countdown runs now.
      this.say(`${manifest.name}${this.mode ? ` — ${this.mode.name}` : ''} starts soon! Everyone plays — no ${p}join needed.`);
      this.#alert('lobby_opened', { minPlayers: 0, maxPlayers: 0, joinCommand: 'any word you spot', entry: 'everyone', lobbySeconds: this.config.lobbySeconds ?? '' });
      // On a phone / tablet (local bridge) the host starts it with Play, so players can pick
      // options and teams first; on stream the countdown runs at once.
      if (!this.bridge.capabilities.local) this.#lobbyCountdown();
      return;
    }
    const how = this.privateHands && this.bridge.streamLive ? `Play it on your phone: Stream Board Games app → Join a stream → ${this.bridge.login ?? 'the streamer'}`
      : this.#isDraw() ? `Type ${p}join to enter the draw` : `Type ${p}join to play (or ${p}join ${manifest.seats.find((x) => !x.occupant)?.id ?? manifest.seats[0].id})`;
    this.say(`${manifest.name}${this.mode ? ` — ${this.mode.name}` : ''} lobby is open! ${how}.`);
    this.#alert('lobby_opened', {
      minPlayers: manifest.players.min, maxPlayers: manifest.players.max,
      joinCommand: `${p}join`, entry: this.#isDraw() ? 'draw' : 'seat',
      lobbySeconds: this.config.lobbySeconds ?? '',
    });
    const host = this.#hostSeat();
    if (host) {
      if (byUser?.isBroadcaster) this.join(byUser);
      else this.say(`Streamer: type ${p}join to take ${host.name}.`);
    }
  }

  #isDraw() { return !this.resume && this.mode?.entry === 'draw'; }
  #lobbyChips() {
    try {
      return (this.module?.lobbyInfo?.()?.chips ?? []).map((c) => ({ label: String(c.label ?? ''), color: c.color ?? null, cmd: c.cmd ?? null }));
    } catch { return []; }
  }
  #everyone() { return !this.resume && this.mode?.everyone === true; }
  #isTeams() { return this.#everyone() && Array.isArray(this.mode?.teams) && this.#teamSeats().length >= 2; }
  #teamSeats() { return this.seats.map((s, i) => i).filter((i) => this.seats[i].occupant?.type === 'crowd'); }

  // Team modes: !join cyan / !join magenta picks a team, plain !join (or a first guess) the smaller
  // one. Teams can be switched in the lobby; once the game runs a team is kept. Returns the seat index.
  #joinTeam(user, wanted = null, { quiet = false } = {}) {
    const seats = this.#teamSeats();
    const want = String(wanted ?? '').trim().toLowerCase();
    const named = want ? seats.find((i) => this.seats[i].id === want || this.seats[i].name.toLowerCase() === want) : undefined;
    const cur = this.#teams.get(user.id);
    if (cur && (named === undefined || named === cur.seat || this.phase === 'playing')) {
      if (!quiet && named !== undefined && named !== cur.seat) this.say(`@${user.name} you're on Team ${this.seats[cur.seat].name} for this game.`);
      return cur.seat;
    }
    const size = (i) => [...this.#teams.values()].filter((t) => t.seat === i).length;
    const pick = named ?? [...seats].sort((a, b) => size(a) - size(b) || a - b)[0];
    this.#teams.set(user.id, { seat: pick, user: { id: user.id, login: user.login ?? null, name: user.name } });
    if (!quiet) this.say(`${user.name} joined Team ${this.seats[pick].name} (${size(pick)}).`);
    if (!cur) this.#alert('player_joined', { playerName: user.name, seatName: `Team ${this.seats[pick].name}`, seated: this.#teams.size });
    this.#emitSeats();
    return pick;
  }

  // Which team a viewer is on: { seat (index in this.seats), g (game seat) } or null.
  teamOf(userId) {
    const t = userId != null ? this.#teams.get(userId) : null;
    if (!t) return null;
    const g = this.activeSeatIdx?.indexOf(t.seat) ?? -1;
    return { seat: t.seat, g: g >= 0 ? g : null };
  }

  // { userId: seatIndex } — sent to WiFi phones with the lobby state.
  teamMembers() { return Object.fromEntries([...this.#teams].map(([id, t]) => [id, t.seat])); }

  // Team sizes for the HUD and the dock: { seatIndex: count }.
  teamSizes() {
    const out = {};
    for (const t of this.#teams.values()) out[t.seat] = (out[t.seat] ?? 0) + 1;
    return out;
  }
  // ───────────────────────────── rules presenter ─────────────────────────────
  // "!bg rules" in a lobby puts the game's rulebook on screen (games whose module exports
  // rulebook(rules), drawn by showcase/presenter.js). Joining and the lobby countdown wait until
  // it closes; the countdown then continues where it stopped (at least rulesResumeSeconds).

  #lobbyRules() { return { ...(this.manifest?.defaultRules ?? {}), ...(this.mode?.rules ?? {}) }; }

  #rulebook() {
    if (this.phase !== 'lobby' || typeof this.module?.rulebook !== 'function') return null;
    try { return this.module.rulebook(this.#lobbyRules()); } catch (err) { console.warn('[session] rulebook failed', err); return null; }
  }

  rulesState() {
    const r = this.rulesShow;
    return {
      available: this.phase === 'lobby' && typeof this.module?.rulebook === 'function',
      open: !!r,
      page: r?.page ?? 0,
      total: r?.total ?? 0,
      title: r ? r.titles[r.page] : null,
      gameId: this.manifest?.id ?? null,
      gameName: this.manifest?.name ?? null,
      rules: r ? this.#lobbyRules() : null,
    };
  }

  #emitRules() { this.emit('rules', this.rulesState()); }

  // open | next | prev | close | <page number>
  rulesCommand(action = 'open') {
    const a = String(action).toLowerCase();
    if (a === 'open' || a === 'show' || a === 'on') return this.showRules(this.rulesShow?.page ?? 0);
    if (!this.rulesShow) return;
    if (a === 'next') return this.showRules(this.rulesShow.page + 1);
    if (a === 'prev' || a === 'previous' || a === 'back') return this.showRules(this.rulesShow.page - 1);
    if (a === 'close' || a === 'hide' || a === 'off' || a === 'stop') return this.closeRules();
    if (/^\d{1,2}$/.test(a)) return this.showRules(Number(a) - 1);
  }

  showRules(page = 0) {
    if (this.phase !== 'lobby') return this.say(`Open a game lobby first (${this.config.prefix}bg play <game>), then ${this.config.prefix}bg rules.`);
    const book = this.#rulebook();
    if (!book?.chapters?.length) return this.say(`${this.manifest.name} has no rules presentation yet.`);
    const total = book.chapters.length;
    page = Math.max(0, Math.min(total - 1, page));
    if (this.rulesShow) {
      if (this.rulesShow.page === page) return;
      this.rulesShow.page = page;
      return this.#emitRules();
    }
    // Pause the lobby: stop the countdown and its reminders, remember how much was left.
    const paused = this.lobbyEndsAt ? Math.max(0, this.lobbyEndsAt - Date.now()) : null;
    this.#token++;
    this.#clearTimer();
    this.lobbyEndsAt = null;
    this.rulesShow = { page, total, titles: book.chapters.map((c) => c.title), paused };
    this.emit('lobbyTimer', null);
    this.say(`📖 ${this.manifest.name} rules are on screen — joining is paused until they close.`);
    this.#emitRules();
  }

  closeRules({ quiet = false } = {}) {
    const r = this.rulesShow;
    if (!r) return;
    this.rulesShow = null;
    this.#emitRules();
    if (this.phase !== 'lobby') return;
    const p = this.config.prefix;
    const seated = this.seats.some((s) => s.occupant && !['reserved', 'saved', 'closed'].includes(s.occupant.type)) || this.entrants.size > 0;
    if (r.paused != null) this.#lobbyCountdown(Math.max(r.paused, (this.config.rulesResumeSeconds ?? 20) * 1000));
    else if (seated) this.#lobbyCountdown();
    if (quiet) return;
    const left = this.lobbyEndsAt ? ` (${Math.ceil((this.lobbyEndsAt - Date.now()) / 1000)}s)` : '';
    this.say(this.#everyone() ? `Rules closed — ${this.manifest.name} starts soon${left}!`
      : `Rules closed — the lobby is open again: type ${p}join to play${left}.`);
  }

  #hostSeat() { return this.seats.find((s) => s.occupant?.type === 'reserved' && s.occupant.role === 'host') ?? null; }
  #modeHelp() {
    const modes = this.manifest?.modes ?? [];
    return modes.length ? `Modes: ${modes.map((m) => `${m.id} (${m.name})`).join(', ')}` : 'This game has no modes.';
  }

  join(user, wanted) {
    if (this.rulesShow && this.phase === 'lobby') return; // joining waits until the rules close
    if (this.#isTeams() && (this.phase === 'lobby' || this.phase === 'playing') && !this.blocks.has(user)) {
      this.#joinTeam(user, wanted);
      return;
    }
    if (this.phase !== 'lobby') return;
    if (this.blocks.has(user)) return;
    if (this.#seatOf(user) !== -1) return;
    if (this.#everyone()) return; // nothing to join: everyone plays
    if (!this.#canSeePrivate(user)) return this.#noPrivateScreen(user.name);
    // Resume lobby: original players get their saved seat back.
    if (this.resume) {
      const back = this.seats.find((s) => s.occupant?.type === 'saved' && sameUser(s.occupant.user, user));
      if (back) {
        back.occupant = { type: 'human', user };
        this.say(`${user.name} is back as ${back.name}!`);
        this.#alert('player_joined', { playerName: user.name, seatName: back.name, seated: this.#seatedCount() });
        this.#emitSeats();
        this.#lobbyCountdown();
        return;
      }
    }
    // The seat reserved for the streamer
    const host = this.#hostSeat();
    if (host && user.isBroadcaster) {
      host.occupant = { type: 'human', user, host: true };
      this.entrants.delete(user.id);
      this.say(`${user.name} takes ${host.name}!`);
      this.#alert('player_joined', { playerName: user.name, seatName: host.name, seated: this.#seatedCount() });
      this.#emitSeats();
      this.#emitEntrants();
      this.#lobbyCountdown();
      return;
    }
    // Draw modes: collect entrants, seats are drawn at random when the lobby closes
    if (this.#isDraw()) {
      if (this.entrants.has(user.id)) return;
      this.entrants.set(user.id, user);
      this.#alert('player_joined', { playerName: user.name, seatName: '', seated: this.#seatedCount(), entries: this.entrants.size });
      this.#emitEntrants();
      this.#lobbyCountdown();
      return;
    }
    const free = this.seats.map((s, i) => [s, i]).filter(([s]) => !s.occupant || s.occupant.type === 'bot');
    if (free.length === 0) return;
    let pick = free.find(([s]) => wanted && (s.id === wanted || s.name.toLowerCase() === wanted));
    pick ??= free[0];
    pick[0].occupant = { type: 'human', user };
    this.say(`${user.name} joined as ${pick[0].name}.`);
    this.#alert('player_joined', { playerName: user.name, seatName: pick[0].name, seated: this.#seatedCount() });
    this.#emitSeats();
    this.#lobbyCountdown();
  }

  leave(user) {
    if (this.phase === 'lobby' && this.entrants.delete(user.id)) this.#emitEntrants();
    const i = this.#seatOf(user);
    if (i === -1) return;
    if (this.phase === 'lobby') {
      this.seats[i].occupant = this.#savedOccupant(i) ?? (this.seats[i].occupant.host ? { type: 'reserved', role: 'host' } : null);
      this.#emitSeats();
    } else if (this.phase === 'playing') {
      this.seats[i].occupant = { type: 'bot', replaced: user.name };
      this.say(`${user.name} left — a bot takes over ${this.seats[i].name}.`);
      this.#emitSeats();
      if (this.decision?.parallel) this.#runParallel(false);
      else if (this.decision?.seat === this.#gameSeatIndex(i)) this.#runDecision();
    }
  }

  setCrowdSeat(arg) {
    const seat = this.#findSeat(arg) ?? this.seats.find((s) => !s.occupant);
    if (!seat) return;
    seat.occupant = { type: 'crowd' };
    this.say(`${seat.name} is played by chat vote — everyone not seated can vote with ${this.config.prefix}1, ${this.config.prefix}2, …`);
    this.#emitSeats();
    this.#lobbyCountdown();
  }

  // "!bg bots 6" → bots fill up to 6 seats in total; "!bg bots 0" → no bots.
  setBotFill(arg) {
    const n = Number.parseInt(arg, 10);
    if (Number.isNaN(n)) return this.say(`Bots fill up to ${this.botFillTo} seats. Change with ${this.config.prefix}bg bots <number>.`);
    this.botFillTo = Math.max(0, Math.min(n, this.manifest.players.max));
    this.say(this.botFillTo ? `Bots will fill up to ${this.botFillTo} seats.` : 'No bots this game.');
    this.#emitSeats();
  }

  setBotSeat(arg) {
    const seat = this.#findSeat(arg) ?? this.seats.find((s) => !s.occupant);
    if (!seat) return;
    seat.occupant = { type: 'bot' };
    this.#emitSeats();
  }

  // "!bg seat 3 DanVibes" (or "@DanVibes", or a seat name like "red"): puts that Twitch user in
  // the seat — for external queues (Lumia, Streamer.bot) and the streamer dock. The Session only
  // knows a user's id once they chat, so the seat holds a placeholder until then
  // (#claimPlaceholder). Works in the lobby, and mid-game for seats a bot is playing.
  seatUser(arg) {
    const p = this.config.prefix;
    const [seatArg, rawLogin] = String(arg ?? '').trim().split(/\s+/);
    const login = String(rawLogin ?? '').replace(/^@/, '');
    const seat = this.#findSeat(seatArg?.toLowerCase());
    if (!seat || !/^\w{1,25}$/.test(login)) return this.say(`Usage: ${p}bg seat <seat number or name> <username>`);
    if (this.blocks.has({ login })) return this.say(`${login} is blocked — ${p}bg unblock ${login} first.`);
    if (this.phase !== 'lobby' && this.phase !== 'playing') return;
    const i = this.seats.indexOf(seat);
    if (this.phase === 'playing') {
      if (this.#gameSeatIndex(i) === -1) return this.say(`${seat.name} isn't part of this game.`);
      if (seat.occupant?.type !== 'bot') return this.say(`${seat.name} is taken — only seats a bot plays can be filled during a game.`);
    }
    const key = login.toLowerCase();
    const existing = this.seats.findIndex((s) => s.occupant?.type === 'human' && s.occupant.user.login?.toLowerCase() === key);
    const user = existing !== -1 ? this.seats[existing].occupant.user
      : { id: `pending:${key}`, login: key, name: login, isMod: false, isBroadcaster: false, pending: true };
    if (!this.#canSeePrivate(user)) return this.#noPrivateScreen(user.name);
    if (existing === i) return;
    if (existing !== -1) {
      if (this.phase === 'playing') return this.say(`${user.name} is already playing ${this.seats[existing].name}.`);
      this.seats[existing].occupant = this.seats[existing].occupant.host ? { type: 'reserved', role: 'host' } : null;
    }
    const wasHost = seat.occupant?.type === 'reserved' || seat.occupant?.host;
    seat.occupant = { type: 'human', user, ...(wasHost && this.phase === 'lobby' ? { host: true } : {}) };
    this.entrants.delete(user.id);
    this.#emitEntrants();
    this.say(`${user.name} ${this.phase === 'playing' ? 'takes over' : 'is seated as'} ${seat.name}${user.pending ? ` — @${user.name}, say anything in chat to take it` : ''}.`);
    this.#emitSeats();
    if (this.phase === 'playing') {
      if (!user.pending) this.participants?.push({ id: user.id, name: user.name });
      if (this.decision?.parallel) this.#runParallel(false);
      else if (this.decision?.seat === this.#gameSeatIndex(i) && !this.#busy) this.#runDecision();
    } else this.#lobbyCountdown();
  }

  // "!bg kick 3" / "!bg kick red" / "!bg kick @someone": lobby → the seat is free again;
  // during a game → a bot takes over the seat.
  kick(arg) {
    const key = String(arg ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!key) return this.say(`Usage: ${this.config.prefix}bg kick <seat number, seat name or username>`);
    if (this.phase === 'lobby') {
      const entrant = [...this.entrants.values()].find((u) => u.login?.toLowerCase() === key || u.name.toLowerCase() === key);
      if (entrant) { this.entrants.delete(entrant.id); this.#emitEntrants(); }
    }
    const seat = this.#findSeat(key)
      ?? this.seats.find((s) => s.occupant?.type === 'human' && (s.occupant.user.login?.toLowerCase() === key || s.occupant.user.name.toLowerCase() === key));
    const occ = seat?.occupant;
    if (!occ || occ.type === 'reserved' || (occ.type === 'bot' && this.phase !== 'lobby')) return;
    const who = occ.type === 'human' ? occ.user.name : occ.type === 'crowd' ? 'Chat' : 'The bot';
    if (this.phase === 'lobby') {
      seat.occupant = occ.host ? { type: 'reserved', role: 'host' } : null;
      this.say(`${who} was removed from ${seat.name}.`);
      this.#emitSeats();
    } else if (this.phase === 'playing') {
      seat.occupant = { type: 'bot', replaced: occ.user?.name ?? who };
      this.say(`${who} was removed — a bot takes over ${seat.name}.`);
      this.#emitSeats();
      if (this.decision?.parallel) this.#runParallel(false);
      else if (this.decision?.seat === this.#gameSeatIndex(this.seats.indexOf(seat)) && !this.#busy) this.#runDecision();
    }
  }

  // "!bg block 3" / "!bg block red" / "!bg block @someone": removes them like a kick and keeps them
  // out — no joining, voting or moves from chat, phone or extension — until "!bg unblock".
  block(arg, by = null) {
    const p = this.config.prefix;
    const raw = String(arg ?? '').trim().replace(/^@/, '');
    const key = raw.toLowerCase();
    if (!key) return this.say(`Usage: ${p}bg block <seat number, seat name or username>`);
    const matches = (u) => u && (u.login?.toLowerCase() === key || u.name?.toLowerCase() === key);
    const seat = this.#findSeat(key);
    let user = seat?.occupant?.type === 'human' ? seat.occupant.user : null;
    if (seat && !user) return this.say(`${seat.name} has no viewer in it to block.`);
    user ??= this.seats.find((s) => s.occupant?.type === 'human' && matches(s.occupant.user))?.occupant.user
      ?? [...this.entrants.values()].find(matches)
      ?? null;
    if (!user) {
      if (!/^\w{1,25}$/.test(raw)) return this.say(`Usage: ${p}bg block <seat number, seat name or username>`);
      user = { id: null, login: key, name: raw };
    }
    if (user.isBroadcaster || this.bridge.isStreamer?.(user) || (by && (user.id === by.id || matches(by)))) return this.say("The streamer can't be blocked.");
    const at = this.seats.findIndex((s) => s.occupant?.type === 'human' && (s.occupant.user === user || (user.id && s.occupant.user.id === user.id) || matches(s.occupant.user)));
    if (at !== -1 && (this.phase === 'lobby' || this.phase === 'playing')) this.kick(String(at + 1));
    for (const [id, u] of this.entrants) if (u === user || id === user.id || matches(u)) this.entrants.delete(id);
    this.#emitEntrants();
    if (user.id) this.votes.delete(user.id);
    const entry = this.blocks.add(user);
    this.say(`${entry.name} is blocked from playing. Undo with ${p}bg unblock ${entry.login ?? entry.name}.`);
    this.emit('blocked', entry);
    this.emit('blocks', this.blocks.list());
  }

  unblock(arg) {
    const p = this.config.prefix;
    const key = String(arg ?? '').trim();
    if (!key) return this.say(`Usage: ${p}bg unblock <username>`);
    const e = this.blocks.remove(key);
    if (!e) return this.say(`${key.replace(/^@/, '')} isn't blocked.`);
    this.say(`${e.name} is unblocked and can play again.`);
    this.emit('blocks', this.blocks.list());
  }

  #blockedList() {
    const names = this.blocks.list().map((e) => e.name);
    if (!names.length) return this.say('Nobody is blocked.');
    const shown = names.slice(0, 15).join(', ');
    this.say(`Blocked (${names.length}): ${shown}${names.length > 15 ? ', …' : ''}. Unblock with ${this.config.prefix}bg unblock <username>.`);
  }

  // A user seated by name chats for the first time: the placeholder becomes the real user.
  #claimPlaceholder(user) {
    const login = user?.login?.toLowerCase();
    if (!login) return;
    for (const seat of this.seats) {
      const o = seat.occupant;
      if (o?.type !== 'human' || !o.user.pending || o.user.login !== login) continue;
      o.user = user;
      if (this.phase === 'playing' && !this.participants?.some((p) => p.id === user.id)) this.participants?.push({ id: user.id, name: user.name });
      this.#emitSeats();
    }
  }

  // Hidden-information games need a private screen for every human player. A bridge that can't
  // give everyone one (the companion app: only the streamer, through the dock) says who it can.
  #canSeePrivate(user) {
    return !this.privateHands || !this.bridge.privateViewFor || this.bridge.privateViewFor(user);
  }

  #noPrivateScreen(name) {
    // Phone app with several players on one screen (table mode): nobody there may see secret cards.
    if (this.bridge.capabilities.local) return this.say(`${this.manifest.name} has secret cards, so only one player can use this screen — everyone else joins with their phone (Host a WiFi game, then scan the QR code).`);
    this.say(this.bridge.streamLive
      ? `@${name} ${this.manifest.name} has secret cards — play it from your phone: Stream Board Games app → Join a stream → ${this.bridge.login ?? 'the streamer'}.`
      : `${this.manifest.name} has secret cards, so it needs a private screen — for now only the streamer can play it (with the streamer dock), against bots. Sorry ${name}!`);
  }

  // Seat by number ("2"), id or name ("red").
  #findSeat(arg) {
    if (!arg) return null;
    if (/^\d{1,2}$/.test(arg)) return this.seats[Number(arg) - 1] ?? null;
    return this.seats.find((s) => s.id === arg || s.name.toLowerCase() === arg) ?? null;
  }

  // overrideMs: run exactly this long (the rest of a countdown the rules presenter paused).
  #lobbyCountdown(overrideMs = null) {
    if (this.rulesShow) return; // paused while the rules are on screen; closeRules() picks it up
    const taken = this.seats.filter((s) => s.occupant && s.occupant.type !== 'reserved').length;
    // Everyone / team modes: the crowd seats are always "taken", that never means full.
    const full = this.resume ? !this.seats.some((s) => s.occupant?.type === 'saved')
      : !this.#isDraw() && !this.#everyone() && taken >= this.manifest.players.max;
    const secs = overrideMs != null ? overrideMs / 1000
      : full ? this.config.fullStartSeconds : this.resume ? this.config.resumeLobbySeconds : this.config.lobbySeconds;
    const endsAt = Date.now() + secs * 1000;
    // Restart only when it gets shorter (or wasn't running): late joiners don't reset the clock.
    if (this.lobbyEndsAt && this.lobbyEndsAt <= endsAt) return;
    this.lobbyEndsAt = endsAt;
    this.emit('lobbyTimer', { endsAt, total: secs });
    const token = ++this.#token;
    this.#setTimer(secs * 1000, () => token === this.#token && this.start());
    // "⏳ 10 s left…" in chat — skipped when the countdown is too short for it to make sense
    for (const before of this.config.lobbyReminders ?? []) {
      if (secs - before < 8) continue;
      this.#reminders.push(this.sched.setTimeout(() => {
        if (token === this.#token && this.phase === 'lobby') this.say(this.#reminderText(before));
      }, (secs - before) * 1000));
    }
  }

  #reminderText(secondsLeft) {
    const p = this.config.prefix;
    const name = `${this.manifest.name}${this.mode ? ` (${this.mode.name})` : ''}`;
    let text;
    if (this.#everyone()) {
      text = `⏳ ${name} starts in ${secondsLeft}s — everyone in chat plays, no ${p}join needed!`;
    } else if (this.#isDraw()) {
      text = `⏳ ${secondsLeft}s left to enter ${name}! Type ${p}join (${this.entrants.size} entered)`;
    } else {
      const taken = this.seats.filter((s) => s.occupant && s.occupant.type !== 'reserved').length;
      text = `⏳ ${secondsLeft}s left to join ${name}! Type ${p}join (${taken}/${this.manifest.players.max} seats taken)`;
    }
    if (this.#hostSeat()) text += ` · Streamer: type ${p}join`;
    return text;
  }

  // ───────────────────────────── game ─────────────────────────────

  async start() {
    if (this.phase !== 'lobby' || this.#starting) return;
    if (this.rulesShow) this.closeRules({ quiet: true });
    this.#clearTimer();
    // Phone app (table mode, nobody on the host's screen): there is no streamer to wait for.
    if (this.#hostSeat() && this.bridge.capabilities.local) this.#hostSeat().occupant = null;
    const host = this.#hostSeat();
    if (host) {
      this.lobbyEndsAt = null;
      return this.say(`Waiting for the streamer — type ${this.config.prefix}join to take ${host.name}.`);
    }
    if (this.#isDraw()) this.#drawEntrants();
    const resume = this.resume;
    if (resume) {
      // Unclaimed saved seats → bots; seats that weren't in the saved game stay empty.
      this.seats.forEach((s, i) => {
        if (s.occupant?.type === 'saved') s.occupant = { type: 'bot', replaced: s.occupant.user.name };
        else if (s.occupant?.type === 'closed') s.occupant = null;
        else if (!s.occupant && resume.activeSeatIdx.includes(i)) s.occupant = { type: 'bot' };
      });
    }
    const humans = this.seats.filter((s) => s.occupant && s.occupant.type !== 'bot').length;
    if (humans < this.config.minHumans) {
      this.lobbyEndsAt = null;
      return this.say(`Need at least ${this.config.minHumans} player(s) — type ${this.config.prefix}join!`);
    }
    let taken = this.seats.filter((s) => s.occupant).length;
    if (resume) taken = Infinity; // the saved line-up decides the seats
    for (const s of this.seats) {
      if (taken >= Math.max(this.botFillTo, this.manifest.players.min)) break;
      if (!s.occupant && (this.botFillTo > 0 || taken < this.manifest.players.min)) { s.occupant = { type: 'bot' }; taken++; }
    }
    let active = this.seats.filter((s) => s.occupant);
    if (active.length < this.manifest.players.min) {
      this.lobbyEndsAt = null;
      return this.say(`${this.manifest.name} needs at least ${this.manifest.players.min} players.`);
    }

    this.activeSeatIdx = resume ? [...resume.activeSeatIdx] : this.seats.map((s, i) => (s.occupant ? i : -1)).filter((i) => i !== -1);
    // Everyone seated as a human now counts as having played, even if they leave later.
    // (Placeholders seated by name join the list once they chat.)
    this.backing.clear();
    this.#sideQueue = [];
    this.participants = this.seats.filter((s) => s.occupant?.type === 'human' && !s.occupant.user.pending).map((s) => ({ id: s.occupant.user.id, name: s.occupant.user.name }));
    this.rng = resume ? createRng(resume.rngSeed) : createRng();
    if (resume) this.rng.setState(resume.rngState);
    const rules = resume ? { ...resume.rules } : { ...(this.manifest.defaultRules ?? {}), ...(this.mode?.rules ?? {}) };
    this.rules = rules;
    // Optional async setup (e.g. waiting for trivia questions). Never blocks for long.
    let ctx = null;
    if (this.module.prepare && !resume) {
      this.#starting = true;
      try {
        ctx = await withTimeout(this.module.prepare({ manifest: this.manifest, mode: this.mode, rules, content: this.config.content }), 15000, 'game setup');
      } catch (err) { console.error('[session] prepare failed', err); }
      this.#starting = false;
      if (this.phase !== 'lobby') return; // stopped while loading
    }
    // Hosting on WiFi: a game whose setup data can't be rebuilt on other phones (trivia's live
    // question bank) records what it draws, and the records travel with each move.
    this.#lanRecords = [];
    if (this.lanHost && this.module.lan?.hostCtx) ctx = this.module.lan.hostCtx(ctx, (r) => { this.#lanRecords.push(r); return r; });
    const rngStart = this.rng.getState?.();
    this.game = this.module.createGame({
      seats: this.activeSeatIdx.map((i) => this.seats[i].id),
      rng: this.rng,
      rules,
      ctx: ctx ?? null,
      ...(resume ? { saved: resume.game } : {}),
    });
    this.resume = null;
    if (resume) this.say(`▶ ${this.manifest.name} continues${resume.label ? ` (${resume.label})` : ''}!`);
    if (this.lanHost && this.hidden) {
      this.emit('lanHiddenStart', { gameId: this.manifest.id, modeId: this.mode?.id ?? null, rules, activeSeatIdx: this.activeSeatIdx, seats: this.seats });
    } else if (this.lanHost) {
      this.emit('lanStart', {
        gameId: this.manifest.id,
        modeId: this.mode?.id ?? null,
        rngState: rngStart,
        rules,
        activeSeatIdx: this.activeSeatIdx,
        seats: this.seats,
        ctxSpec: this.module.lan?.spec?.(ctx) ?? null,
        records: this.#lanRecords.splice(0),
      });
    }
    this.phase = 'playing';
    this.emit('phase', this.phase);
    this.#emitSeats();
    this.#emitBackers();
    this.#openPrediction(humans);
    this.#startedAt = Date.now();
    {
      const active = this.activeSeatIdx.map((i) => this.seats[i]);
      this.#alert('game_started', {
        players: active.map((x) => this.#playerName(x)).join(', '),
        playerCount: active.length,
        humanCount: active.filter((x) => x.occupant.type === 'human' || x.occupant.type === 'reserved').length,
        botCount: active.filter((x) => x.occupant.type === 'bot').length,
      });
    }
    this.#busy = true;
    try {
      await withTimeout(this.view?.mount?.(this.module, this.#shown(), this.activeSeatIdx.map((i) => this.seats[i]), { look: this.look }), 20000, 'board intro');
    } catch (err) { console.error('[session] view mount failed', err); }
    this.#busy = false;
    if (this.phase === 'playing') this.#nextDecision();
  }

  // Fills open seats with randomly drawn entrants.
  #drawEntrants() {
    const pool = [...this.entrants.values()].filter((u) => this.#seatOf(u) === -1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const drawn = [];
    for (const seat of this.seats) {
      if (seat.occupant || pool.length === 0) continue;
      const user = pool.shift();
      seat.occupant = { type: 'human', user };
      drawn.push(`${user.name} (${seat.name})`);
    }
    if (drawn.length) this.say(`🎲 Drawn from ${this.entrants.size} entr${this.entrants.size === 1 ? 'y' : 'ies'}: ${drawn.join(' vs ')}!`);
    this.entrants.clear();
    this.#emitEntrants();
    this.#emitSeats();
  }

  stop() {
    if (this.phase === 'playing') {
      this.#cancelPrediction();
      this.say('Game stopped.');
      this.#alert('game_stopped', { durationSeconds: this.#elapsedSeconds() });
    }
    this.toMenu();
  }

  #teardownGame() {
    this.#token++;
    if (this.rulesShow) { this.rulesShow = null; this.#emitRules(); }
    this.#clearSideTimer();
    this.#sideQueue = [];
    if (this.sideVote) { this.sideVote = null; this.emit('sideVote', null); }
    this.ownSeat = null;
    this.#guessSpam.clear();
    this.#presentQueue = Promise.resolve();
    if (this.game) this.view?.unmount?.();
    this.game = null;
    this.decision = null;
    this.votes.clear();
  }

  #nextDecision() {
    if (this.phase !== 'playing') return;
    if (this.#sideQueue.length && !this.follower) return this.#drainSide();
    const d = this.game.decision();
    if (!d) return this.#finish();
    if (this.#checkSideVote()) return this.#drainSide(); // a due vote closed: apply it first
    this.decision = d;
    this.votes.clear();
    this.#gameAlerts({ decision: d });
    if (d.parallel) this.#runParallel(true);
    else this.#runDecision();
  }

  // The seat a decision belongs to (table decisions: chat), and who plays it.
  #decisionSeat(d) { return d?.seat == null ? CHAT_SEAT : this.seats[this.activeSeatIdx[d.seat]]; }
  #decisionOccupant(d) { return d?.seat == null ? CHAT_OCCUPANT : this.#decisionSeat(d)?.occupant; }

  // (Re)starts whatever waits on the current decision: bot think time, human timer or crowd vote.
  #runDecision() {
    const d = this.decision;
    const seat = this.#decisionSeat(d);
    const occ = this.#decisionOccupant(d);
    const token = ++this.#token;
    this.#clearTimer();
    const later = (ms, fn) => this.#setTimer(ms, () => token === this.#token && !this.#busy && fn());
    // Options can be listed but disabled (e.g. a full column), so numbers stay stable.
    // Hidden options (shortcuts like Jazzy Dice's !keep) don't count as choices on screen.
    const enabled = d.options.map((o, i) => (o.disabled || o.hidden ? -1 : i)).filter((i) => i !== -1);

    let waitMs;
    if (occ.type === 'bot') {
      waitMs = this.config.botDelayMs;
      later(waitMs, () => this.#apply(this.game.botChoice()));
    } else if (enabled.length === 1 && (d.kind !== 'roll' || this.config.autoRoll)) {
      waitMs = d.kind === 'roll' ? this.config.botDelayMs : this.config.autoSingleMoveMs;
      later(waitMs, () => this.#apply(enabled[0]));
    } else if (occ.type === 'crowd') {
      // a decision can ask for more time (e.g. reading a trivia question)
      waitMs = Math.max(this.config.voteSeconds, d.seconds ?? 0) * 1000;
      later(waitMs, () => this.#apply(this.#tally(d.options.length) ?? this.#timeoutChoice()));
    } else {
      waitMs = (d.seconds ?? this.config.turnSeconds) * 1000;
      later(waitMs, () => {
        occ.afk = (occ.afk ?? 0) + 1;
        if (occ.afk >= this.config.afkLimit) {
          this.say(`${occ.user.name} seems to be away — a bot takes over ${seat.name}.`);
          seat.occupant = { type: 'bot', replaced: occ.user.name };
          this.#emitSeats();
        }
        this.#apply(this.#timeoutChoice());
      });
    }
    this.decisionEndsAt = Date.now() + waitMs;
    this.#decisionStartedAt = Date.now();
    this.emit('decision', this.#payload(d, this.decisionEndsAt, waitMs / 1000));
    this.view?.decision?.(d, seat, this.#shown());
  }

  // What the HUD (and everything else listening to 'decision') gets for a decision.
  // d may be a per-seat decision of a simultaneous decision (d.parallel with d.seat set), the
  // public one (d.parallel, seat null), a table decision (seat null) or a normal one.
  #payload(d, endsAt, total) {
    if (d.parallel) {
      const at = (g) => this.seats[this.activeSeatIdx[g]];
      const waiting = new Set(d.waiting ?? d.seats);
      return {
        decision: d,
        seat: d.seat != null ? at(d.seat) : null,
        occupant: d.seat != null ? at(d.seat)?.occupant ?? null : null,
        parallel: { prompt: d.prompt ?? '', seats: (d.seats ?? []).map((g) => ({ g, seat: at(g), occupant: at(g)?.occupant ?? null, done: !waiting.has(g) })) },
        endsAt, total,
      };
    }
    return { decision: d, seat: this.#decisionSeat(d), occupant: this.#decisionOccupant(d), endsAt, total };
  }

  // ───────────── simultaneous decisions (decision.parallel) ─────────────
  // The game's decision() returns { parallel: true, id, seats: [g…], waiting: [g…], prompt, seconds }
  // and game.decisionFor(g) the steps of one seat (a normal decision with seat = g). Every
  // seat in `seats` answers through apply(index, { seat: g }); the round ends when the game's
  // decision() moves on (everyone done) or the shared timer runs out (game.timeUp()).

  // The decision this screen (or a given game seat) sees: its own steps while it takes part in a
  // simultaneous decision, otherwise the current decision.
  screenDecision(g = null) {
    const d = this.decision;
    if (!d?.parallel || g == null || !d.seats?.includes(g) || !this.game?.decisionFor) return d;
    return this.game.decisionFor(g) ?? d;
  }

  // Which game seat answers on this screen: the local player (phone, hot-seat players still to
  // answer first), or null on the stream overlay.
  #ownParallelSeat(d) {
    const mine = (d.seats ?? []).filter((g) => {
      const o = this.seats[this.activeSeatIdx[g]]?.occupant;
      if (o?.type !== 'human') return false;
      if (this.bridge.isLocal) return this.bridge.isLocal(o.user);
      return !!this.bridge.user?.id && o.user.id === this.bridge.user.id;
    });
    const waiting = new Set(d.waiting ?? d.seats);
    return mine.find((g) => waiting.has(g)) ?? mine[0] ?? null;
  }

  #runParallel(fresh) {
    const d = this.decision;
    if (!d?.parallel || this.phase !== 'playing') return;
    if (fresh) {
      const token = ++this.#token;
      this.#clearTimer();
      const waitMs = (d.seconds ?? this.config.turnSeconds) * 1000;
      this.decisionEndsAt = Date.now() + waitMs;
      this.#parallelTotal = waitMs / 1000;
      this.#decisionStartedAt = Date.now();
      this.#setTimer(waitMs, () => token === this.#token && this.#parallelTimeUp());
    }
    // Bots answer after a short, staggered think.
    const waiting = d.waiting ?? d.seats;
    let k = 0;
    for (const g of waiting) {
      if (this.seats[this.activeSeatIdx[g]]?.occupant?.type !== 'bot' || this.#botTimers.has(g)) continue;
      const id = d.id;
      const t = this.sched.setTimeout(() => {
        this.#botTimers.delete(g);
        const now = this.decision;
        if (!now?.parallel || now.id !== id || this.seats[this.activeSeatIdx[g]]?.occupant?.type !== 'bot') return;
        if (!(now.waiting ?? now.seats).includes(g)) return;
        this.#applyParallel(g, this.game.botChoice(g));
      }, (d.botDelayMs ?? this.config.botDelayMs) * (1 + k++ * 0.6)); // a game may pace its bots (e.g. word finds)
      this.#botTimers.set(g, t);
    }
    this.#emitParallel();
  }

  #emitParallel() {
    const d = this.decision;
    const g = this.#ownParallelSeat(d);
    this.ownSeat = g;
    const own = g != null ? (this.game.decisionFor?.(g) ?? null) : null;
    const shown = own ?? d;
    this.emit('decision', this.#payload(shown, this.decisionEndsAt, this.#parallelTotal));
    this.view?.decision?.(shown, own ? this.seats[this.activeSeatIdx[g]] : null, this.#shown());
  }

  #applyParallel(g, index) {
    const d = this.decision;
    if (this.phase !== 'playing' || !d?.parallel) return;
    const elapsedMs = Math.max(0, Date.now() - (this.#decisionStartedAt ?? Date.now()));
    const rngState = this.rng?.getState?.();
    this.#lanRecords = [];
    let result;
    try {
      result = this.game.apply(index, { seat: g, elapsedMs });
    } catch (err) {
      console.error('[session] game.apply failed', err);
      return;
    }
    if (this.lanHost && this.hidden) this.emit('lanHiddenUpdate', { events: result.events ?? [], log: result.log ?? [], seat: g });
    else if (this.lanHost) this.emit('lanApply', { index, seat: g, rngState, records: this.#lanRecords.splice(0), elapsedMs });
    this.#afterParallelMove(result, g);
  }

  // ───────────── free-text guesses (decision.freeText) ─────────────
  // While a simultaneous decision with `freeText` is open, every chat message that isn't a command
  // goes to game.guess(text, { seat, user, elapsedMs }) — no "!" needed (Glyph Hunt: type the word).
  // The game answers null (not a guess: ignored), { wrong: true } (counts towards the mute) or
  // { events, log } (accepted, the game changed). Wrong and ignored guesses must not change the game.
  #now() { return this.sched.now?.() ?? Date.now(); }

  #freeText(msg) {
    const d = this.decision;
    if (this.phase !== 'playing' || !d?.parallel || !d.freeText || typeof this.game?.guess !== 'function') return;
    if (!msg?.user?.id || this.blocks.has(msg.user)) return;
    const text = String(msg.text ?? '').trim();
    const maxLength = (typeof d.freeText === 'object' && d.freeText.maxLength) || 40;
    if (!text || text.length > maxLength) return; // a normal chat sentence, not a guess
    const now = this.#now();
    const spam = this.#guessSpam.get(msg.user.id);
    if (spam?.until > now) return;
    const g = this.#isTeams()
      ? this.activeSeatIdx.indexOf(this.#joinTeam(msg.user, null, { quiet: true })) // a first guess joins the smaller team
      : this.activeSeatIdx.findIndex((i) => this.seats[i]?.occupant?.type === 'human' && this.seats[i].occupant.user.id === msg.user.id);
    const user = { id: msg.user.id, login: msg.user.login ?? null, name: msg.user.name ?? msg.user.login ?? 'Viewer' };
    const elapsedMs = Math.max(0, Date.now() - (this.#decisionStartedAt ?? Date.now()));
    const rngState = this.rng?.getState?.();
    let result;
    try {
      result = this.game.guess(text, { seat: g >= 0 ? g : null, user, elapsedMs });
    } catch (err) {
      console.error('[session] game.guess failed', err);
      return;
    }
    if (!result) return;
    if (result.wrong) {
      const s = spam ?? { wrong: [], until: 0 };
      s.wrong = s.wrong.filter((t) => now - t < this.config.guessWindowMs);
      s.wrong.push(now);
      if (s.wrong.length >= this.config.guessWrongLimit) { s.wrong = []; s.until = now + this.config.guessMuteMs; }
      this.#guessSpam.set(msg.user.id, s);
      return;
    }
    if (g >= 0) this.seats[this.activeSeatIdx[g]].occupant.afk = 0;
    if (this.lanHost && this.hidden) this.emit('lanHiddenUpdate', { events: result.events ?? [], log: result.log ?? [], seat: g >= 0 ? g : null });
    else if (this.lanHost) this.emit('lanGuess', { text, seat: g >= 0 ? g : null, user, rngState, elapsedMs });
    this.#afterParallelMove(result, g >= 0 ? g : null);
  }

  #parallelTimeUp() {
    const d = this.decision;
    if (this.phase !== 'playing' || !d?.parallel) return;
    let result = { events: [], log: [] };
    try {
      if (this.game.timeUp) result = this.game.timeUp() ?? result;
      else {
        // No timeUp hook: every seat still deciding gets the bot's move until the round moves on.
        for (let guard = 0; guard < 200 && this.game.decision()?.parallel && this.game.decision().id === d.id; guard++) {
          const left = this.game.decision().waiting ?? [];
          if (!left.length) break;
          const r = this.game.apply(this.game.botChoice(left[0]), { seat: left[0] });
          result.events.push(...(r.events ?? []));
          result.log.push(...(r.log ?? []));
        }
      }
    } catch (err) { console.error('[session] time up failed', err); }
    if (this.lanHost && this.hidden) this.emit('lanHiddenUpdate', { events: result.events ?? [], log: result.log ?? [], seat: null });
    this.#afterParallelMove(result, null);
  }

  #afterParallelMove(result, g) {
    const d = this.decision;
    const seat = g != null ? this.seats[this.activeSeatIdx[g]] : null;
    for (const line of result.log ?? []) this.emit('log', { seat, text: line });
    this.#gameAlerts({ events: result.events ?? [], seat: g });
    this.emit('gameEvents', result.events ?? []);
    const shown = this.#shown();
    const events = result.events ?? [];
    this.#presentQueue = this.#presentQueue
      .then(() => withTimeout(this.view?.present?.(events, shown), 15000, 'move animation'))
      .catch((err) => console.error('[session] view present failed', err));
    const next = this.game.decision();
    if (next?.parallel && next.id === d.id) {
      this.decision = next;
      this.#runParallel(false);
      return;
    }
    // Everyone answered (or time ran out): finish the animations, then whatever comes next.
    this.#token++;
    this.#clearTimer();
    this.emit('decision', { ...this.#payload({ ...d, waiting: [] }, Date.now(), this.#parallelTotal), closed: true }); // "3/3 ready" in the HUD
    this.decision = null;
    this.ownSeat = null;
    this.emit('decision', null);
    this.#busy = true;
    const game = this.game;
    this.#presentQueue.then(() => {
      if (this.game !== game) return; // stopped meanwhile
      this.#busy = false;
      this.#nextDecision();
    });
  }

  // What happens when time runs out: the game may decide (e.g. a trivia answer counts as wrong),
  // otherwise the bot plays the move.
  #timeoutChoice() {
    return this.game.timeoutChoice?.() ?? this.game.botChoice();
  }

  #playerInput(user, cmd) {
    const d = this.decision;
    if (!d || this.#busy) return;
    // Which option a command means in decision `dec` (seat g: for game.command during simultaneous decisions).
    const resolve = (dec, g) => {
      let index = -1;
      if (cmd.kind === 'choose') {
        index = cmd.index - 1;
        if (dec.options[index]?.hidden) return -1; // hidden options are only reachable through game.command
      } else {
        // A game can map its own commands (with arguments) to an option, e.g. "!keep 135".
        index = this.game.command?.(cmd.alias, cmd.arg, g) ?? -1;
        if (index < 0) index = dec.options.findIndex((o) => o.alias === cmd.alias && !o.hidden);
      }
      return index < 0 || index >= dec.options.length || dec.options[index].disabled ? -1 : index;
    };

    if (d.parallel) {
      const g = this.activeSeatIdx.findIndex((i) => this.seats[i]?.occupant?.type === 'human' && this.seats[i].occupant.user.id === user.id);
      if (g === -1 || !d.seats.includes(g)) return;
      const mine = this.game.decisionFor?.(g);
      const index = mine ? resolve(mine, g) : -1;
      if (index < 0) return;
      this.seats[this.activeSeatIdx[g]].occupant.afk = 0;
      return this.#applyParallel(g, index);
    }

    const index = resolve(d, d.seat);
    if (index < 0) return;
    // Table decision (chat votes, nobody's seat): seated players may vote too, unless the game
    // says a pick isn't theirs to make (e.g. voting for their own answer).
    if (d.seat == null) {
      if (!d.crowd) return;
      const g = this.activeSeatIdx.findIndex((i) => this.seats[i]?.occupant?.type === 'human' && this.seats[i].occupant.user.id === user.id);
      if (g !== -1 && this.game.canVote?.(g, index) === false) return;
      return this.#castVote(user, index, d.options.length);
    }
    const occ = this.seats[this.activeSeatIdx[d.seat]].occupant;
    if (occ.type === 'human' && occ.user.id === user.id) {
      occ.afk = 0;
      this.#apply(index);
    } else if (occ.type === 'crowd' && this.#seatOf(user) === -1) {
      this.#castVote(user, index, d.options.length);
    }
  }

  #castVote(user, index, count) {
    if (index < 0 || index >= count) return;
    this.votes.set(user.id, index);
    const tally = new Array(count).fill(0);
    for (const v of this.votes.values()) tally[v]++;
    this.emit('votes', tally);
  }

  #tally(count) {
    if (this.votes.size === 0) return null;
    const tally = new Array(count).fill(0);
    for (const v of this.votes.values()) tally[v]++;
    const best = Math.max(...tally);
    // ties → random among the tied options
    const tied = tally.map((n, i) => (n === best ? i : -1)).filter((i) => i !== -1);
    return tied[Math.floor(Math.random() * tied.length)];
  }

  async #apply(index) {
    if (this.#busy || this.phase !== 'playing') return;
    // How long the decision took (chess clocks); sent to joined phones so they apply the same.
    const elapsedMs = Math.max(0, Date.now() - (this.#decisionStartedAt ?? Date.now()));
    this.#busy = true;
    this.#token++;
    this.#clearTimer();
    const d = this.decision;
    this.decision = null;
    this.emit('decision', null);
    let result;
    const rngState = this.rng?.getState?.();
    this.#lanRecords = [];
    try {
      result = this.game.apply(index, { elapsedMs });
      if (this.lanHost && this.hidden) this.emit('lanHiddenUpdate', { events: result.events ?? [], log: result.log ?? [], seat: d.seat });
      else if (this.lanHost) this.emit('lanApply', { index, rngState, records: this.#lanRecords.splice(0), elapsedMs });
    } catch (err) {
      // Rejected move: restore the turn so the game never stalls.
      console.error('[session] game.apply failed', err);
      this.#busy = false;
      this.decision = d;
      this.#runDecision();
      return;
    }
    const seat = this.#decisionSeat(d);
    for (const line of result.log ?? []) this.emit('log', { seat, text: line });
    // Auto-save at the start of every round (games mark it with a { type: 'round' } event).
    if ((result.events ?? []).some((e) => e?.type === 'round') && this.game.save && this.game.decision()) this.saveGame({ manual: false });
    this.#gameAlerts({ events: result.events ?? [], seat: d.seat });
    try {
      this.emit('gameEvents', result.events ?? []);
      await withTimeout(this.view?.present?.(result.events ?? [], this.#shown()), 15000, 'move animation');
    } catch (err) { console.error('[session] view present failed', err); }
    this.#busy = false;
    this.#nextDecision();
  }

  #finish() {
    const ranking = this.game.ranking(); // game seat indices, winner first
    const draw = this.game.isDraw?.() === true;
    const winner = this.seats[this.activeSeatIdx[ranking[0]]];
    // A game whose winner is a viewer rather than a seat (Glyph Hunt "everyone") names them itself.
    let label = null;
    if (!draw) { try { label = this.game.winnerLabel?.() || null; } catch { label = null; } }
    this.phase = 'over';
    this.emit('phase', this.phase);
    // Optional one-line result per player for the winning screen (e.g. final net worth).
    const results = typeof this.game.resultLine === 'function'
      ? ranking.map((g) => { try { return String(this.game.resultLine(g) ?? '') || null; } catch { return null; } })
      : null;
    this.emit('gameOver', { winner: draw ? null : label ? { ...winner, label } : winner, draw, ranking: ranking.map((g) => this.seats[this.activeSeatIdx[g]]), results });
    if (this.follower) return; // the host records stats and decides what comes next
    if (this.game.save && this.saves.remove(this.manifest.id)) this.emit('saves');
    this.#alert('game_ended', {
      result: draw ? 'draw' : 'win',
      winnerName: draw ? '' : label ?? this.#playerName(winner),
      winnerSeat: draw ? '' : winner.name,
      winnerIsBot: !draw && winner.occupant?.type === 'bot',
      ranking: ranking.map((g) => this.#playerName(this.seats[this.activeSeatIdx[g]])).join(', '),
      playerCount: ranking.length,
      durationSeconds: this.#elapsedSeconds(),
    });
    this.#recordStats(winner, draw);
    if (draw) {
      this.say(`🤝 ${this.manifest.name} ends in a draw!${this.prediction ? ' Prediction refunded.' : ''}`);
      this.#cancelPrediction();
    } else {
      this.say(`🏆 ${label ?? this.#seatLabel(winner)} wins ${this.manifest.name}!`);
      const investors = this.manifest.backing ? [...this.backing.values()].filter((b) => b.g === ranking[0]).map((b) => b.name) : [];
      if (investors.length) this.say(`💰 Top Investors: ${investors.slice(0, 10).join(', ')}${investors.length > 10 ? ` and ${investors.length - 10} more` : ''}`);
      this.emit('investors', investors);
      this.#resolvePrediction(ranking[0]);
    }
    const token = ++this.#token;
    this.#setTimer(this.config.overSeconds * 1000, () => {
      if (token !== this.#token) return;
      if (this.config.afterGame === 'menu') this.toMenu();
      else this.openLobby(this.manifest.id, this.mode?.id);
    });
  }

  // ───────────────────────────── side inputs ─────────────────────────────
  // Things that change a game outside its decisions: side votes (a chat vote that runs while play
  // goes on) and backer counts. They are applied through game.side(kind, payload) at a safe moment
  // (between moves), and sent to joined phones like a move ('lanSide' → followSide).

  #queueSide(kind, payload) {
    const last = this.#sideQueue.at(-1);
    if (kind === 'backers' && last?.[0] === 'backers') last[1] = payload; // only the newest counts matter
    else this.#sideQueue.push([kind, payload]);
  }

  async #drainSide() {
    if (this.#busy || this.phase !== 'playing' || !this.game) return;
    this.#busy = true;
    this.#token++;
    this.#clearTimer();
    this.decision = null;
    this.emit('decision', null);
    while (this.#sideQueue.length && this.phase === 'playing') {
      const [kind, payload] = this.#sideQueue.shift();
      if (typeof this.game.side !== 'function') continue;
      const rngState = this.rng?.getState?.();
      let result;
      try { result = this.game.side(kind, payload) ?? { events: [], log: [] }; } catch (err) { console.error('[session] game.side failed', err); continue; }
      if (this.lanHost && this.hidden) this.emit('lanHiddenUpdate', { events: result.events ?? [], log: result.log ?? [], seat: null });
      else if (this.lanHost) this.emit('lanSide', { kind, payload, rngState });
      for (const line of result.log ?? []) this.emit('log', { seat: CHAT_SEAT, text: line });
      if (!(result.events ?? []).length) continue;
      try {
        this.emit('gameEvents', result.events);
        await withTimeout(this.view?.present?.(result.events, this.#shown()), 15000, 'move animation');
      } catch (err) { console.error('[session] view present failed', err); }
    }
    this.#busy = false;
    this.#nextDecision();
  }

  // Opens the game's side vote when a new one appears (checked at every decision). A vote the game
  // marks `due` (its window is about to end, e.g. the round is ending) closes now with the votes
  // so far instead of waiting for the timer, so chat's votes always count. Returns true then.
  #checkSideVote() {
    if (this.follower || typeof this.game?.sideVote !== 'function') return false;
    const sv = this.game.sideVote();
    if (!sv) {
      if (this.sideVote) { this.#clearSideTimer(); this.sideVote = null; this.emit('sideVote', null); }
      return false;
    }
    if (this.sideVote?.id === sv.id) {
      if (!sv.due) return false;
      this.#clearSideTimer();
      this.#closeSideVote(sv.id, false);
      return true;
    }
    this.#clearSideTimer();
    const seconds = sv.seconds ?? this.config.voteSeconds;
    this.sideVote = {
      id: sv.id, prompt: sv.prompt ?? '', options: sv.options.map((o) => ({ label: o.label ?? '' })),
      fallback: sv.fallback ?? 0, seatedMayVote: !!sv.seatedMayVote,
      endsAt: Date.now() + seconds * 1000, total: seconds, votes: new Map(),
    };
    this.emit('sideVote', this.#sideVotePublic());
    this.say(`🗳️ ${this.sideVote.prompt} — vote with ${this.config.prefix}vote 1–${sv.options.length} (${seconds}s)`);
    const id = sv.id;
    this.#sideTimer = this.sched.setTimeout(() => this.#closeSideVote(id), seconds * 1000);
    return false;
  }

  #closeSideVote(id, drain = true) {
    this.#sideTimer = null;
    const sv = this.sideVote;
    if (!sv || sv.id !== id || this.phase !== 'playing') return;
    // Majority wins; ties go to the lowest number; no votes → the game's fallback.
    let index = sv.fallback;
    if (sv.votes.size) {
      const tally = this.#sideTallies(sv);
      index = tally.indexOf(Math.max(...tally));
    }
    this.sideVote = null;
    this.emit('sideVote', null);
    this.#queueSide('vote', { id, index });
    if (drain && !this.#busy && !this.decision?.parallel) this.#drainSide();
  }

  #castSideVote(user, index) {
    const sv = this.sideVote;
    if (!sv || index < 0 || index >= sv.options.length) return;
    if (!sv.seatedMayVote && this.#inGame(user)) return; // seated players never vote
    sv.votes.set(user.id, index);
    this.emit('sideVote', this.#sideVotePublic());
  }

  #sideTallies(sv) {
    const tally = new Array(sv.options.length).fill(0);
    for (const v of sv.votes.values()) tally[v]++;
    return tally;
  }

  #sideVotePublic() {
    const sv = this.sideVote;
    if (!sv) return null;
    const tally = this.#sideTallies(sv);
    return { id: sv.id, prompt: sv.prompt, endsAt: sv.endsAt, total: sv.total, options: sv.options.map((o, i) => ({ n: i + 1, label: o.label, votes: tally[i] })) };
  }

  #clearSideTimer() {
    if (this.#sideTimer != null) this.sched.clearTimeout(this.#sideTimer);
    this.#sideTimer = null;
  }

  #inGame(user) {
    const i = this.#seatOf(user);
    return i !== -1 && (this.phase !== 'playing' || this.#gameSeatIndex(i) !== -1);
  }

  // "!back <seat>": a viewer backs a player, once per game, and may switch once.
  #back(user, arg) {
    if (!this.manifest?.backing || this.follower || !this.game || this.#inGame(user)) return;
    const seat = this.#findSeat(arg);
    const g = seat ? this.#gameSeatIndex(this.seats.indexOf(seat)) : -1;
    if (g === -1 || (this.game.canBack && !this.game.canBack(g))) return;
    const cur = this.backing.get(user.id);
    if (cur?.g === g) return;
    if (cur?.switched) return this.emit('toast', `${user.name}: you already switched once this game.`);
    this.backing.set(user.id, { g, name: user.name, switched: !!cur });
    this.emit('toast', `💰 ${user.name} ${cur ? 'now backs' : 'backs'} ${this.#seatLabel(seat)}`);
    this.#emitBackers();
    this.#queueSide('backers', { counts: this.#backerCounts() });
  }

  #backerCounts() {
    const counts = (this.activeSeatIdx ?? []).map(() => 0);
    for (const b of this.backing.values()) if (b.g < counts.length) counts[b.g]++;
    return counts;
  }

  // [{ n: seat number, count }] for the HUD, dock and extension; null when the game has no backing.
  #backersBySeat() {
    if (!this.manifest?.backing || !this.game || !this.activeSeatIdx) return null;
    return this.#backerCounts().map((count, g) => ({ n: this.activeSeatIdx[g] + 1, count }));
  }

  #emitBackers() { this.emit('backers', this.#backersBySeat()); }

  // ───────────────────────────── hidden information ─────────────────────────────

  get hidden() { return this.manifest?.hidden === true; }
  // Games the Twitch extension doesn't offer (Twitch review: no casino-style games, 13+ on mobile):
  // manifest "extension": false, and adult-optional games while the streamer allows adult content.
  get offInExtension() {
    const m = this.manifest;
    if (!m || this.phase === 'menu') return false;
    return m.extension === false || (m.content === 'adult-optional' && this.config.content === 'adult');
  }
  // Secret cards per player (Hold 'em): each needs a private screen. "sharedView" games (Blackjack)
  // only hide the deck and the dealer's card — every view is the same, so chat players can play.
  // A mode can override it (S.H.I.T.: Classic has secret hands, Viewers Choice a shared row).
  get privateHands() { return this.hidden && (this.mode?.sharedView ?? this.manifest?.sharedView) !== true; }

  // Game seat played on this screen (the local player), or null = public view.
  get perspective() {
    const me = this.bridge.user?.id;
    if (!me || !this.activeSeatIdx) return null;
    const g = this.activeSeatIdx.findIndex((i) => this.seats[i]?.occupant?.user?.id === me);
    return g >= 0 ? g : null;
  }

  // What the renderer gets: the game itself, or for hidden games only this screen's view.
  #shown() {
    if (!this.hidden || !this.game) return this.game;
    if (this.follower) return this.game; // already a view (followHiddenStart)
    const game = this.game;
    const perspective = this.perspective;
    return { hidden: true, state: game.viewFor(perspective), viewFor: () => game.viewFor(perspective), decision: () => game.decision() };
  }

  // ───────────────────────────── streamer dock ─────────────────────────────

  // Everything the streamer dock shows (see ui/dock-link.js), as plain data. This is the
  // streamer's private screen: for hidden games it carries `viewFor(streamer's seat)` — the
  // streamer's own cards, never anyone else's.
  // Public one-line status per seat (game.seatStatus(g), e.g. a player's cash), or null.
  seatStatuses() {
    const none = this.seats.map(() => null);
    if (typeof this.game?.seatStatus !== 'function' || !this.activeSeatIdx || (this.phase !== 'playing' && this.phase !== 'over')) return none;
    return this.seats.map((_, i) => {
      const g = this.activeSeatIdx.indexOf(i);
      if (g === -1) return null;
      try { return String(this.game.seatStatus(g) ?? '') || null; } catch { return null; }
    });
  }

  // ── looks (manifest "looks"): how this screen draws the current game ──
  get look() { return this.looks.get(this.manifest); }

  // !bg look <id> (no id: the next look). Only this screen changes: the overlay from chat or the
  // dock, a phone from its own button. Returns the look id, or null.
  setLook(id) {
    const looks = this.manifest?.looks;
    if (!Array.isArray(looks) || looks.length < 2) return null;
    const next = id ?? looks[(looks.findIndex((l) => l.id === this.look) + 1) % looks.length].id;
    const look = this.looks.set(this.manifest, next);
    if (!look) return null;
    this.emit('look', look.id);
    this.view?.setLook?.(look.id);
    return look.id;
  }

  dockState() {
    const m = this.manifest;
    const statuses = this.seatStatuses();
    const seats = this.seats.map((s, i) => {
      const o = s.occupant;
      return {
        status: statuses[i],
        n: i + 1, id: s.id, name: s.name,
        type: o?.type ?? null,
        label: o ? this.#seatLabel(s) : null,
        user: o?.user ? { login: o.user.login ?? null, name: o.user.name, pending: !!o.user.pending } : null,
        host: !!(o?.host || o?.type === 'reserved'),
        members: o?.type === 'crowd' && this.#isTeams() ? this.teamSizes()[i] ?? 0 : null,
        active: this.phase === 'playing' || this.phase === 'over' ? this.#gameSeatIndex(i) !== -1 : true,
      };
    });
    const state = {
      prefix: this.config.prefix,
      phase: this.phase,
      game: m ? { id: m.id, name: m.name, hidden: this.hidden, privateHands: this.privateHands, min: m.players.min, max: m.players.max } : null,
      mode: this.mode ? { id: this.mode.id, name: this.mode.name, everyone: this.mode.everyone === true, teams: this.#isTeams() } : null,
      modes: (m?.modes ?? []).map((x) => ({ id: x.id, name: x.name })),
      // The game's lobby chips (lobbyInfo); chips with a `cmd` become buttons in the dock.
      lobbyChips: this.phase === 'lobby' ? this.#lobbyChips() : [],
      games: this.registry.list.map((x) => ({ id: x.id, name: x.name, playable: this.registry.isPlayable(x, this.bridge.capabilities) })),
      seats: this.phase === 'menu' ? [] : seats,
      botFillTo: this.botFillTo ?? null,
      entrants: [...this.entrants.values()].map((u) => u.name),
      blocked: this.blocks.list().map((e) => ({ name: e.name, login: e.login })),
      sideVote: this.#sideVotePublic(),
      backers: this.#backersBySeat(),
      // the game's looks (manifest "looks", e.g. Neon Chess pieces): the dock shows a switch
      looks: (m?.looks?.length ?? 0) > 1 ? m.looks.map((l) => ({ id: l.id, name: l.name })) : [],
      look: this.look,
      saves: this.follower ? [] : this.saves.list().map((x) => ({ gameId: x.gameId, gameName: x.gameName, label: x.label ?? '', ago: ago(x.savedAt) })),
      canSave: this.phase === 'playing' && !this.follower && !this.lanHost && typeof this.game?.save === 'function',
      resuming: this.phase === 'lobby' && !!this.resume,
      // rules presenter (lobby only): the dock shows Rules, or Previous / Next / Close while open
      rules: this.phase === 'lobby' ? this.rulesState() : null,
      // seat number the streamer sits in (or null)
      streamerSeat: (this.seats.findIndex((x) => x.occupant?.type === 'human' && (x.occupant.host || x.occupant.user.isBroadcaster || !!this.bridge.isStreamer?.(x.occupant.user))) + 1) || null,
      turn: null,
      mine: null,
    };
    if (this.phase !== 'playing' || !this.game) return state;
    const d = this.decision;
    if (d?.parallel) {
      state.turn = { seat: null, label: 'Everyone', prompt: d.prompt ?? null, endsAt: this.decisionEndsAt ?? null };
    } else if (d?.seat == null && d) {
      state.turn = { seat: null, label: 'Chat', prompt: d.prompt ?? null, endsAt: this.decisionEndsAt ?? null };
    } else if (d) {
      const seat = this.seats[this.activeSeatIdx[d.seat]];
      state.turn = { seat: this.activeSeatIdx[d.seat] + 1, label: this.#seatLabel(seat), prompt: d.prompt ?? null, endsAt: this.decisionEndsAt ?? null };
    }
    const g = this.activeSeatIdx.findIndex((i) => {
      const o = this.seats[i].occupant;
      return o?.type === 'human' && (o.host || o.user.isBroadcaster || !!this.bridge.isStreamer?.(o.user));
    });
    if (g === -1) return state;
    const view = this.hidden ? this.game.viewFor(g) : null;
    const md = this.screenDecision(g); // its own steps during a simultaneous decision
    state.mine = {
      seat: this.activeSeatIdx[g] + 1,
      name: this.seats[this.activeSeatIdx[g]].name,
      private: view ? (this.module.privateSummary?.(view) ?? null) : null,
      // The streamer's move buttons (same numbers as in chat).
      options: md?.seat === g && !this.#busy
        ? md.options.map((o, i) => ({ n: i + 1, label: o.label ?? String(i + 1), disabled: !!o.disabled })).filter((o, i) => !md.options[i].hidden)
        : null,
    };
    return state;
  }

  // What one viewer's controller (the Twitch extension) shows, as plain data: the public table
  // plus — for this viewer only — their seat, their private part in secret-card games
  // (privateSummary of their own view) and their move buttons, or the vote buttons while chat
  // (a crowd seat) is to move. Never anyone else's cards.
  controllerState(user) {
    // A game the extension doesn't offer: no name, table, cards or buttons, just "played in chat".
    if (this.offInExtension) {
      return {
        prefix: this.config.prefix, phase: this.phase, game: null, mode: null, seats: [], botFillTo: null, entrants: 0,
        turn: null, lobbyEndsAt: null, seat: null, entered: false, me: null, vote: null, result: null, draw: false,
        sideVote: null, backing: null, unavailable: true,
      };
    }
    const pub = this.dockState();
    const state = {
      prefix: pub.prefix, phase: pub.phase, game: pub.game, mode: pub.mode,
      seats: pub.seats.map(({ n, id, name, type, label, host, active, status }) => ({ n, id, name, type, label, host, active, status })),
      botFillTo: pub.botFillTo, entrants: pub.entrants.length, turn: pub.turn,
      lobbyEndsAt: this.phase === 'lobby' ? this.lobbyEndsAt ?? null : null,
      seat: null, entered: this.entrants.has(user.id), me: null, vote: null, result: null,
      draw: this.phase === 'lobby' ? this.#isDraw() : false,
      sideVote: null, backing: null,
    };
    const at = this.seats.findIndex((x) => x.occupant?.user?.id === user.id);
    if (at !== -1) state.seat = at + 1;
    if (this.phase === 'over' && this.game) {
      const ranking = this.game.ranking?.() ?? [];
      const draw = this.game.isDraw?.() === true;
      state.result = {
        draw,
        ranking: ranking.map((g) => ({ n: this.activeSeatIdx[g] + 1, label: this.#seatLabel(this.seats[this.activeSeatIdx[g]]) })),
      };
    }
    if (this.phase !== 'playing' || !this.game) return state;
    const d = this.decision;
    const g = this.activeSeatIdx.findIndex((i) => this.seats[i].occupant?.user?.id === user.id);
    const sv = this.#sideVotePublic();
    if (sv && (g === -1 || this.sideVote.seatedMayVote)) state.sideVote = { ...sv, mine: this.sideVote.votes.has(user.id) ? this.sideVote.votes.get(user.id) + 1 : null };
    if (this.manifest?.backing && g === -1) {
      const mine = this.backing.get(user.id);
      state.backing = { seats: this.#backersBySeat(), mine: mine ? this.activeSeatIdx[mine.g] + 1 : null, canSwitch: !mine || !mine.switched };
    }
    const buttons = (dec) => dec.options.map((o, i) => ({ n: i + 1, label: o.label ?? String(i + 1), disabled: !!o.disabled, hidden: !!o.hidden }))
      .filter((o) => !o.hidden).map(({ hidden, ...o }) => o);
    if (g !== -1) {
      const view = this.hidden ? this.game.viewFor(g) : null;
      const md = this.screenDecision(g); // its own steps during a simultaneous decision
      state.me = {
        seat: this.activeSeatIdx[g] + 1,
        name: this.seats[this.activeSeatIdx[g]].name,
        private: view ? (this.module.privateSummary?.(view) ?? null) : null,
        options: md?.seat === g && !this.#busy ? buttons(md) : null,
        prompt: md?.seat === g ? md.prompt ?? null : null,
      };
    }
    // Chat's turn (crowd seat): everyone who isn't seated may vote. Table decisions (chat votes,
    // nobody's seat): seated players may vote too.
    const tableVote = d && !d.parallel && d.seat == null && d.crowd;
    if (d && !this.#busy && (tableVote || (!d.parallel && d.seat != null && this.seats[this.activeSeatIdx[d.seat]]?.occupant?.type === 'crowd' && g === -1))) {
      const counts = new Array(d.options.length).fill(0);
      for (const v of this.votes.values()) if (v >= 0 && v < counts.length) counts[v]++;
      state.vote = { options: buttons(d).map((o) => ({ ...o, votes: counts[o.n - 1] })), mine: this.votes.has(user.id) ? this.votes.get(user.id) + 1 : null, prompt: d.prompt ?? null };
    }
    return state;
  }

  // ───────────────────────────── follower (joined phone) ─────────────────────────────
  // Each returns a promise; net/lan.js runs them strictly one after another.

  followMenu() {
    this.#clearTimer();
    this.#teardownGame();
    this.gameVote = null;
    if (this.phase !== 'menu') { this.phase = 'menu'; this.emit('phase', this.phase); }
  }

  async #followGame(gameId, modeId) {
    const manifest = this.registry.get(gameId);
    if (!manifest) throw new Error(`Unknown game "${gameId}" — is this app up to date?`);
    if (this.manifest?.id !== gameId || !this.module) {
      this.manifest = manifest;
      this.module = await this.registry.load(gameId);
    }
    this.mode = (manifest.modes ?? []).find((m) => m.id === modeId) ?? null;
  }

  async followLobby({ gameId, modeId, seats, botFillTo, teams = {} }) {
    if (this.phase === 'playing' || this.phase === 'over') this.#teardownGame();
    await this.#followGame(gameId, modeId);
    this.seats = seats;
    // Team modes: who is on which team (the host decides; kept for the game that follows).
    this.#teams = new Map(Object.entries(teams ?? {}).map(([id, seat]) => [id, { seat, user: { id } }]));
    this.botFillTo = botFillTo ?? 0;
    if (this.phase !== 'lobby') { this.phase = 'lobby'; this.emit('phase', this.phase); }
    this.#emitSeats();
  }

  async followStart({ gameId, modeId, rngState, rules, activeSeatIdx, seats, ctxSpec, records = [] }) {
    this.#teardownGame();
    await this.#followGame(gameId, modeId);
    this.seats = seats;
    this.activeSeatIdx = activeSeatIdx;
    this.rules = rules;
    this.rng = createRng();
    this.rng.setState(rngState);
    this.#lanRecords = [...records];
    const ctx = this.module.lan?.clientCtx?.(ctxSpec, () => this.#lanRecords.shift()) ?? null;
    this.game = this.module.createGame({ seats: activeSeatIdx.map((i) => seats[i].id), rng: this.rng, rules, ctx });
    this.phase = 'playing';
    this.emit('phase', this.phase);
    this.#emitSeats();
    this.#busy = true;
    try {
      await withTimeout(this.view?.mount?.(this.module, this.game, activeSeatIdx.map((i) => seats[i]), { look: this.look }), 20000, 'board intro');
    } catch (err) { console.error('[session] view mount failed', err); }
    this.#busy = false;
  }

  // The host started waiting for a decision (ms: time left on the host's clock).
  followDecision({ ms, total, decision = null }) {
    if (this.phase !== 'playing' || !this.game) return;
    const d = this.hidden ? decision : this.game.decision(); // hidden games: the host sends it
    if (!d) return;
    this.decision = d;
    if (this.hidden) this.game.current = d;
    const payload = this.#payload(d, Date.now() + Math.max(0, ms), total);
    this.ownSeat = d.parallel ? d.seat ?? null : null;
    this.emit('decision', payload);
    this.view?.decision?.(d, payload.seat, this.#shown());
  }

  // Hidden game on a joined phone: there is no game logic here, only the view the host sends.
  async followHiddenStart({ gameId, modeId, rules, activeSeatIdx, seats, view }) {
    this.#teardownGame();
    await this.#followGame(gameId, modeId);
    this.seats = seats;
    this.activeSeatIdx = activeSeatIdx;
    this.rules = rules;
    const stub = { hidden: true, state: view, current: null };
    stub.viewFor = () => stub.state;
    stub.decision = () => stub.current;
    this.game = stub;
    this.phase = 'playing';
    this.emit('phase', this.phase);
    this.#emitSeats();
    this.#busy = true;
    try {
      await withTimeout(this.view?.mount?.(this.module, this.game, activeSeatIdx.map((i) => seats[i]), { look: this.look }), 20000, 'board intro');
    } catch (err) { console.error('[session] view mount failed', err); }
    this.#busy = false;
  }

  async followHiddenUpdate({ view, events = [], log = [], seat: g }) {
    if (this.phase !== 'playing' || !this.game?.hidden) return;
    this.game.state = view;
    this.game.current = null;
    this.decision = null;
    this.emit('decision', null);
    const seat = g == null ? null : this.seats[this.activeSeatIdx[g]];
    for (const line of log) this.emit('log', { seat, text: line });
    this.#busy = true;
    try {
      this.emit('gameEvents', events);
      await withTimeout(this.view?.present?.(events, this.game), 15000, 'move animation');
    } catch (err) { console.error('[session] view present failed', err); }
    this.#busy = false;
  }

  // The host's game ended (ranking: seat ids, winner first).
  followHiddenOver({ ranking = [], draw = false }) {
    if (this.phase !== 'playing') return;
    const seatsById = new Map(this.seats.map((s) => [s.id, s]));
    const order = ranking.map((id) => seatsById.get(id)).filter(Boolean);
    this.phase = 'over';
    this.emit('phase', this.phase);
    this.emit('gameOver', { winner: draw ? null : order[0] ?? null, draw, ranking: order });
  }

  // The host applied option `index`. Throws if this copy of the game has drifted apart.
  // A side input the host applied (a side vote result, backer counts): same call, same RNG.
  async followSide({ kind, payload, rngState }) {
    if (this.phase !== 'playing' || !this.game) return;
    if (rngState != null) this.rng.setState(rngState);
    const result = this.game.side?.(kind, payload) ?? { events: [], log: [] };
    for (const line of result.log ?? []) this.emit('log', { seat: CHAT_SEAT, text: line });
    this.#busy = true;
    try {
      this.emit('gameEvents', result.events ?? []);
      await withTimeout(this.view?.present?.(result.events ?? [], this.#shown()), 15000, 'move animation');
    } catch (err) { console.error('[session] view present failed', err); }
    this.#busy = false;
    if (!this.game.decision()) this.#finish();
  }

  async followApply({ index, seat: g = null, rngState, records = [], elapsedMs = 0 }) {
    if (this.phase !== 'playing' || !this.game) return;
    const d = this.game.decision();
    if (!d) throw new Error('out of sync: no decision here');
    if (rngState != null) this.rng.setState(rngState);
    this.#lanRecords.push(...records);
    this.decision = null;
    this.emit('decision', null);
    const result = this.game.apply(index, g != null ? { elapsedMs, seat: g } : { elapsedMs });
    const seat = g != null ? this.seats[this.activeSeatIdx[g]] : this.#decisionSeat(d);
    for (const line of result.log ?? []) this.emit('log', { seat, text: line });
    this.#busy = true;
    try {
      this.emit('gameEvents', result.events ?? []);
      await withTimeout(this.view?.present?.(result.events ?? [], this.#shown()), 15000, 'move animation');
    } catch (err) { console.error('[session] view present failed', err); }
    this.#busy = false;
    if (!this.game.decision()) this.#finish();
  }

  // A free-text guess the host accepted (decision.freeText): replayed with the same arguments.
  // The decision stays open; the host sends the next one when the round moves on.
  async followGuess({ text, seat: g = null, user, rngState, elapsedMs = 0 }) {
    if (this.phase !== 'playing' || !this.game) return;
    if (rngState != null) this.rng.setState(rngState);
    const result = this.game.guess(text, { seat: g, user, elapsedMs });
    if (!result || result.wrong) throw new Error('out of sync: the host accepted a guess this copy refuses');
    const seat = g != null ? this.seats[this.activeSeatIdx[g]] : null;
    for (const line of result.log ?? []) this.emit('log', { seat, text: line });
    this.#busy = true;
    try {
      this.emit('gameEvents', result.events ?? []);
      await withTimeout(this.view?.present?.(result.events ?? [], this.#shown()), 15000, 'move animation');
    } catch (err) { console.error('[session] view present failed', err); }
    this.#busy = false;
    if (!this.game.decision()) this.#finish();
  }

  // Seats changed during a game (someone left and a bot took over).
  followSeats(seats) {
    this.seats = seats;
    this.#emitSeats();
  }

  // ───────────────────────────── stats ─────────────────────────────

  // ───────────────────────────── save and continue ─────────────────────────────

  // "!bg save" (manual) and the automatic save at the start of every round. One slot per game.
  saveGame({ manual = false } = {}) {
    if (this.follower) return null;
    const p = this.config.prefix;
    if (this.phase !== 'playing' || !this.game) return manual ? (this.say('No game is running.'), null) : null;
    if (typeof this.game.save !== 'function') return manual ? (this.say(`${this.manifest.name} can't be saved yet.`), null) : null;
    if (this.lanHost) return manual ? (this.say('WiFi games can\'t be saved.'), null) : null;
    let save;
    try {
      save = {
        v: SAVE_VERSION,
        gameId: this.manifest.id,
        gameName: this.manifest.name,
        gameVersion: this.manifest.version ?? null,
        modeId: this.mode?.id ?? null,
        label: this.game.saveLabel?.() ?? '',
        rules: this.rules,
        rngSeed: this.rng.seed,
        rngState: this.rng.getState(),
        game: JSON.parse(JSON.stringify(this.game.save())),
        activeSeatIdx: [...this.activeSeatIdx],
        seats: this.activeSeatIdx.map((i) => {
          const o = this.seats[i].occupant;
          const user = o?.type === 'human' ? { id: o.user.id, login: o.user.login ?? null, name: o.user.name } : null;
          return { idx: i, type: o?.type === 'human' || o?.type === 'crowd' ? o.type : 'bot', user };
        }),
        savedAt: Date.now(),
      };
      this.saves.put(save);
    } catch (err) {
      console.error('[session] save failed', err);
      if (manual) this.say('Saving failed.');
      return null;
    }
    this.emit('saves');
    if (manual) this.say(`💾 Saved ${save.gameName}${save.label ? ` (${save.label})` : ''}. Continue later with ${p}bg resume ${save.gameId}.`);
    return save;
  }

  // "!bg resume" lists the saves; "!bg resume <game>" opens its resume lobby.
  resumeCommand(arg) {
    if (this.follower) return;
    const p = this.config.prefix;
    const list = this.saves.list();
    const key = String(arg ?? '').trim().toLowerCase();
    if (!key) {
      if (!list.length) return this.say('No saved games.');
      return this.say(`Saved games: ${list.map((x) => `${x.gameName} (${x.label ? `${x.label}, ` : ''}${ago(x.savedAt)}) → ${p}bg resume ${x.gameId}`).join(' · ')}`);
    }
    const save = this.saves.get(key) ?? list.find((x) => x.gameName.toLowerCase() === key);
    if (!save) return this.say(`No saved game for "${arg}". Type ${p}bg resume to see them.`);
    if (this.phase === 'playing') return this.say(`Stop the current game first (${p}bg stop).`);
    if (this.lanHost) return this.say('Saved games can\'t be continued over WiFi.');
    if (!this.registry.get(save.gameId)) return this.say(`${save.gameName} isn't installed any more.`);
    return this.openLobby(save.gameId, save.modeId, null, { resume: save });
  }

  // "!bg open" in a resume lobby: seats still waiting for their original player are open to anyone.
  openSavedSeats() {
    const opened = this.seats.filter((s) => s.occupant?.type === 'saved');
    if (!opened.length) return this.say('No saved seats are waiting.');
    for (const s of opened) s.occupant = null;
    this.say(`Open for anyone: ${opened.map((s) => s.name).join(', ')} — type ${this.config.prefix}join.`);
    this.#emitSeats();
  }

  // Seats of a resume lobby from a save; false if the save no longer fits this game.
  #seatsFromSave(save) {
    const ok = save.activeSeatIdx.length >= this.manifest.players.min
      && save.seats.every((x) => x.idx >= 0 && x.idx < this.seats.length);
    if (!ok) { this.say(`That ${this.manifest.name} save doesn't fit this version of the game.`); return false; }
    this.resume = save;
    this.seats.forEach((seat, i) => { seat.occupant = this.#savedOccupant(i) ?? { type: 'closed' }; });
    return true;
  }

  // What a seat holds in the resume lobby before anyone claims it (null: not a resume lobby seat).
  #savedOccupant(i) {
    const x = this.resume?.seats.find((y) => y.idx === i);
    if (!x) return null;
    if (x.type === 'human' && x.user) return { type: 'saved', user: { ...x.user } };
    return x.type === 'crowd' ? { type: 'crowd' } : { type: 'bot' };
  }

  #recordStats(winnerSeat, draw) {
    if (!this.stats) return;
    // Team modes: everyone on a team played; everyone on the winning team won.
    if (this.#isTeams()) {
      const members = [...this.#teams.values()].filter((t) => !this.blocks.has(t.user));
      if (!members.length) return;
      const winnerIds = draw ? [] : members.filter((t) => this.seats[t.seat] === winnerSeat).map((t) => t.user.id);
      this.stats.record({ gameId: this.manifest.id, players: members.map((t) => t.user), winnerIds, draw });
      this.emit('stats', this.statsView());
      return;
    }
    // Games where viewers play without seats report who took part and who won (game.viewerResults).
    let viewers = null;
    try { viewers = this.game?.viewerResults?.() ?? null; } catch { viewers = null; }
    if (viewers) {
      const players = (viewers.players ?? []).filter((u) => u?.id && !this.blocks.has(u));
      if (!players.length) return;
      const winnerId = draw ? null : viewers.winnerId ?? null;
      this.stats.record({ gameId: this.manifest.id, players, winnerId, draw });
      this.emit('stats', this.statsView());
      return;
    }
    if (!this.participants?.length) return;
    const o = winnerSeat?.occupant;
    // A player who left was replaced by a bot: the win goes to nobody.
    const winnerId = !draw && o?.type === 'human' ? o.user.id : null;
    this.stats.record({ gameId: this.manifest.id, players: this.participants, winnerId, draw });
    if (winnerId) {
      const s = this.stats.data.players[winnerId];
      if (s?.streak >= 2) this.say(`🔥 ${s.name} is on a ${s.streak}-win streak!`);
    }
    this.emit('stats', this.statsView());
  }

  // What the game select screen shows: all pages + the current one.
  statsView() {
    if (!this.stats) return null;
    const pages = this.stats.pages(this.registry.list);
    this.statsIndex = Math.min(this.statsIndex, pages.length - 1);
    return { pages, index: this.statsIndex };
  }

  // !bgstats → next page (game select screen); !bgstats <game|overall|streak> → that page;
  // !bgstats me → your own numbers in chat.
  #statsCommand(user, arg) {
    if (!this.stats) return;
    if (arg === 'me') {
      return this.say(this.stats.summary(user.id, this.registry.list) ?? `${user.name}: no finished games yet. Play one!`);
    }
    if (this.phase !== 'menu') return;
    const now = Date.now();
    if (now - this.statsTurnedAt < this.config.statsCooldownMs) return; // a flood of !bgstats only turns once
    this.statsTurnedAt = now;
    const pages = this.stats.pages(this.registry.list);
    const jump = arg ? pages.findIndex((p) => p.id === arg) : -1;
    this.statsIndex = jump >= 0 ? jump : (this.statsIndex + 1) % pages.length;
    this.emit('stats', { pages, index: this.statsIndex });
  }

  // !bg stats reset confirm | !bg stats reset <game> confirm
  #statsAdmin(arg) {
    if (!this.stats) return;
    const words = (arg ?? '').split(/\s+/).filter(Boolean);
    if (words[0] !== 'reset') return this.say(`Stats: ${this.config.prefix}bgstats (next page), ${this.config.prefix}bgstats me, ${this.config.prefix}bg stats reset [game] confirm`);
    const confirmed = words.at(-1) === 'confirm';
    const gameId = words.length >= 2 && words[1] !== 'confirm' ? words[1] : null;
    if (gameId && !this.registry.get(gameId)) return this.say(`Unknown game "${gameId}".`);
    const what = gameId ? `the ${this.registry.get(gameId).name} leaderboard` : 'ALL viewer stats';
    if (!confirmed) return this.say(`This deletes ${what}. Type ${this.config.prefix}bg stats reset ${gameId ? `${gameId} ` : ''}confirm to do it.`);
    this.stats.reset(gameId);
    this.statsIndex = 0;
    this.say(`Deleted ${what}.`);
    this.emit('stats', this.statsView());
  }

  // ───────────────────────────── predictions ─────────────────────────────

  #openPrediction(humans) {
    if (!this.config.predictions || !this.bridge.capabilities.predictions || humans < 2) return;
    const seats = this.activeSeatIdx.map((i) => this.seats[i]);
    if (seats.length < 2 || seats.length > 10) return;
    const outcomes = seats.map((s) => this.#seatLabel(s).slice(0, 25));
    this.prediction = { open: true };
    this.bridge.prediction
      .create(`Who wins ${this.manifest.name}?`.slice(0, 45), outcomes, Math.max(30, this.config.predictionSeconds))
      .catch((err) => { console.warn('[session] prediction create failed', err); this.prediction = null; });
  }

  #resolvePrediction(gameSeat) {
    if (!this.prediction) return;
    this.prediction = null;
    this.bridge.prediction.resolve(gameSeat).catch((err) => console.warn('[session] prediction resolve failed', err));
  }

  #cancelPrediction() {
    if (!this.prediction) return;
    this.prediction = null;
    this.bridge.prediction.cancel().catch((err) => console.warn('[session] prediction cancel failed', err));
  }

  // ───────────────────────────── helpers ─────────────────────────────

  // ───────────────────────────── alerts (Lumia Stream, Streamer.bot) ─────────────────────────────

  // One alert = a key ('game_started') + flat variables for chat messages and automations.
  // Always public information: never a hidden card. Followers (joined phones) never send.
  #alert(key, vars = {}) {
    if (this.follower) return;
    const m = this.manifest;
    const all = { game: m?.id ?? '', gameName: m?.name ?? '', mode: this.mode?.id ?? '', modeName: this.mode?.name ?? '', ...vars };
    for (const [k, v] of Object.entries(all)) {
      if (v == null) all[k] = '';
      else if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') all[k] = String(v);
    }
    const alert = { key, vars: all };
    this.emit('alert', alert);
    const sinks = [this.bridge.alert ? (k, v) => this.bridge.alert(k, v) : null, ...this.alertSinks];
    for (const fn of sinks) {
      if (!fn) continue;
      try { fn(key, all)?.catch?.((err) => console.warn('[session] alert failed', err?.message ?? err)); } catch (err) { console.warn('[session] alert failed', err); }
    }
  }

  // Game-specific alerts: optional module hook alerts({ events | decision }, api) → [{ key, vars }].
  #gameAlerts(item) {
    const hook = this.module?.alerts;
    if (!hook || this.follower || !this.game) return;
    const at = (g) => this.seats[this.activeSeatIdx[g]];
    let list = [];
    try {
      list = hook(item, { name: (g) => this.#playerName(at(g)), seat: (g) => at(g)?.name ?? '', game: this.hidden ? null : this.game,
        view: () => (this.hidden ? this.game.viewFor?.(null) ?? null : null) }) ?? []; // view(): the public view of a hidden game
    } catch (err) { console.warn('[session] game alerts failed', err); }
    for (const a of list) if (a?.key) this.#alert(a.key, a.vars);
  }

  // A plain name for chat messages: the viewer's name, "Streamer", "Chat" or "Bot".
  #playerName(seat) {
    const o = seat?.occupant;
    if (o?.type === 'human' || o?.type === 'saved') return o.user.name;
    if (o?.type === 'reserved') return 'Streamer';
    if (o?.type === 'crowd') return this.#isTeams() ? `Team ${seat.name}` : 'Chat';
    return 'Bot';
  }

  #seatedCount() { return this.seats.filter((s) => s.occupant && !['bot', 'saved', 'closed'].includes(s.occupant.type)).length; }
  #elapsedSeconds() { return this.#startedAt ? Math.round((Date.now() - this.#startedAt) / 1000) : 0; }

  #seatLabel(seat) {
    const o = seat.occupant;
    if (o?.type === 'human') return `${o.user.name} (${seat.name})`;
    if (o?.type === 'saved') return `${o.user.name}? (${seat.name})`;
    if (o?.type === 'closed') return `— (${seat.name})`;
    if (o?.type === 'reserved') return `Streamer (${seat.name})`;
    if (o?.type === 'crowd') return this.#isTeams() ? `Team ${seat.name}` : `Chat (${seat.name})`;
    return `Bot (${seat.name})`;
  }

  #seatOf(user) {
    return this.seats.findIndex((s) => s.occupant?.type === 'human' && s.occupant.user.id === user.id);
  }

  #gameSeatIndex(seatIdx) {
    return this.activeSeatIdx?.indexOf(seatIdx) ?? -1;
  }

  #emitEntrants() {
    this.emit('entrants', [...this.entrants.values()]);
  }

  #emitSeats() {
    this.emit('seats', this.seats.map((s) => ({ ...s, label: s.occupant ? this.#seatLabel(s) : null })));
  }

  #setTimer(ms, fn) {
    this.#clearTimer();
    this.#timer = this.sched.setTimeout(fn, ms);
  }

  #clearTimer() {
    if (this.#timer != null) this.sched.clearTimeout(this.#timer);
    this.#timer = null;
    for (const r of this.#reminders) this.sched.clearTimeout(r);
    this.#reminders = [];
    for (const t of this.#botTimers.values()) this.sched.clearTimeout(t);
    this.#botTimers.clear();
  }
}
