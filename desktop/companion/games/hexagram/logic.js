// Hexagram — a Wordle-style game for chat with 6-letter words and 6 guesses per word.
// Tiles: 'g' right letter, right place · 'y' in the word, elsewhere · 'x' not in the word
// (a letter is only marked as often as it occurs in the answer — standard duplicate rules).
//
// Modes (rules.mode):
//   'hive'  — Hive Mind (mode.everyone, no seats): one shared board. The first valid guess after
//             a row opens fills it; a short lock between rows lets chat read the colours.
//             New green letters score 1 point for whoever typed the guess, solving scores
//             7 − rows used. `words` words per game; the top viewer wins.
//   'teams' — Team Duel (mode.teams, Cyan vs Magenta): the game deals each team its own word.
//             Every row is a voting window: team members type 6-letter words, the most typed
//             valid word (ties: the earliest) becomes the team's guess when the window closes.
//             The team that solves in fewer rows wins the word; same row = tie. Best of `words`.
//
// Answers come from the everyday list, guesses may be any valid word (core/words/dictionary.js).
// Guesses are public on the board, so explicit words are in neither list.
// Each word / row is one simultaneous decision with freeText (see docs/GAME_API.md); guesses
// reach guess(), the window or word timer ends in timeUp().

import * as EN6 from '../../core/words/dict/en6.js';
import { makeDictionary } from '../../core/words/dictionary.js';

export const DICT = makeDictionary(EN6);
export const LEN = 6;
export const ROWS = 6;

export const DEFAULT_RULES = {
  mode: 'hive',
  words: 3,            // Hive Mind: words per game; Team Duel: best of
  wordSeconds: 180,    // Hive Mind: time for one word
  rowLockMs: 2500,     // Hive Mind: pause after a row fills (the flip), guesses in it are ignored
  rowSeconds: 25,      // Team Duel: voting window per row
};

// Colours for a guess against the answer (both lowercase, same length).
export function scoreGuess(guess, answer) {
  const res = new Array(guess.length).fill('x');
  const left = {};
  for (let i = 0; i < answer.length; i++) {
    if (guess[i] === answer[i]) res[i] = 'g';
    else left[answer[i]] = (left[answer[i]] ?? 0) + 1;
  }
  for (let i = 0; i < guess.length; i++) {
    if (res[i] === 'g') continue;
    if (left[guess[i]] > 0) { res[i] = 'y'; left[guess[i]]--; }
  }
  return res.join('');
}

// What chat knows about each letter after these rows: best colour seen ('g' > 'y' > 'x').
export function letterStates(rows) {
  const rank = { x: 1, y: 2, g: 3 };
  const out = {};
  for (const r of rows) {
    [...r.word].forEach((ch, i) => { const c = r.marks[i]; if (!out[ch] || rank[c] > rank[out[ch]]) out[ch] = c; });
  }
  return out;
}

const norm = (t) => String(t ?? '').toLowerCase().replace(/[^a-z]/g, '');
const cap = (s) => String(s ?? '').replace(/^./, (c) => c.toUpperCase());

export function createGame({ seats, rng, rules: r = {}, ctx = null }) {
  const rules = { ...DEFAULT_RULES, ...r };
  if (ctx?.words) rules.words = ctx.words;
  const teams = rules.mode === 'teams';
  const nBoards = teams ? 2 : 1;

  const state = {
    rules: { mode: rules.mode, words: rules.words, rowSeconds: rules.rowSeconds, wordSeconds: rules.wordSeconds },
    phase: 'play',        // play | over
    round: 0,             // word number (1-based once started)
    row: 0,               // Team Duel: current voting row (0-based)
    boards: [],           // per board: { rows: [{ word, marks, by: { key, name } | null }], solved: rowIndex | null }
    answers: [],          // per board: the words to find (the renderer never shows them before wordEnd)
    votes: [],            // Team Duel: per board { word: { count, first } } for the open row
    voters: [],           // Team Duel: per board { userId: word }
    lockUntil: 0,         // Hive Mind: elapsed ms in the word's decision until the next row opens
    players: {},          // Hive Mind: key → { key, name, points, solved }; Team Duel: key → { …, seat }
    seatPoints: seats.map(() => 0), // Team Duel: words won per team
    used: [],             // answers used this game
    history: [],          // finished words: { round, answers, boards, result }
    order: 0,             // vote order counter (ties go to the earliest)
  };

  function pickAnswer() {
    const pool = DICT.everyday.filter((w) => !state.used.includes(w));
    const w = rng.pick(pool.length ? pool : DICT.everyday);
    state.used.push(w);
    return w;
  }

  function newWord() {
    state.round++;
    state.row = 0;
    state.lockUntil = 0;
    state.boards = Array.from({ length: nBoards }, () => ({ rows: [], solved: null }));
    state.answers = Array.from({ length: nBoards }, () => pickAnswer());
    state.votes = Array.from({ length: nBoards }, () => ({}));
    state.voters = Array.from({ length: nBoards }, () => ({}));
  }
  newWord();

  const player = (key, name, seat = null) => {
    const p = (state.players[key] ??= { key, name, seat, points: 0, solved: 0, guesses: 0 });
    p.name = name;
    return p;
  };
  const target = () => (teams ? Math.floor(rules.words / 2) + 1 : Infinity); // Team Duel: words to win
  const maxWords = () => (teams ? rules.words + 2 : rules.words);            // ties can stretch a Team Duel a little

  // Puts a guess on a board; returns the row.
  function addRow(b, word, by) {
    const board = state.boards[b];
    const marks = scoreGuess(word, state.answers[b]);
    const row = { word, marks, by };
    board.rows.push(row);
    if (marks === 'g'.repeat(LEN)) board.solved = board.rows.length - 1;
    return row;
  }

  // The word is over: show the answers, move on to the next word or end the game.
  function endWord(events, log, result) {
    const answers = [...state.answers];
    events.push({ type: 'wordEnd', round: state.round, answers, result, boards: state.boards.map((b) => ({ rows: b.rows.map((x) => ({ ...x })), solved: b.solved })), last: false });
    state.history.push({ round: state.round, answers, result });
    log.push(`The word${answers.length > 1 ? 's were' : ' was'} ${answers.map((a) => a.toUpperCase()).join(' / ')}`);
    const done = teams
      ? state.seatPoints.some((p) => p >= target()) || state.round >= maxWords()
      : state.round >= rules.words;
    if (done) { state.phase = 'over'; events.at(-1).last = true; } else newWord();
  }

  // ── Hive Mind ──
  function hiveGuess(word, user, elapsedMs) {
    if (elapsedMs < state.lockUntil) return null; // the last row is still flipping
    const board = state.boards[0];
    if (board.rows.some((x) => x.word === word)) return null; // already on the board: no row, no penalty
    const key = `u:${user.id}`;
    const p = player(key, user.name ?? 'Viewer');
    p.guesses++;
    const row = addRow(0, word, { key, name: p.name });
    // new green positions score for the typist
    const greensBefore = new Set(board.rows.slice(0, -1).flatMap((x) => [...x.marks].map((m, i) => (m === 'g' ? i : -1)).filter((i) => i >= 0)));
    const newGreens = [...row.marks].filter((m, i) => m === 'g' && !greensBefore.has(i)).length;
    let points = board.solved != null ? 0 : newGreens;
    const events = [{ type: 'row', board: 0, round: state.round, index: board.rows.length - 1, word, marks: row.marks, by: row.by, points: 0, solved: false }];
    const log = [];
    if (board.solved != null) {
      points = ROWS + 1 - board.rows.length;
      p.solved++;
      events[0].solved = true;
      log.push(`${p.name} solved it: ${word.toUpperCase()} (+${points})`);
    } else {
      log.push(`${p.name}: ${word.toUpperCase()}${points ? ` (+${points})` : ''}`);
    }
    p.points += points;
    events[0].points = points;
    state.lockUntil = elapsedMs + rules.rowLockMs;
    if (board.solved != null) endWord(events, log, { solvedBy: p.name, rows: board.rows.length });
    else if (board.rows.length >= ROWS) endWord(events, log, { solvedBy: null, rows: ROWS });
    return { events, log };
  }

  // ── Team Duel ──
  function teamVote(word, seat, user) {
    const votes = state.votes[seat];
    const voters = state.voters[seat];
    const prev = voters[user.id];
    if (prev === word) return null;
    if (prev) votes[prev].count--;
    voters[user.id] = word;
    const v = (votes[word] ??= { count: 0, first: ++state.order });
    v.count++;
    player(`u:${user.id}`, user.name ?? 'Viewer', seat);
    const total = Object.keys(voters).length;
    return { events: [{ type: 'vote', board: seat, round: state.round, row: state.row, voters: total }], log: [] };
  }

  function closeRow() {
    const events = []; const log = [];
    for (let b = 0; b < nBoards; b++) {
      if (state.boards[b].solved != null) continue;
      const pick = Object.entries(state.votes[b]).filter(([, v]) => v.count > 0).sort((a, c) => c[1].count - a[1].count || a[1].first - c[1].first)[0];
      if (!pick) {
        state.boards[b].rows.push({ word: null, marks: null, by: null }); // nobody voted: the row is lost
        events.push({ type: 'row', board: b, round: state.round, index: state.boards[b].rows.length - 1, word: null, marks: null, by: null, votes: 0 });
        log.push(`Team ${cap(seats[b])}: no guess this row`);
        continue;
      }
      const [word, v] = pick;
      const typists = Object.entries(state.voters[b]).filter(([, w]) => w === word).map(([id]) => state.players[`u:${id}`]?.name).filter(Boolean);
      const row = addRow(b, word, { key: `t:${b}`, name: typists[0] ?? `Team ${cap(seats[b])}` });
      events.push({ type: 'row', board: b, round: state.round, index: state.boards[b].rows.length - 1, word, marks: row.marks, by: row.by, votes: v.count, solved: state.boards[b].solved != null });
      log.push(`Team ${cap(seats[b])}: ${word.toUpperCase()} (${v.count} vote${v.count === 1 ? '' : 's'})`);
    }
    state.votes = state.votes.map(() => ({}));
    state.voters = state.voters.map(() => ({}));
    state.row++;
    const solved = state.boards.map((b) => b.solved);
    if (solved.some((s) => s != null) || state.row >= ROWS) {
      // first to solve wins the word; both in the same row = tie; nobody = no point
      const best = Math.min(...solved.map((s) => (s == null ? Infinity : s)));
      const winners = best === Infinity ? [] : solved.map((s, b) => (s === best ? b : -1)).filter((b) => b >= 0);
      if (winners.length === 1) state.seatPoints[winners[0]]++;
      endWord(events, log, { winners, rows: best === Infinity ? ROWS : best + 1 });
    }
    return { events, log };
  }

  const decision = () => {
    if (state.phase === 'over') return null;
    if (teams) {
      return {
        kind: 'row', parallel: true, id: `w${state.round}-r${state.row}`, seats: [], waiting: [],
        prompt: `Word ${state.round} · row ${state.row + 1} of ${ROWS}: vote for your team's guess`,
        hint: 'Type a 6-letter word — the most typed one becomes your team\'s guess',
        touchHint: 'Tap your word on the keyboard, then Enter — it\'s your vote',
        seconds: rules.rowSeconds, freeText: { maxLength: 20 }, options: [],
      };
    }
    return {
      kind: 'word', parallel: true, id: `w${state.round}`, seats: [], waiting: [],
      prompt: `Word ${state.round} of ${rules.words}: ${ROWS - state.boards[0].rows.length} guesses left`,
      hint: 'Type a 6-letter word — the first valid guess fills the next row',
      touchHint: 'Tap a word on the keyboard, then Enter',
      seconds: rules.wordSeconds, freeText: { maxLength: 20 }, options: [],
    };
  };

  const ranked = () => Object.values(state.players).sort((a, b) => b.points - a.points || b.solved - a.solved || a.name.localeCompare(b.name));

  return {
    get state() { return state; },
    decision,
    decisionFor: () => (state.phase === 'over' ? null : { ...decision(), options: [] }),

    guess(text, { seat = null, user, elapsedMs = 0 }) {
      if (state.phase === 'over' || !user) return null;
      const raw = String(text ?? '').trim();
      if (/\s/.test(raw)) return null;            // one word only — normal chat sentences are skipped
      const word = norm(raw);
      if (word.length !== LEN) return null;        // not a guess (no penalty)
      if (!DICT.isValid(word)) return { wrong: true };
      if (teams) return seat == null ? null : teamVote(word, seat, user);
      return hiveGuess(word, user, elapsedMs);
    },

    timeUp() {
      if (state.phase === 'over') return { events: [], log: [] };
      if (teams) return closeRow();
      const events = []; const log = [];
      endWord(events, log, { solvedBy: null, rows: state.boards[0].rows.length, timeUp: true });
      return { events, log };
    },

    apply() { return { events: [], log: [] }; },
    botChoice: () => 0,

    ranking() {
      if (!teams) return seats.map((_, g) => g);
      return seats.map((_, g) => g).sort((a, b) => state.seatPoints[b] - state.seatPoints[a]);
    },
    isDraw() {
      if (teams) return state.seatPoints[0] === state.seatPoints[1];
      const r = ranked();
      return !r.length || r[0].points === 0 || (r.length > 1 && r[0].points === r[1].points);
    },
    winnerLabel() { return teams ? null : ranked()[0]?.name ?? null; },
    viewerResults() {
      if (teams) return null;
      const r = ranked();
      const top = r[0] && r[0].points > 0 && !(r[1] && r[1].points === r[0].points) ? r[0] : null;
      return { players: r.map((p) => ({ id: p.key.slice(2), name: p.name })), winnerId: top ? top.key.slice(2) : null };
    },
    resultLine(g) {
      if (teams) return `${state.seatPoints[g]} word${state.seatPoints[g] === 1 ? '' : 's'} won`;
      const r = ranked().slice(0, 5);
      return r.length ? r.map((p) => `${p.name} ${p.points}`).join(' · ') : 'Nobody scored';
    },
    seatStatus(g) { return teams ? `${state.seatPoints[g]} won` : null; },
  };
}
