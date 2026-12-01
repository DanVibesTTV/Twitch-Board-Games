// S.H.I.T. — Streamers Having Intrusive Thoughts. A fill-in-the-blank party card game in the
// style of Cards Against Humanity: a black prompt card with one or two blanks, everyone answers
// with white cards at the same time, the funniest answer wins the round.
//
// Modes (rules.judge):
//   'player' (Classic)        — secret hands of 10 cards; a judge (rotating) picks the winner.
//                               Two steps per card: look at it (enlarged), then Commit or Back.
//   'chat'   (Viewers Choice) — one shared public row of cards; chat votes for the winner.
//
// Answering is a simultaneous decision (decision().parallel, see docs/GAME_API.md): every
// answering seat decides at once, decisionFor(seat) gives its own steps and apply(i, { seat })
// plays them. A committed answer can still be changed until the timer runs out; the round moves
// on as soon as everyone has committed (or timeUp() fills in random cards).
//
// Hidden information: hands and committed answers stay out of every view but their owner's, and
// out of all events, until the answers are revealed — and who played which answer stays secret
// until the winner is picked.

import { familyCards } from './cards.js';

export const DEFAULT_RULES = {
  judge: 'player',     // 'player' (Classic) | 'chat' (Viewers Choice)
  target: 5,           // points to win
  maxRounds: 12,       // then the most points wins (tied leaders: up to 3 sudden-death rounds, then a draw)
  handSize: 10,        // Classic: cards in hand
  rowSize: 10,         // Viewers Choice: cards in the shared row
  answerSeconds: 75,
  judgeSeconds: 45,
};

// "_" blanks filled with the answers; no blank: the answers follow the prompt.
export function fillParts(prompt, answers) {
  const parts = [];
  const bits = String(prompt).split('_');
  const strip = (a) => String(a).replace(/[.!]$/, '');
  if (bits.length === 1) {
    parts.push({ text: `${prompt} ` });
    answers.forEach((a, k) => { if (k) parts.push({ text: ' … ' }); parts.push({ answer: a }); });
    return parts;
  }
  bits.forEach((b, k) => {
    if (b) parts.push({ text: b });
    if (k < bits.length - 1) parts.push(answers[k] != null ? { answer: strip(answers[k]) } : { blank: true });
  });
  return parts;
}
export const fillText = (prompt, answers) => fillParts(prompt, answers).map((p) => p.text ?? p.answer ?? '____').join('');
export const blankText = (prompt) => String(prompt).replace(/_/g, '____');
export const spokenPrompt = (prompt) => String(prompt).replace(/_/g, 'blank').replace(/\s+/g, ' ');

export function createGame({ seats, rng, rules: r = {}, ctx = null }) {
  const rules = { ...DEFAULT_RULES, ...r };
  const chatJudge = rules.judge === 'chat';
  const n = seats.length;
  const cards = ctx?.black?.length && ctx?.white?.length ? ctx : familyCards();
  const W = cards.white;           // white card id = index into W
  const B = cards.black;

  const shuffled = (count) => {
    const a = Array.from({ length: count }, (_, i) => i);
    for (let i = a.length - 1; i > 0; i--) { const j = rng.int(0, i); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  const state = {
    rules: { judge: rules.judge, target: rules.target, maxRounds: rules.maxRounds },
    source: cards.source ?? 'builtin',
    offline: !!cards.offline,
    adult: !!cards.adult,
    round: 0,
    phase: 'answer',          // answer | judge | over
    prompt: null,             // { text, pick }
    judge: -1,                // Classic: the judging seat this round
    scores: seats.map(() => 0),
    hands: seats.map(() => []),   // Classic: white card ids
    row: [],                      // Viewers Choice: shared white card ids
    sel: seats.map(() => []),     // committed answer per seat (card ids, in blank order)
    viewing: seats.map(() => null), // Classic: hand position being looked at
    answerers: [],
    answers: null,            // judge phase: [{ seats: [g…], cards: [id…] }] in reveal order
    judgeViewing: null,       // Classic judge: answer being looked at
    last: null,               // last round: { prompt, answers: [{ cards, seats }], winner }
    whiteDeck: shuffled(W.length),
    blackDeck: shuffled(B.length),
    usedWhite: [],
    over: false,
  };
  const S = state;
  const pick = () => S.prompt?.pick ?? 1;

  function drawWhite() {
    if (!S.whiteDeck.length) {
      // reshuffle the used cards (never one that is in a hand or the row)
      const held = new Set([...S.hands.flat(), ...S.row]);
      S.whiteDeck = S.usedWhite.filter((c) => !held.has(c));
      S.usedWhite = [];
      for (let i = S.whiteDeck.length - 1; i > 0; i--) { const j = rng.int(0, i); [S.whiteDeck[i], S.whiteDeck[j]] = [S.whiteDeck[j], S.whiteDeck[i]]; }
      if (!S.whiteDeck.length) S.whiteDeck = shuffled(W.length).filter((c) => !held.has(c));
    }
    return S.whiteDeck.pop();
  }
  function drawBlack() {
    if (!S.blackDeck.length) S.blackDeck = shuffled(B.length);
    return B[S.blackDeck.pop()];
  }

  function startRound() {
    S.round++;
    S.phase = 'answer';
    S.prompt = drawBlack();
    S.answers = null;
    S.judgeViewing = null;
    S.sel = seats.map(() => []);
    S.viewing = seats.map(() => null);
    if (chatJudge) {
      while (S.row.length < rules.rowSize) S.row.push(drawWhite());
      S.answerers = seats.map((_, i) => i);
    } else {
      S.judge = S.judge < 0 ? rng.int(0, n - 1) : (S.judge + 1) % n;
      for (const hand of S.hands) while (hand.length < rules.handSize) hand.push(drawWhite());
      S.answerers = seats.map((_, i) => i).filter((i) => i !== S.judge);
    }
    return { type: 'round', round: S.round, prompt: { ...S.prompt }, judge: chatJudge ? null : S.judge };
  }

  const ready = (g) => S.sel[g].length >= pick();
  const waiting = () => S.answerers.filter((g) => !ready(g));
  const cardsOf = (g) => (chatJudge ? S.row : S.hands[g]);

  // ── answering: one seat's steps ──
  // Classic hand step:    1…H = look at card k        hidden H…2H−1 = commit card k at once
  // Classic inspect step: 1 Back, 2 Commit             hidden 2…2+H−1 = commit card k at once
  // Viewers Choice:       1…R = commit row card k (no inspect: the row is big on the stream)
  function answerDecision(g) {
    const own = cardsOf(g);
    const p = pick();
    const chosen = S.sel[g];
    const progress = p === 2 ? (chosen.length === 0 ? 'Pick the card for the first blank' : chosen.length === 1 ? 'Pick the card for the second blank' : 'Answer locked in — pick again to change it')
      : chosen.length ? 'Answer locked in — pick another card to change it' : 'Pick your answer';
    const direct = own.map((c, k) => ({ label: `Commit card ${k + 1}`, hidden: true, data: { commit: k } }));
    const base = { seat: g, parallel: true, id: S.round, seats: [...S.answerers], waiting: waiting(), kind: 'answer', seconds: rules.answerSeconds };
    if (!chatJudge && S.viewing[g] != null) {
      const k = S.viewing[g];
      const next = chosen.length >= p ? [own[k]] : [...chosen, own[k]];
      return {
        ...base, step: 'inspect', layout: 'list',
        prompt: fillText(S.prompt.text, next.map((c) => W[c])),
        hint: 'Commit this card, or go back to your hand',
        options: [
          { label: '◀ Back to my cards', alias: 'back' },
          { label: p === 2 && chosen.length === 0 ? 'Commit for blank 1' : p === 2 && chosen.length === 1 ? 'Commit for blank 2' : 'Commit this card', alias: 'commit' },
          ...direct,
        ],
      };
    }
    return {
      ...base, step: 'hand',
      prompt: progress,
      hint: chatJudge ? 'Tap a card to answer with it' : 'Tap a card to look at it',
      options: [
        ...own.map((c, k) => ({ label: W[c], disabled: chosen.includes(c), data: { card: k } })),
        ...(chatJudge ? [] : direct),
      ],
    };
  }

  function commit(g, card) {
    if (S.sel[g].length >= pick() || S.sel[g].includes(card)) S.sel[g] = [];
    S.sel[g].push(card);
    S.viewing[g] = null;
  }

  // Everyone's answers, shuffled; identical answers (Viewers Choice: same row card) merge.
  function toJudge() {
    const list = [];
    for (const g of S.answerers) {
      const key = S.sel[g].join(',');
      const same = list.find((a) => a.cards.join(',') === key);
      if (same) same.seats.push(g);
      else list.push({ seats: [g], cards: [...S.sel[g]] });
    }
    for (let i = list.length - 1; i > 0; i--) { const j = rng.int(0, i); [list[i], list[j]] = [list[j], list[i]]; }
    S.answers = list;
    S.phase = 'judge';
    S.judgeViewing = null;
    // played cards leave the hands / the row
    const played = new Set(S.answerers.flatMap((g) => S.sel[g]));
    if (chatJudge) S.row = S.row.filter((c) => !played.has(c));
    else S.hands = S.hands.map((h) => h.filter((c) => !played.has(c)));
    S.usedWhite.push(...played);
    return {
      type: 'reveal',
      prompt: { ...S.prompt },
      answers: list.map((a) => ({ cards: a.cards.map((c) => W[c]), text: fillText(S.prompt.text, a.cards.map((c) => W[c])) })),
    };
  }

  function randomFill(g) {
    const own = cardsOf(g).filter((c) => !S.sel[g].includes(c));
    if (S.sel[g].length >= pick()) return;
    while (S.sel[g].length < pick() && own.length) S.sel[g].push(own.splice(rng.int(0, own.length - 1), 1)[0]);
  }

  // ── judging ──
  // Classic list step:    1…A = look at answer k       hidden A…2A−1 = choose answer k at once
  // Classic inspect step: 1 Back, 2 Choose             hidden 2…2+A−1 = choose answer k at once
  // Viewers Choice:       chat votes 1…A (a table decision: seat null, crowd)
  function judgeDecision() {
    const A = S.answers.length;
    const label = (a) => fillText(S.prompt.text, a.cards.map((c) => W[c]));
    if (chatJudge) {
      return {
        seat: null, crowd: true, kind: 'vote', seconds: rules.judgeSeconds, layout: 'list',
        prompt: 'Chat: vote for the funniest answer!',
        hint: 'Everyone votes with the number — players can\'t vote for their own answer',
        options: S.answers.map((a) => ({ label: label(a) })),
      };
    }
    const direct = S.answers.map((a, k) => ({ label: `Choose answer ${k + 1}`, hidden: true, data: { choose: k } }));
    if (S.judgeViewing != null) {
      return {
        seat: S.judge, kind: 'judge', step: 'inspect', seconds: rules.judgeSeconds, layout: 'list',
        prompt: label(S.answers[S.judgeViewing]),
        hint: 'Choose this answer as the winner, or go back',
        options: [{ label: '◀ Back to all answers', alias: 'back' }, { label: '🏆 This one wins', alias: 'choose' }, ...direct],
      };
    }
    return {
      seat: S.judge, kind: 'judge', step: 'list', seconds: rules.judgeSeconds,
      prompt: 'Judge: pick the funniest answer',
      hint: 'Tap an answer to look at it',
      options: [...S.answers.map((a) => ({ label: label(a) })), ...direct],
      ...(A >= 6 ? {} : { layout: 'list' }),
    };
  }

  function win(k) {
    const a = S.answers[k];
    for (const g of a.seats) S.scores[g]++;
    const text = fillText(S.prompt.text, a.cards.map((c) => W[c]));
    S.last = { round: S.round, prompt: { ...S.prompt }, winner: k, answers: S.answers.map((x) => ({ seats: [...x.seats], cards: x.cards.map((c) => W[c]) })) };
    const events = [{ type: 'winner', index: k, seats: [...a.seats], text, owners: S.answers.map((x) => [...x.seats]), scores: [...S.scores], judge: chatJudge ? null : S.judge }];
    const cap = (id) => String(id).charAt(0).toUpperCase() + String(id).slice(1);
    const log = [`🏆 ${a.seats.map((g) => cap(seats[g])).join(' & ')}: "${text}"`];
    const top = Math.max(...S.scores);
    const leaders = S.scores.filter((x) => x === top).length;
    // After maxRounds the leader wins; a tie at the top plays up to 3 sudden-death rounds.
    if (top >= rules.target || (S.round >= rules.maxRounds && leaders === 1) || S.round >= rules.maxRounds + 3) {
      S.phase = 'over';
      S.over = true;
      events.push({ type: 'over', scores: [...S.scores] });
    } else {
      events.push(startRound());
    }
    return { events, log };
  }

  startRound();

  const game = {
    state,

    decision() {
      if (S.over) return null;
      if (S.phase === 'answer') {
        return {
          seat: null, parallel: true, id: S.round, seats: [...S.answerers], waiting: waiting(),
          kind: 'answer', seconds: rules.answerSeconds,
          prompt: blankText(S.prompt.text),
          hint: chatJudge ? 'Players: type the number of a card in the row' : 'Players: pick your answer on your phone',
          options: [],
        };
      }
      return judgeDecision();
    },

    decisionFor(g) {
      if (S.over || S.phase !== 'answer' || !S.answerers.includes(g)) return null;
      return answerDecision(g);
    },

    apply(index, { seat: g = null } = {}) {
      if (S.phase === 'answer') {
        if (g == null || !S.answerers.includes(g)) throw new Error('not answering this round');
        const d = answerDecision(g);
        const o = d.options[index];
        if (!o || o.disabled) throw new Error(`bad option ${index}`);
        const own = cardsOf(g);
        const wasReady = ready(g);
        if (o.data?.commit != null) commit(g, own[o.data.commit]);
        else if (d.step === 'inspect') {
          if (o.alias === 'back') S.viewing[g] = null;
          else commit(g, own[S.viewing[g]]);
        } else if (chatJudge) commit(g, own[o.data.card]);
        else S.viewing[g] = o.data.card;
        const events = [];
        if (ready(g) !== wasReady) events.push({ type: 'ready', seat: g, ready: ready(g) });
        if (!waiting().length) events.push(toJudge());
        return { events, log: [] };
      }
      if (S.phase === 'judge') {
        const d = judgeDecision();
        const o = d.options[index];
        if (!o) throw new Error(`bad option ${index}`);
        if (chatJudge) return win(index);
        if (o.data?.choose != null) return win(o.data.choose);
        if (d.step === 'inspect') {
          if (o.alias === 'back') { S.judgeViewing = null; return { events: [{ type: 'look', index: null }], log: [] }; }
          return win(S.judgeViewing);
        }
        S.judgeViewing = index;
        return { events: [{ type: 'look', index }], log: [] };
      }
      throw new Error('game over');
    },

    // Time's up while answering: random cards for everyone who hasn't committed.
    timeUp() {
      if (S.phase !== 'answer') return { events: [], log: [] };
      const late = waiting();
      for (const g of late) randomFill(g);
      return { events: [{ type: 'timeUp', seats: late }, toJudge()], log: [] };
    },

    // !pick 7 (commit card 7 right away; pick-2 prompts: once per blank), !choose 2 (judge)
    command(alias, arg, g) {
      const nums = String(arg ?? '').split(/[\s,]+/).map((x) => Number.parseInt(x, 10)).filter((x) => Number.isFinite(x));
      if (S.phase === 'answer' && (alias === 'pick' || alias === 'play') && g != null && nums.length) {
        const d = answerDecision(g);
        const k = nums[0] - 1;
        if (chatJudge) return k >= 0 && k < S.row.length ? k : -1;
        return d.options.findIndex((o) => o.data?.commit === k);
      }
      if (S.phase === 'judge' && !chatJudge && alias === 'choose' && nums.length) {
        return judgeDecision().options.findIndex((o) => o.data?.choose === nums[0] - 1);
      }
      return -1;
    },

    botChoice(g) {
      if (S.phase === 'answer') {
        if (g == null) return 0;
        const d = answerDecision(g);
        if (chatJudge) {
          const free = d.options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i !== -1);
          return free[rng.int(0, free.length - 1)];
        }
        const own = cardsOf(g);
        const free = own.map((c, k) => (S.sel[g].includes(c) ? -1 : k)).filter((k) => k !== -1);
        const k = free[rng.int(0, free.length - 1)];
        return d.options.findIndex((o) => o.data?.commit === k);
      }
      const d = judgeDecision();
      const k = rng.int(0, S.answers.length - 1);
      if (chatJudge) return k;
      return d.options.findIndex((o) => o.data?.choose === k);
    },

    // Judge or chat out of time: a random answer wins (a judge looking at one picks that one).
    timeoutChoice() {
      if (S.phase === 'judge' && !chatJudge && S.judgeViewing != null) return 1;
      return game.botChoice(S.judge);
    },

    canVote(g, index) { return !(S.answers?.[index]?.seats ?? []).includes(g); },

    ranking() {
      return seats.map((_, i) => i).sort((a, b) => S.scores[b] - S.scores[a] || a - b);
    },

    isDraw() {
      const top = Math.max(...S.scores);
      return S.over && S.scores.filter((s) => s === top).length > 1;
    },

    // What one seat may see (null = the stream / spectators).
    viewFor(g = null) {
      const p = pick();
      const mine = g != null && g >= 0 && g < n;
      const answering = S.phase === 'answer' && mine && S.answerers.includes(g);
      return {
        rules: { ...S.rules },
        source: S.source, offline: S.offline, adult: S.adult,
        round: S.round,
        phase: S.phase,
        prompt: S.prompt ? { ...S.prompt } : null,
        judge: chatJudge ? null : S.judge,
        scores: [...S.scores],
        answerers: [...S.answerers],
        ready: seats.map((_, i) => S.answerers.includes(i) && ready(i)),
        row: chatJudge ? S.row.map((c) => W[c]) : null,
        me: mine ? {
          seat: g,
          answering,
          hand: chatJudge ? null : S.hands[g].map((c) => W[c]),
          // positions of the committed cards in the hand / row, in blank order
          chosen: S.phase === 'answer' ? S.sel[g].map((c) => cardsOf(g).indexOf(c)) : [],
          viewing: !chatJudge && S.phase === 'answer' ? S.viewing[g] : null,
        } : null,
        pick: p,
        answers: S.phase === 'judge' ? S.answers.map((a) => ({ cards: a.cards.map((c) => W[c]) })) : null,
        judgeViewing: S.phase === 'judge' ? S.judgeViewing : null,
        last: S.last ? { ...S.last, answers: S.last.answers.map((a) => ({ ...a })) } : null,
        over: S.over,
      };
    },
  };
  return game;
}

// The streamer dock's private panel (the streamer's own hand).
export function privateSummary(view) {
  const me = view.me;
  const cards = (view.row ?? me?.hand ?? []).map((text, k) => ({ text: `${me?.chosen?.includes(k) ? `✓${me.chosen.length > 1 ? me.chosen.indexOf(k) + 1 : ''} ` : ''}${k + 1}. ${text}` }));
  return {
    title: view.prompt ? blankText(view.prompt.text) : 'S.H.I.T.',
    cards: view.phase === 'answer' && me?.answering ? cards : [],
    facts: [
      ['Round', String(view.round)],
      ['Score', String(view.scores[me?.seat] ?? 0)],
      ['Goal', `${view.rules.target} points`],
      ...(view.judge != null && view.judge === me?.seat ? [['Role', '⚖️ Judge this round']] : []),
    ],
  };
}
