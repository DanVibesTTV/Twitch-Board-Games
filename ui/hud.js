// DOM HUD over the 3D canvas: game browser, lobby, seats, turn/timer, move list, log, toasts.
// Listens to Session events only — never touches game logic.
// Touch mode (the phone app): anything with data-cmd is tappable and sends that command
// ("|" separates several), exactly as if it was typed in chat. data-play = the lobby's Play button
// (seats everyone playing on this screen, then starts); data-here = "players on this screen" chips.

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Hud {
  constructor(root, { session, bridge, registry, prefix = '!', touch = null, lan = null, setup = null }) {
    this.s = session;
    this.touch = touch; // { send(text), play(), setSeatsHere(n), editNames() } or null
    this.lan = lan;     // ui/lan-ui.js (same-WiFi play) or null
    this.setup = setup; // ui/setup.js (⚙️ Setup on the game select screen) or null
    this.bridge = bridge;
    this.registry = registry;
    this.p = prefix;
    root.innerHTML = '';
    this.root = root;

    this.side = el('aside', 'hud-side');
    this.header = el('header', 'card hud-header');
    this.main = el('section', 'card hud-main');
    this.seatsBox = el('section', 'card hud-seats');
    this.sideVoteBox = el('section', 'card hud-sidevote'); // a chat vote running alongside play
    this.logBox = el('section', 'card hud-log');
    this.statsBox = el('section', 'card hud-stats');
    this.side.append(this.header, this.seatsBox, this.sideVoteBox, this.main, this.logBox, this.statsBox);
    this.menu = el('section', 'hud-menu');
    this.toasts = el('div', 'hud-toasts');
    this.banner = el('div', 'hud-banner');
    this.questionBox = el('section', 'hud-question');
    this.lobbyStage = el('section', 'hud-lobby');
    this.rollButton = el('button', 'hud-roll'); // touch: big floating Roll button over the board
    root.append(this.side, this.menu, this.lobbyStage, this.questionBox, this.toasts, this.banner, this.rollButton);
    if (touch) {
      root.addEventListener('click', (e) => {
        if (e.target.closest?.('[data-rules]')) { this.#openRulesHere(); return; }
        if (e.target.closest?.('[data-look]')) { this.s.setLook(); return; } // this screen only, no chat
        const lanAct = e.target.closest?.('[data-lan]');
        if (lanAct) { this.lan?.action(lanAct.dataset.lan, lanAct); return; }
        const playBtn = e.target.closest?.('[data-play]');
        if (playBtn) { if (!playBtn.classList.contains('disabled')) touch.play?.(); return; }
        const here = e.target.closest?.('[data-here]')?.dataset.here;
        if (here === 'names') { touch.editNames?.(); return; }
        if (here != null) { touch.setSeatsHere?.(Number(here)); this.refresh(); return; }
        const target = e.target.closest?.('[data-cmd]');
        if (!target || target.classList.contains('disabled')) return;
        for (const cmd of target.dataset.cmd.split('|')) touch.send(cmd.trim());
      });
      this.#carouselInput();
    }

    this.seats = [];
    this.entrants = [];
    this.secondsPerCard = 7; // carousel speed: each card takes this long to pass
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (this.s.phase === 'menu') this.#fitCarousel(); else this.#fit(); }, 200);
    });
    this.logLines = [];
    this.status = { state: 'connecting', detail: '' };

    session.on('phase', (p) => this.#phase(p));
    session.on('seats', (seats) => { this.seats = seats; this.#renderSeats(); if (session.phase === 'lobby') this.#renderLobby(this.lobbyTimer); });
    session.on('lobbyTimer', (t) => { this.lobbyTimer = t; this.#renderLobby(t); });
    session.on('entrants', (list) => { this.entrants = list; if (session.phase === 'lobby') this.#renderLobby(this.lobbyTimer); });
    session.on('phase', (p) => { if (p !== 'lobby') { clearTimeout(this.lobbyStageTimer); this.prevSeatIds = null; this.lobbyStageKey = null; } });
    session.on('decision', (d) => this.#renderDecision(d));
    session.on('votes', (tally) => this.#renderVotes(tally));
    session.on('sideVote', (v) => this.#renderSideVote(v));
    session.on('backers', (b) => { this.backers = b; this.#renderSeats(); });
    // Seat statuses (e.g. each player's cash) change with moves: refresh once the move is shown.
    session.on('decision', () => this.#renderSeats());
    session.on('phase', () => this.#renderSeats());
    session.on('log', ({ seat, text }) => this.#log(text, seat?.color));
    session.on('toast', (t) => this.#toast(t));
    session.on('gameVote', (v) => this.#renderMenu(v));
    session.on('gameOver', (o) => this.#gameOver(o));
    session.on('stats', (v) => this.#renderStats(v));
    session.on('gameEvents', (events) => this.#onGameEvents(events));
    session.on('lobbyInfo', () => this.#renderLobbyInfo());
    session.on('rules', (r) => this.#renderRules(r));
    session.on('look', () => this.#renderHeader());
    bridge.on('status', (st) => { this.status = st; this.#renderHeader(); });
    // e.g. the streamer dock opened: hidden-information games become playable
    bridge.on('capabilities', () => { if (this.s.phase === 'menu') this.#renderMenu(this.menuVote); });

    this.#phase(session.phase);
  }

  // Re-draws what depends on outside state (same-WiFi status changes).
  refresh() {
    this.#renderHeader();
    if (this.s.phase === 'menu' && !this.menuVote) this.#renderMenu(null);
    if (this.s.phase === 'lobby') this.#renderLobby(this.lobbyTimer);
  }

  // Is this seat played on this phone? (In a WiFi game several phones show the same seats; in table
  // mode several players share this screen.)
  #mine(occupant) {
    if (occupant?.type !== 'human') return false;
    if (this.bridge.isLocal) return this.bridge.isLocal(occupant.user);
    return !this.bridge.user || occupant.user?.id === this.bridge.user.id;
  }

  // More than one player on this screen (hot-seat): turns say whose they are.
  get #shared() { return (this.bridge.players?.length ?? 1) > 1 && !this.s.follower; }

  #phase(phase) {
    this.root.dataset.phase = phase;
    if (phase !== 'lobby' && (this.presenter || this.localRules)) { this.localRules = null; this.#closeRules(); }
    if (phase !== 'playing') this.#renderRollButton(null);
    this.banner.classList.remove('show');
    delete this.banner.dataset.cmd;
    this.#hideQuestion();
    clearInterval(this.lobbyInfoTimer);
    if (phase === 'lobby') this.lobbyInfoTimer = setInterval(() => this.#renderLobbyInfo(), 1500);
    this.#renderHeader();
    if (phase === 'menu') {
      this.#renderMenu(null);
      this.#renderStats(this.s.statsView());
      this.logLines = [];
      this.#renderLog();
    }
    if (phase === 'lobby') { this.lobbyTimer = null; this.#renderLobby(null); }
    if (phase === 'playing') { this.lastLocalTurn = null; this.main.innerHTML = '<div class="muted">Setting up the board…</div>'; }
  }

  #renderHeader() {
    const m = this.s.manifest;
    const st = this.status;
    this.header.innerHTML = `
      ${this.touch && this.s.follower ? '<button class="hud-back" data-lan="leave" aria-label="Leave the game">✕</button>'
        : this.touch && this.s.phase !== 'menu' ? '<button class="hud-back" data-cmd="!bg stop" aria-label="Back to game select">✕</button>' : ''}
      <div class="title">${esc(this.s.phase === 'menu' || !m ? 'Board Games' : m.name)}</div>
      ${this.#lookButton()}
      <div class="conn conn-${esc(st.state)}" title="${esc(st.detail)}"><i></i>${esc(st.detail || st.state)}</div>`;
  }

  // The game's look on this screen (manifest "looks", e.g. Neon Chess pieces): phones and
  // tablets get a button that switches to the next look, just here.
  #lookButton() {
    const looks = this.s.manifest?.looks;
    if (!this.touch || this.s.phase === 'menu' || !Array.isArray(looks) || looks.length < 2) return '';
    const now = looks.find((l) => l.id === this.s.look) ?? looks[0];
    return `<button class="hud-look" data-look aria-label="Switch the look: ${esc(now.name)}" title="Switch the look">${esc(this.s.manifest.lookIcon ?? '♟')} ${esc(now.name)}</button>`;
  }

  // ── rules presenter ──
  // The Session decides which page is on screen (!bg rules, !next, !previous, !close; the dock
  // sends the same). A phone that joined someone else's game opens it just for itself.
  #renderRules(r) {
    if (this.localRules) return;
    if (!r?.open) return this.#closeRules();
    this.#showRules({ gameId: r.gameId, gameName: r.gameName, rules: r.rules ?? {}, page: r.page },
      (a) => this.touch?.send(`${this.p}bg rules ${a}`));
  }

  #openRulesHere() {
    if (!this.s.follower) { this.touch?.send(`${this.p}bg rules`); return; }
    const m = this.s.manifest;
    if (!m) return;
    this.localRules = { page: 0 };
    const rules = { ...(m.defaultRules ?? {}), ...(this.s.mode?.rules ?? {}) };
    const act = (a) => {
      if (a === 'close') { this.localRules = null; this.#closeRules(); return; }
      const page = Math.max(0, (this.localRules?.page ?? 0) + (a === 'next' ? 1 : -1));
      this.localRules.page = Math.min(page, (this.presenter?.pages ?? 1) - 1);
      this.presenter?.show(this.localRules.page);
    };
    this.#showRules({ gameId: m.id, gameName: m.name, rules, page: 0 }, act);
  }

  async #showRules({ gameId, gameName, rules, page }, onAction) {
    const key = `${gameId}|${JSON.stringify(rules)}`;
    this.rulesAction = onAction;
    if (this.presenter && this.presenterKey === key) { this.presenter.show(page); return; }
    this.#closeRules();
    const token = (this.rulesToken = (this.rulesToken ?? 0) + 1);
    const { createPresenter } = await import('../showcase/presenter.js');
    const pres = await createPresenter(this.root, {
      gameId, gameName, rules,
      controls: !!this.touch,
      hint: this.touch ? '' : `${this.p}next · ${this.p}previous · ${this.p}close`,
      onAction: (a) => this.rulesAction?.(a),
    });
    if (token !== this.rulesToken) { pres?.destroy(); return; } // closed or replaced meanwhile
    if (!pres) return;
    this.presenter = pres;
    this.presenterKey = key;
    pres.show(this.localRules?.page ?? page);
  }

  #closeRules() {
    this.rulesToken = (this.rulesToken ?? 0) + 1;
    this.presenter?.destroy();
    this.presenter = null;
    this.presenterKey = null;
  }

  #renderMenu(vote) {
    this.menuVote = vote;
    this.menu.innerHTML = '';
    const caps = this.bridge.capabilities;
    const follower = this.s.follower;
    const head = el('div', 'menu-head', vote
      ? `<h1>Vote for the next game</h1><p>Type <b>${this.p}1</b>, <b>${this.p}2</b> … in chat</p>${this.#timerBar(vote.endsAt, vote.total)}`
      : follower ? `<h1>${this.lan?.stream ? 'Stream' : 'WiFi game'}</h1><p>${this.lan?.waitingText ?? ''}</p>`
      : this.touch ? `<h1>Pick a game</h1><p>${this.s.lanHost ? 'Tap a game — everyone connected plays' : 'Tap a game to play against bots'}</p><div class="menu-buttons">${this.lan?.menuHtml() ?? ''}${this.setup?.buttonHtml() ?? ''}</div>`
      : `<h1>Pick a game</h1><p>Streamer/mods: <b>${this.p}bg play &lt;game&gt;</b> or <b>${this.p}bg vote</b></p>`);
    // One row of cards; once they don't fit it becomes an endless right-to-left carousel.
    const carousel = el('div', 'menu-carousel');
    const grid = el('div', 'menu-track');
    carousel.append(grid);
    const list = vote ? vote.options : this.registry.list;
    list.forEach((m, i) => {
      const ok = this.registry.isPlayable(m, caps);
      const card = el('article', `game-card${ok ? '' : ' disabled'}`);
      if (this.touch && ok && !vote && !follower) card.dataset.cmd = `${this.p}bg play ${m.id}`;
      card.innerHTML = `
        ${vote ? `<div class="vote-num">${this.p}${i + 1}<span class="vote-count" data-i="${i}">0</span></div>` : ''}
        <div class="thumb">${m.thumbnailUrl ? `<img src="${esc(m.thumbnailUrl)}" alt="">` : ''}</div>
        <div class="info">
          <h2>${esc(m.name)}</h2>
          <p>${esc(m.tagline ?? '')}</p>
          <div class="meta">${m.players.min === m.players.max ? `${m.players.min} players` : `${m.players.min}–${m.players.max} players`}${m.durationMinutes ? ` · ${m.durationMinutes[0]}–${m.durationMinutes[1]} min` : ''}</div>
          ${m.modes?.length ? `<div class="modes">${m.modes.map((md) => `<span title="${esc(md.description ?? '')}">${esc(md.name)}</span>`).join('')}</div>` : ''}
          ${!ok ? `<div class="needs">Needs: ${esc(this.registry.missing(m, caps).join(', '))}</div>` : this.touch ? '' : `<code>${this.p}bg play ${esc(m.id)}</code>`}
        </div>`;
      grid.append(card);
    });
    this.menu.append(head, carousel);
    requestAnimationFrame(() => this.#fitCarousel());
  }

  // Game select row with a mouse or keyboard (desktop app, itch.io demo, a browser): hold the
  // mouse button and drag sideways, turn the wheel, or press ← → / A D (one card per press).
  // Fingers keep the native swipe. A drag doesn't count as a click on the card it started on.
  #carouselInput() {
    const row = () => (this.s.phase === 'menu' ? this.menu.querySelector('.menu-carousel') : null);
    let drag = null; // { x, left, moved }
    this.menu.addEventListener('pointerdown', (e) => {
      const c = e.target.closest?.('.menu-carousel');
      if (!c || e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { c, x: e.clientX, left: c.scrollLeft, moved: false, id: e.pointerId };
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 6) return;
      if (!drag.moved) { drag.moved = true; drag.c.classList.add('dragging'); }
      drag.c.scrollLeft = drag.left - dx;
      e.preventDefault();
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { c, moved } = drag;
      drag = null;
      if (!moved) return;
      c.classList.remove('dragging');
      // The click that ends a drag must not start the game under the mouse.
      // (The click comes right after pointerup; if there is none, e.g. released outside the
      // window, the blocker is gone a moment later and the next real click works.)
      const block = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', block, { capture: true }), 50);
    };
    // The cards' pictures would start the browser's own image drag, which cancels ours.
    this.menu.addEventListener('dragstart', (e) => { if (e.target.closest?.('.menu-carousel')) e.preventDefault(); });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    this.menu.addEventListener('wheel', (e) => {
      const c = e.target.closest?.('.menu-carousel');
      if (!c || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // trackpads scroll sideways by themselves
      c.scrollBy({ left: e.deltaY, behavior: 'auto' });
      e.preventDefault();
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1, a: -1, A: -1, d: 1, D: 1 }[e.key];
      if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.lan-modal.show, .rp')) return; // a dialog or the rules are open
      const c = row();
      if (!c) return;
      const card = c.querySelector('.game-card');
      const step = card ? card.getBoundingClientRect().width + parseFloat(getComputedStyle(card).marginRight || 0) : c.clientWidth * 0.8;
      c.scrollBy({ left: dir * step, behavior: 'smooth' });
      e.preventDefault();
    });
  }

  // Scroll only when the cards overflow. The cards are duplicated once, so moving the track
  // by exactly half its width loops seamlessly. Re-checked on resize.
  #fitCarousel() {
    const carousel = this.menu.querySelector('.menu-carousel');
    const track = carousel?.querySelector('.menu-track');
    if (!track || this.touch) return; // touch: the row scrolls with a swipe instead
    track.querySelectorAll('.clone').forEach((c) => c.remove());
    carousel.classList.remove('scrolling');
    const cards = [...track.children];
    if (track.scrollWidth <= carousel.clientWidth + 1 || cards.length < 2) return;
    for (const card of cards) {
      const clone = card.cloneNode(true);
      clone.classList.add('clone');
      clone.setAttribute('aria-hidden', 'true');
      track.append(clone);
    }
    carousel.style.setProperty('--dur', `${cards.length * this.secondsPerCard}s`);
    carousel.classList.add('scrolling');
  }

  // Leaderboard on the game select screen; !bgstats turns the page.
  #renderStats(view) {
    if (!view) { this.statsBox.style.display = 'none'; return; }
    this.statsBox.style.display = '';
    if (this.touch) this.statsBox.dataset.cmd = `${this.p}bgstats`;
    const { pages, index } = view;
    const page = pages[index] ?? pages[0];
    const medals = ['🥇', '🥈', '🥉'];
    const rows = page.rows.length
      ? page.rows.map((r, i) => `
        <li><span class="rank">${medals[i] ?? i + 1}</span><span class="name">${esc(r.name)}</span>
          <span class="value">${r.value}<small> ${esc(page.unit)}</small></span><span class="detail">${esc(r.detail)}</span></li>`).join('')
      : '<li class="empty">No results yet. Win a game to get on the board!</li>';
    this.statsBox.innerHTML = `
      <div class="stats-head">
        <div class="stats-title">${esc(page.title)}</div>
        <div class="dots">${pages.map((_, i) => `<i class="${i === index ? 'on' : ''}"></i>`).join('')}</div>
      </div>
      <ol class="board" key="${esc(page.id)}">${rows}</ol>
      <div class="stats-hint">${this.touch ? 'Tap for the next page' : `<b>${this.p}bgstats</b> next page · <b>${this.p}bgstats me</b> your stats`}</div>`;
  }

  #renderSeats() {
    const d = this.currentDecision;
    const ids = new Set(this.seats.map((s) => s.occupant?.user?.id ?? s.occupant?.type).filter(Boolean));
    const fresh = (s) => this.s.phase === 'lobby' && this.prevSeatIds && s.occupant?.user && !this.prevSeatIds.has(s.occupant.user.id);
    const statuses = this.s.seatStatuses?.() ?? [];
    // Everyone plays (mode.everyone): only the chat seat — there is nothing to join.
    const shownSeats = this.s.mode?.everyone ? this.seats.filter((s) => s.occupant) : this.seats;
    // Team modes (mode.teams): each chat seat is a team; show how many joined it.
    const teamMode = this.s.mode?.everyone && Array.isArray(this.s.mode?.teams);
    const sizes = teamMode ? this.s.teamSizes?.() ?? {} : {};
    const teamSize = (s) => sizes[this.s.seats.findIndex((x) => x.id === s.id)] ?? 0;
    this.seatsBox.innerHTML = shownSeats.map((s) => {
      const o = s.occupant;
      const draw = this.s.mode?.entry === 'draw' && this.s.phase === 'lobby';
      const who = !o ? `<span class="muted">${this.touch ? 'open' : draw ? '🎲 drawn at random' : `${this.p}join ${esc(s.id)}`}</span>`
        : o.type === 'reserved' ? `⭐ Streamer <span class="muted">· type ${this.p}join</span>`
        : o.type === 'saved' ? `⏸ ${esc(o.user.name)} <span class="muted">· ${this.p}join to come back</span>`
        : o.type === 'closed' ? '<span class="muted">not in this save</span>'
        : o.type === 'human' ? `${o.host ? '⭐ ' : ''}${esc(o.user.name)}`
        : o.type === 'crowd' ? (teamMode ? `👥 ${teamSize(s)}${this.s.phase === 'lobby' ? ` <span class="muted">· ${this.p}join ${esc(s.id)}</span>` : ` <span class="muted">player${teamSize(s) === 1 ? '' : 's'}</span>`}` : this.s.mode?.everyone ? '👥 Everyone in chat' : '👥 Chat vote')
        : `🤖 Bot${o.replaced ? ` <span class="muted">(for ${esc(o.replaced)})</span>` : ''}`;
      // simultaneous decisions: everyone still deciding glows
      const deciding = d?.parallel ? d.parallel.seats.some((x) => !x.done && x.seat?.id === s.id) : d?.seat?.id === s.id;
      const active = (deciding ? ' active' : '') + (fresh(s) ? ' joined' : '');
      const backed = this.s.phase === 'playing' ? this.backers?.find((b) => b.n === this.seats.indexOf(s) + 1)?.count : 0;
      const backers = backed ? `<span class="backers" title="Backers (!back ${esc(s.id)})">💰${backed}</span>` : '';
      const st = statuses[this.seats.indexOf(s)];
      const status = st ? `<span class="status">${esc(st)}</span>` : '';
      const extras = backers || status ? `<span class="extras">${backers}${status}</span>` : '';
      return `<div class="seat${active}" style="--c:${esc(s.color)}"><span class="chip"></span><span class="seat-name">${esc(s.name)}</span><span class="who">${who}</span>${extras}</div>`;
    }).join('');
    this.prevSeatIds = ids;
  }

  #renderLobby(t) {
    if (this.s.phase !== 'lobby') return;
    const m = this.s.manifest;
    const mode = this.s.mode;
    const draw = mode?.entry === 'draw';
    const openSeat = this.seats.find((x) => !x.occupant) ?? m.seats[0];
    const recent = this.entrants.slice(-6).map((u) => esc(u.name)).join(', ');
    if (this.touch) {
      this.main.innerHTML = `<p>${this.s.follower ? this.lan?.waitingText ?? '' : 'Choose the options on the left, then tap <b>Play</b>.'}</p>
        <p class="muted">${m.players.min === m.players.max ? `${m.players.min} players` : `${m.players.min}–${m.players.max} players`} · empty seats become bots</p>
        <div class="lobby-info"></div>`;
      this.#renderLobbyInfo();
      this.#renderLobbyStage(t);
      return;
    }
    this.main.innerHTML = `
      ${draw
        ? `<p>Type <b>${this.p}join</b> to enter. <span class="entrants"><b>${this.entrants.length}</b> entered${recent ? `: ${this.entrants.length > 6 ? '… ' : ''}${recent}` : ''}</span></p>`
        : this.s.privateHands && this.phoneJoin ? `<p>📱 Join on your phone: ${this.#phoneWay()}</p>`
        : mode?.everyone && Array.isArray(mode.teams) ? `<p>Pick a team: <b>${this.p}join ${esc(mode.teams[0])}</b> or <b>${this.p}join ${esc(mode.teams[1])}</b> — or just start typing words.</p>`
        : mode?.everyone ? '<p>Everyone in chat plays — no <b>!join</b> needed.</p>'
        : `<p>Type <b>${this.p}join</b> or <b>${this.p}join ${esc(openSeat.id)}</b> to pick a color.</p>`}
      <p class="muted">${m.players.min === m.players.max ? `${m.players.min} players` : `${m.players.min}–${m.players.max} players`}${this.s.botFillTo ? ` · empty seats become bots` : ''}${m.modes?.length > 1 ? ` · mods: ${this.p}bg mode ${m.modes.map((x) => x.id).join('|')}` : ''}</p>
      ${t ? `<div class="label">Starting in</div>${this.#timerBar(t.endsAt, t.total, true)}` : '<div class="muted">Countdown starts with the first player.</div>'}
      <div class="lobby-info"></div>`;
    this.#renderLobbyInfo();
    this.#renderLobbyStage(t);
  }

  // The "?" that opens a game's rules presenter (phones/tablets). It always sits at the right of
  // the game's title in the lobby card, never in the side header (it would cover the version).
  #helpButton() {
    if (!this.touch || this.s.phase !== 'lobby' || typeof this.s.module?.rulebook !== 'function') return '';
    return '<button class="hud-help" data-rules="open" aria-label="How to play" title="How to play">?</button>';
  }

  // Big "how to play" panel over the empty board area while the lobby is open.
  #renderLobbyStage(t) {
    const m = this.s.manifest;
    const mode = this.s.mode;
    const draw = mode?.entry === 'draw';
    const steps = mode?.howTo ?? m.howTo ?? [];
    const modCmds = (m.commands ?? []).filter((c) => c.cmd.startsWith(`${this.p}bg`) || c.cmd.startsWith('!bg'));
    const playerCmds = (m.commands ?? []).filter((c) => !modCmds.includes(c));
    const taken = this.seats.filter((s) => s.occupant && !['reserved', 'saved', 'closed'].includes(s.occupant.type)).length;
    const count = mode?.everyone && Array.isArray(mode.teams) ? `${Object.values(this.s.teamSizes?.() ?? {}).reduce((a, b) => a + b, 0)} on teams so far`
      : mode?.everyone ? 'just type the words you find' : draw ? `<b>${this.entrants.length}</b> entered` : `<b>${taken}</b>/${m.players.max} seats taken`;
    const key = `${m.id}:${mode?.id ?? ''}`;
    const enter = this.lobbyStageKey !== key; // animate only when the panel first appears
    this.lobbyStageKey = key;
    this.lobbyStage.innerHTML = `
      <div class="ls-card${enter ? ' enter' : ''}">
        <div class="ls-head">
          ${m.thumbnailUrl ? `<img src="${esc(m.thumbnailUrl)}" alt="">` : ''}
          <div>
            <div class="ls-name">${esc(m.name)}</div>
            ${mode ? `<span class="mode-tag">${esc(mode.name)}</span>` : ''}
            ${mode?.description ? `<div class="ls-desc">${esc(mode.description)}</div>` : m.tagline ? `<div class="ls-desc">${esc(m.tagline)}</div>` : ''}
          </div>
          ${this.#helpButton()}
        </div>
        ${steps.length ? `<h3>How to play</h3><ol class="ls-steps">${steps.map((s) => `<li><span>${highlightCommands(esc(s))}</span></li>`).join('')}</ol>` : ''}
        ${playerCmds.length && !steps.length ? `<div class="ls-cmds">${playerCmds.map((c) => `<span><b>${esc(c.cmd)}</b> ${esc(c.help)}</span>`).join('')}</div>` : ''}
        ${this.touch ? this.#touchLobbyControls() : `<div class="ls-cta">
          <div class="ls-join">${this.#joinCall(draw)}<div class="ls-count-label">${count}</div></div>
          <div class="ls-countdown">${t ? `<div class="ls-secs" data-ends="${t.endsAt}">${Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000))}</div><div class="ls-sub">seconds</div>` : '<div class="ls-wait">Waiting for the first player…</div>'}</div>
        </div>`}
        ${modCmds.length && !this.touch ? `<div class="ls-mods">Mods: ${modCmds.map((c) => `<b>${esc(c.cmd)}</b> ${esc(c.help.replace(/^mods:\s*/, ''))}`).join(' · ')}</div>` : ''}
      </div>`;
    this.#tickLobbyStage();
  }

  // Where phones join: the short link (opens the web app or works in the Android app's browser
  // too), or the Android app's Join a stream when the session server address isn't known.
  #phoneWay() {
    return this.phoneLink ? `<b>${esc(this.phoneLink)}</b>` : `<b>Stream Board Games</b> app → Join a stream → <b>${esc(this.phoneJoin)}</b>`;
  }

  // "Type !join to play" — plus the phone app when the streamer has phone players on
  // (ui/stream-host.js sets phoneJoin). Secret-card games can only be joined from a phone.
  #joinCall(draw) {
    const phone = this.phoneJoin ? this.#phoneWay() : '';
    if (this.s.privateHands && phone) return `📱 Play on your phone<div class="ls-phone">${phone}</div>`;
    if (this.s.mode?.everyone && Array.isArray(this.s.mode.teams)) return `Pick a team: <b>${this.p}join ${esc(this.s.mode.teams[0])}</b> or <b>${this.p}join ${esc(this.s.mode.teams[1])}</b>`;
    if (this.s.mode?.everyone) return 'Everyone in chat plays — <b>no !join needed</b>';
    const chat = `Type <b>${this.p}join</b> ${draw ? 'to enter the draw' : 'to play'}`;
    return phone ? `${chat}<div class="ls-phone">📱 or on your phone: ${phone}</div>` : chat;
  }

  // Team modes on a phone / tablet: pick a side (same as !join cyan); your team is highlighted.
  #teamRow() {
    const teams = this.s.mode?.everyone && Array.isArray(this.s.mode.teams) ? this.s.mode.teams : null;
    if (!teams) return '';
    const me = this.s.teamOf?.(this.bridge.user?.id);
    const sizes = this.s.teamSizes?.() ?? {};
    const btn = (id) => {
      const i = this.s.seats.findIndex((x) => x.id === id);
      const seat = this.s.seats[i];
      if (!seat) return '';
      return `<button class="ls-chip ls-team${me?.seat === i ? ' on' : ''}" style="--c:${esc(seat.color)}" data-cmd="${esc(`${this.p}join ${id}`)}">${esc(seat.name)} · ${sizes[i] ?? 0}</button>`;
    };
    return `<div class="ls-row"><span class="ls-row-label">${me ? 'Your team' : 'Pick a team'}</span>${teams.map(btn).join('')}</div>`;
  }

  // Touch lobby: mode and player-count chips plus a big Play button (join + start right away).
  // Modes that need chat (a crowd seat) or only draw viewers at random are left out on a phone.
  #touchLobbyControls() {
    if (this.s.follower && this.lan?.stream) {
      // A viewer's phone in a stream: take a seat or give it up, like !join / !leave in chat.
      const seated = this.seats.some((x) => x.occupant?.type === 'human' && x.occupant.user?.id === this.bridge.user?.id);
      const c = this.lan.client;
      // Random-draw lobbies: joining enters the draw — say so, instead of a Join button that seems to do nothing.
      const action = seated ? `<button class="ls-chip" data-cmd="${this.p}leave">Leave my seat</button>`
        : c?.entered ? `<div class="ls-drawn">🎟️ You're in the draw · ${c.entrants.length} entered<br><small>Players are picked at random when the game starts.</small></div>
          <button class="ls-chip" data-cmd="${this.p}leave">Leave the draw</button>`
        : `<button class="ls-play" data-cmd="${this.p}join">${c?.draw ? '🎟️ Enter the draw' : '▶ Join the game'}</button>`;
      return `<div class="ls-touch"><div class="ls-waiting">${this.lan.waitingText ?? ''}</div>${action}</div>`;
    }
    if (this.s.follower) return `<div class="ls-touch">${this.#teamRow()}<div class="ls-waiting">⏳ ${this.lan?.waitingText ?? ''}</div></div>`;
    const m = this.s.manifest;
    const modes = (m.modes ?? []).filter((md) => !Object.values(md.seats ?? {}).includes('crowd') && !(md.entry === 'draw' && !Object.values(md.seats ?? {}).includes('host')));
    const chip = (label, cmd, on) => `<button class="ls-chip${on ? ' on' : ''}" data-cmd="${esc(cmd)}">${esc(label)}</button>`;
    const modeRow = modes.length > 1
      ? `<div class="ls-row"><span class="ls-row-label">Mode</span>${modes.map((md) => chip(md.name, `${this.p}bg mode ${md.id}`, md.id === this.s.mode?.id)).join('')}</div>`
      : '';
    // Players on this screen (hot-seat). Hosting: "Table only" = the board for everyone, players on phones.
    const here = this.bridge.seatsHere ?? 1;
    const hosting = this.s.lanHost;
    const maxHere = this.s.privateHands ? 1 : Math.min(this.bridge.maxSeatsHere ?? 1, m.players.max);
    const phones = hosting ? (this.lan?.host?.players.length ?? 0) : 0;
    const hereChip = (n, label) => `<button class="ls-chip${n === here ? ' on' : ''}" data-here="${n}">${esc(label)}</button>`;
    const hereOpts = [];
    if (hosting) hereOpts.push(hereChip(0, 'Table only'));
    for (let n = 1; n <= maxHere; n++) hereOpts.push(hereChip(n, String(n)));
    const hereRow = this.touch?.setSeatsHere && this.bridge.setSeatsHere && hereOpts.length > 1 && !this.s.mode?.everyone
      ? `<div class="ls-row"><span class="ls-row-label">${hosting ? 'On this screen' : 'Players here'}</span>${hereOpts.join('')}${here > 1 ? '<button class="ls-chip" data-here="names">✏️ Names</button>' : ''}</div>`
      : '';
    const note = this.s.privateHands && this.bridge.setSeatsHere
      ? `<div class="ls-note">🃏 Secret cards: ${hosting ? 'players on phones get their own cards; this screen shows the table' : 'to play with friends, host a WiFi game and let them join with their phones'}.</div>` : '';
    // Seats can't be fewer than the people playing (here + phones).
    const humans = Math.min(m.players.max, Math.min(here, maxHere) + phones);
    const min = Math.max(2, m.players.min, humans);
    const counts = [];
    for (let n = min; n <= m.players.max; n++) counts.push(n);
    const fill = Math.max(min, this.s.botFillTo ?? min);
    const playersRow = counts.length > 1
      ? `<div class="ls-row"><span class="ls-row-label">Players</span>${counts.map((n) => chip(String(n), `${this.p}bg bots ${n}`, n === fill)).join('')}</div>`
      : '';
    const play = this.touch?.play ? 'data-play' : `data-cmd="${this.p}join|${this.p}bg start"`;
    // table only, no phone joined yet (everyone / team modes: the table itself can play)
    const noOne = this.touch?.play && !this.s.mode?.everyone && here === 0 && phones === 0;
    const qr = hosting ? this.lan?.qrHtml?.() ?? '' : '';
    return `<div class="ls-touch">${qr ? `<div class="ls-qr">${qr}<span>${phones ? `📱 ${phones} on phones · ` : ''}Scan to join with a phone</span></div>` : ''}${modeRow}${this.#teamRow()}${hereRow}${note}${playersRow}
      <button class="ls-play${noOne ? ' disabled' : ''}" ${play}>${noOne ? 'Waiting for phones to join…' : '▶ Play'}</button></div>`;
  }

  // Updates the big countdown; the last 10 seconds pulse red.
  #tickLobbyStage() {
    clearTimeout(this.lobbyStageTimer);
    const node = this.lobbyStage.querySelector('.ls-secs');
    if (!node || this.s.phase !== 'lobby') return;
    const left = Math.max(0, Math.ceil((Number(node.dataset.ends) - Date.now()) / 1000));
    node.textContent = String(left);
    this.lobbyStage.querySelector('.ls-countdown').classList.toggle('urgent', left <= 10);
    if (left > 0) this.lobbyStageTimer = setTimeout(() => this.#tickLobbyStage(), 250);
  }

  // Game-specific lobby details (e.g. trivia categories and whether their questions are loaded).
  #renderLobbyInfo() {
    const box = this.main.querySelector('.lobby-info');
    if (!box || this.s.phase !== 'lobby') return;
    let info = null;
    try { info = this.s.module?.lobbyInfo?.(); } catch { /* ignore */ }
    if (!info) { box.innerHTML = ''; return; }
    box.innerHTML = `
      ${info.chips?.length ? `<div class="chips">${info.chips.map((c) => (this.touch && c.cmd
    // A chip with a command (e.g. Glyph Hunt's difficulty) is a button on touch screens: tap to change it.
    ? `<button class="chip-btn" style="--c:${esc(c.color)}" data-cmd="${esc(String(c.cmd).replace(/^!/, this.p))}"><i></i>${esc(c.label)} <b>↻</b></button>`
    : `<span style="--c:${esc(c.color)}" class="${c.ready === false ? 'loading' : ''}"><i></i>${esc(c.label)}${c.ready === false ? ' …' : ''}</span>`)).join('')}</div>` : ''}
      ${info.note ? `<div class="note">${esc(info.note)}</div>` : ''}`;
  }

  #renderDecision(payload) {
    this.currentDecision = payload;
    this.#renderSeats();
    this.#renderRollButton(payload);
    if (!payload) return;
    if (payload.parallel) { this.#hideQuestion(); return this.#renderParallel(payload); }
    const { decision: d, seat, occupant } = payload;
    if (d.question) this.#renderQuestion(payload);
    else this.#hideQuestion();
    const who = occupant.type === 'human' ? occupant.user.name : occupant.type === 'crowd' ? 'Chat' : 'Bot';
    const showOptions = d.kind !== 'roll' || occupant.type !== 'bot';
    const tap = this.touch && this.#mine(occupant);
    const turnOf = tap && this.#shared ? `<b>${esc(who)}</b>: ` : '';
    // Hot-seat: say so when the turn passes to someone else on this screen.
    if (tap && this.#shared && this.lastLocalTurn !== occupant.user.id) this.#toast(`👉 ${who}'s turn`);
    if (tap) this.lastLocalTurn = occupant.user.id;
    const hint = tap ? turnOf + (d.question ? 'Tap your answer on the question card' : d.kind === 'roll' ? 'Tap <b>Roll</b>' : esc(d.hint ?? (this.#isGrid(d) ? 'Tap a numbered piece on the board, or a move below' : 'Tap your choice below')))
      : this.touch && occupant.type === 'human' ? `Waiting for ${esc(who)}…`
      : d.question ? (occupant.type === 'crowd' ? 'Chat votes on the answer — majority wins' : occupant.type === 'bot' ? 'Bot is thinking…' : `${who}, answer with the number on the question card`)
      : occupant.type === 'crowd' ? 'Chat votes — majority wins'
      : occupant.type === 'bot' ? 'Bot is thinking…'
      : d.kind === 'roll' ? `${who}, type <b>${this.p}roll</b>` : `${who}, type the number`;
    this.main.innerHTML = `
      <div class="turn" style="--c:${esc(seat.color)}"><span class="chip"></span>${esc(who)} <span class="muted">· ${esc(seat.name)}</span></div>
      <div class="prompt">${esc(d.prompt)}</div>
      ${this.#timerBar(payload.endsAt, payload.total)}
      <div class="hint">${hint}</div>
      ${!showOptions || d.question ? '' : this.#optionList(d, tap)}`;
    this.#revealMain();
  }

  // Phones and tablets: the side column scrolls when it is taller than the screen; a new
  // decision scrolls itself into view so its options are never hidden below the edge.
  #revealMain() {
    this.#fit();
    if (!this.touch) return;
    const side = this.side;
    const bottom = this.main.offsetTop + this.main.offsetHeight;
    if (bottom > side.scrollTop + side.clientHeight) side.scrollTop = bottom - side.clientHeight;
    else if (this.main.offsetTop < side.scrollTop) side.scrollTop = this.main.offsetTop;
  }

  // Stream overlay and touch alike: when the column is still taller than the screen (a vote
  // plus a long option list), tighten it a step at a time — smaller rows, then smaller text.
  // Touch screens scroll after the last step; the stream overlay has no way to scroll.
  #fit() {
    const side = this.side;
    const steps = ['fit-1', 'fit-2', 'fit-3'];
    side.classList.remove(...steps);
    for (const step of steps) {
      if (side.scrollHeight <= side.clientHeight + 1) break;
      side.classList.add(step);
    }
    // a touch screen that has to scroll anyway keeps the larger, tappable text
    if (this.touch && side.scrollHeight > side.clientHeight + 1) side.classList.remove('fit-2', 'fit-3');
  }

  // Simultaneous decision (everyone answers at once, e.g. S.H.I.T.): who is done, the shared
  // timer, and — on a screen whose player takes part — that player's own options.
  #renderParallel(payload) {
    const { decision: d, parallel: par } = payload;
    const own = payload.seat != null && d.seat != null;
    const tap = own && this.touch && this.#mine(payload.occupant);
    const name = (x) => (x.occupant?.type === 'human' ? x.occupant.user.name : x.occupant?.type === 'bot' ? `${x.seat?.name ?? ''} 🤖` : x.seat?.name ?? '');
    const done = par.seats.filter((x) => x.done).length;
    // Typed answers (Glyph Hunt): nobody is ever "ready" — just the prompt, the timer and how to play.
    if (d.freeText) {
      this.main.innerHTML = `
      <div class="turn" style="--c:#a970ff"><span class="chip"></span>Everyone</div>
      <div class="prompt">${esc(par.prompt || d.prompt || '')}</div>
      ${this.#timerBar(payload.endsAt, payload.total)}
      <div class="hint">${esc(this.touch ? d.touchHint ?? d.hint ?? 'Type your answer' : d.hint ?? 'Type your answer in chat')}</div>`;
      this.#revealMain();
      return;
    }
    const who = own ? name({ seat: payload.seat, occupant: payload.occupant }) : '';
    const hint = tap ? (this.#shared ? `<b>${esc(who)}</b>: ` : '') + esc(d.hint ?? 'Tap your choice')
      : own ? `${esc(who)}, type the number`
      : esc(d.hint ?? 'Everyone decides at the same time');
    this.main.innerHTML = `
      <div class="turn" style="--c:${esc(payload.seat?.color ?? '#a970ff')}"><span class="chip"></span>${own ? esc(who) : 'Everyone'} <span class="muted">· ${done}/${par.seats.length} ready</span></div>
      <div class="prompt">${esc(own ? d.prompt ?? par.prompt : par.prompt)}</div>
      ${this.#timerBar(payload.endsAt, payload.total)}
      <div class="hint">${hint}</div>
      ${own && d.options?.length ? this.#optionList(d, tap) : ''}
      <div class="par-seats">${par.seats.map((x) => `<span class="${x.done ? 'done' : ''}" style="--c:${esc(x.seat?.color ?? '#888')}"><i></i>${x.done ? '✓' : '…'} ${esc(name(x))}</span>`).join('')}</div>`;
    this.#revealMain();
  }

  // Touch: when it's the local player's turn and the game offers a roll (option alias "roll"),
  // a big button pops up over the board. Other choices are tapped on the board or in the panel.
  #renderRollButton(payload) {
    const btn = this.rollButton;
    const d = payload?.decision;
    const i = this.touch && this.#mine(payload?.occupant) && !d.question
      ? d.options.findIndex((o) => o.alias === 'roll' && !o.disabled && !o.hidden) : -1;
    if (i === -1) { btn.classList.remove('show'); delete btn.dataset.cmd; return; }
    // "Roll 3 dice again (1 left)  · !roll" → "Roll 3 dice again (1 left)"
    const sub = d.options[i].label.replace(/\s*·\s*!\w+\s*$/, '');
    const label = this.#shared ? `${esc(payload.occupant.user.name)}, roll` : 'Roll';
    btn.innerHTML = `<span class="die">🎲</span><span><b>${label}</b>${sub && !/^roll the (die|dice)$/i.test(sub) ? `<small>${esc(sub)}</small>` : ''}</span>`;
    btn.dataset.cmd = `${this.p}${i + 1}`;
    btn.classList.remove('show');
    void btn.offsetWidth; // restart the pop-in animation for every new roll
    btn.classList.add('show');
  }

  // Hidden options (shortcuts) aren't listed; numbers stay their position in the full list.
  // 6+ options become a compact number grid unless the game asks for a list (decision.layout = 'list').
  // tap: the option is a button for the local player (shows the number without the prefix).
  #isGrid(d) { return d.layout !== 'list' && d.options.filter((o) => !o.hidden).length >= 6; }

  #optionList(d, tap = false) {
    const shown = d.options.map((o, i) => ({ o, i })).filter(({ o }) => !o.hidden);
    const cmd = (i) => (tap ? ` data-cmd="${this.p}${i + 1}"` : '');
    const num = (i) => (tap ? String(i + 1) : `${this.p}${i + 1}`);
    if (this.#isGrid(d)) {
      return `<ol class="options grid">${shown.map(({ o, i }) => `
        <li class="${o.disabled ? 'disabled' : ''}" title="${esc(o.label)}"${cmd(i)}><b>${num(i)}</b><em class="vote-count" data-i="${i}"></em></li>`).join('')}</ol>`;
    }
    return `<ol class="options${tap ? ' tap' : ''}">${shown.map(({ o, i }) => `
        <li class="${o.disabled ? 'disabled' : ''}"${cmd(i)}><b>${tap && o.alias && shown.length === 1 ? '▶' : o.alias && shown.length === 1 ? `${this.p}${esc(o.alias)}` : num(i)}</b><span>${esc(o.label)}</span><em class="vote-count" data-i="${i}"></em></li>`).join('')}</ol>`;
  }

  // Big question card over the board. Answers: !1…!n; the result is revealed via game events.
  #renderQuestion({ decision: d, seat, occupant, endsAt, total }) {
    const q = d.question;
    const who = occupant.type === 'human' ? (occupant.user.id === this.bridge.user?.id && !this.#shared ? 'Your turn' : `${esc(occupant.user.name)} answers`) : occupant.type === 'crowd' ? 'Chat votes' : 'Bot answers';
    this.questionBox.innerHTML = `
      <div class="q-card" style="--c:${esc(q.color)}">
        <div class="q-head">
          <span class="q-cat">${esc(q.category)}</span>
          <span class="q-diff q-${esc(q.difficulty)}">${esc(q.difficulty)}</span>
          ${q.final ? '<span class="q-final">FINAL QUESTION</span>' : q.hq ? '<span class="q-hq">Wedge at stake</span>' : ''}
          <span class="q-who" style="--s:${esc(seat.color)}"><i></i>${who}</span>
        </div>
        <div class="q-text">${esc(q.text)}</div>
        <ol class="q-answers n${d.options.length}">${d.options.map((o, i) => `
          <li data-i="${i}"${this.touch && this.#mine(occupant) ? ` data-cmd="${this.p}${i + 1}"` : ''}><b>${this.touch ? i + 1 : `${this.p}${i + 1}`}</b><span>${esc(o.label)}</span><em class="vote-count" data-i="${i}"></em></li>`).join('')}</ol>
        ${this.#timerBar(endsAt, total)}
        <div class="q-result"></div>
        <div class="q-foot">${q.source === 'opentdb' ? 'Question: Open Trivia Database (opentdb.com) · CC BY-SA 4.0' : 'Built-in question (Open Trivia DB not reachable)'}</div>
      </div>`;
    this.questionBox.classList.add('show');
  }

  #hideQuestion() {
    if (this.questionReveal) return; // keep the revealed answer visible until it times out
    this.questionBox.classList.remove('show');
  }

  #onGameEvents(events) {
    const a = events.find((e) => e.type === 'answer');
    if (!a || !this.questionBox.classList.contains('show')) return;
    const items = this.questionBox.querySelectorAll('.q-answers li');
    items.forEach((li, i) => {
      if (i === a.correctIndex) li.classList.add('right');
      else if (i === a.chosen) li.classList.add('wrong');
      else li.classList.add('dim');
    });
    const bar = this.questionBox.querySelector('.timer');
    if (bar) bar.style.visibility = 'hidden';
    this.questionBox.querySelector('.q-result').innerHTML = a.correct
      ? '<span class="ok">✅ Correct!</span>'
      : `<span class="bad">${a.timeout ? "⏰ Time's up!" : '❌ Wrong!'}</span>`;
    this.questionReveal = true;
    clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => {
      this.questionReveal = false;
      if (!this.currentDecision?.decision?.question) this.questionBox.classList.remove('show');
    }, 2800);
  }

  // Side vote: prompt, options with live vote counts, and a bar that runs down with the timer.
  #renderSideVote(v) {
    if (!v) { this.sideVoteBox.innerHTML = ''; this.sideVoteKey = null; this.#fit(); return; }
    const most = Math.max(1, ...v.options.map((o) => o.votes));
    const left = Math.max(0, (v.endsAt - Date.now()) / 1000);
    const fresh = this.sideVoteKey !== v.id; // restart the bar only when a new vote opens
    this.sideVoteKey = v.id;
    this.sideVoteBox.innerHTML = `<div class="sv-head">🗳️ <b>${esc(v.prompt)}</b></div>
      <ol class="sv-options">${v.options.map((o) => `<li style="--w:${(o.votes / most) * 100}%"><b>${this.p}vote ${o.n}</b><span>${esc(o.label)}</span><i>${o.votes || ''}</i></li>`).join('')}</ol>
      <div class="sv-timer"><div class="bar" style="animation-duration:${left}s"></div></div>`;
    const bar = this.sideVoteBox.querySelector('.sv-timer .bar');
    if (!fresh && this.sideVoteBar) bar.replaceWith(this.sideVoteBar); // keep the running animation
    else this.sideVoteBar = bar;
    if (fresh) this.#fit();
  }

  #renderVotes(tally) {
    for (const node of this.root.querySelectorAll('.vote-count')) {
      const n = tally[Number(node.dataset.i)] ?? 0;
      node.textContent = n ? String(n) : (node.closest('.game-card') ? '0' : '');
    }
  }

  #timerBar(endsAt, total, numeric = false) {
    const left = Math.max(0, (endsAt - Date.now()) / 1000);
    const pct = total > 0 ? (left / total) * 100 : 0;
    const id = `t${Math.random().toString(36).slice(2)}`;
    // Shrinks via a CSS transition — no per-frame JS.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = document.getElementById(id);
      if (bar) { bar.style.transition = `width ${left}s linear`; bar.style.width = '0%'; }
    }));
    if (numeric) this.#countdown(id, endsAt);
    return `<div class="timer"><div class="bar" id="${id}" style="width:${pct}%"></div>${numeric ? `<span class="secs" data-for="${id}">${Math.ceil(left)}s</span>` : ''}</div>`;
  }

  #countdown(id, endsAt) {
    const tick = () => {
      const node = this.root.querySelector(`.secs[data-for="${id}"]`);
      if (!node) return;
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      node.textContent = `${left}s`;
      node.closest('.timer')?.classList.toggle('urgent', left <= 10);
      setTimeout(tick, 250);
    };
    setTimeout(tick, 0);
  }

  #log(text, color) {
    this.logLines.push({ text, color });
    this.logLines = this.logLines.slice(-6);
    this.#renderLog();
  }

  #renderLog() {
    this.logBox.innerHTML = this.logLines.map((l) => `<div style="--c:${esc(l.color ?? '#999')}"><span class="chip"></span>${esc(l.text)}</div>`).join('');
  }

  #toast(text) {
    // The lobby's chat announcements ("Type !join …") make no sense when you play by tapping.
    if (this.touch && this.s.phase === 'lobby') return;
    const t = el('div', 'toast', esc(text));
    this.toasts.append(t);
    setTimeout(() => t.classList.add('out'), 4500);
    setTimeout(() => t.remove(), 5200);
    while (this.toasts.children.length > 3) this.toasts.firstChild.remove();
  }

  #gameOver({ winner, ranking, draw, results = null }) {
    const medals = ['🥇', '🥈', '🥉', '4.'];
    const result = (i) => (results?.[i] ? `<small class="result">${esc(results[i])}</small>` : '');
    if (draw) {
      this.banner.innerHTML = `
      <div class="win" style="--c:#9aa3b5">
        <div class="trophy">🤝</div>
        <div class="who">Draw!</div>
        ${results ? `<ol>${ranking.map((s, i) => `<li><span>=</span>${esc(labelOf(s))}${result(i)}</li>`).join('')}</ol>`
    : `<div class="muted">${ranking.map((s) => esc(labelOf(s))).join(' vs ')}</div>`}
      </div>`;
      this.banner.classList.add('show');
      if (this.touch) this.banner.dataset.cmd = `${this.p}bg menu`;
      this.main.innerHTML = '<div class="muted">Back to game select shortly…</div>';
      return;
    }
    this.banner.innerHTML = `
      <div class="win" style="--c:${esc(winner.color)}">
        <div class="trophy">🏆</div>
        <div class="who">${esc(winner.label ?? labelOf(winner))}</div>
        <div class="muted">wins ${esc(this.s.manifest.name)}!</div>
        <ol>${ranking.map((s, i) => `<li><span>${medals[i] ?? `${i + 1}.`}</span>${esc(labelOf(s))}${result(i)}</li>`).join('')}</ol>
      </div>`;
    this.banner.classList.add('show');
    if (this.touch) this.banner.dataset.cmd = `${this.p}bg menu`;
    this.main.innerHTML = `<div class="muted">${this.s.config.afterGame === 'lobby' ? 'Rematch lobby opens shortly…' : 'Back to game select shortly…'}</div>`;
  }
}

function labelOf(seat) {
  const o = seat.occupant;
  if (o?.type === 'reserved') return `Streamer (${seat.name})`;
  if (o?.type === 'human' || o?.type === 'saved') return `${o.user.name} (${seat.name})`;
  if (o?.type === 'crowd') return `Chat (${seat.name})`;
  return `Bot (${seat.name})`;
}

// Dev console: type "alice: !join red" to chat as anyone.
export function mountDevConsole(root, bridge) {
  const form = el('form', 'dev-console');
  form.innerHTML = `<input placeholder='dev chat — e.g. "alice: !join red", "!bg start" (as streamer), "@mod: !bg stop"' autocomplete="off">
    <button type="button" data-q="alice: !join">+alice</button><button type="button" data-q="bob: !join">+bob</button>
    <button type="button" data-q="!bg start">start</button>`;
  const input = form.querySelector('input');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim()) bridge.inject(input.value.trim());
    input.value = '';
  });
  form.addEventListener('click', (e) => {
    const q = e.target?.dataset?.q;
    if (q) bridge.inject(q);
  });
  root.append(form);
}

// "Type !roll …" → commands in a step get the accent color.
function highlightCommands(text) {
  return text.replace(/(![a-z0-9]+(?:[–-]![a-z0-9]+)?)/gi, '<b>$1</b>');
}
