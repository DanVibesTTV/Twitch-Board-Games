// Glyph Hunt — a word search for chat. A grid of letters hides words from one theme; the list
// itself stays hidden (only the theme and one blank per word are shown), so viewers really have
// to search the grid, then type the word in chat — no "!" needed. First finder scores the word's
// length in points. 3 grids per game.
//
// Modes (rules.mode):
//   'everyone' — no seats: everyone in chat plays (the manifest gives this mode a single crowd seat
//                that only exists so the core has a "side"). Scores per viewer.
//   'seated'   — players take seats with !join; only their guesses count; bots fill empty seats
//                and find a word every few seconds (difficulty sets the pace).
//   'teams'    — Team battle: the seats are teams (Cyan vs Magenta). The core puts every viewer on
//                a team (!join cyan / !join magenta, or the smaller team on a first guess) and
//                passes the team as `seat`. Finds add up per team; the finder's name is kept.
//
// Each grid is one simultaneous decision (decision().parallel + freeText, see docs/GAME_API.md):
// chat messages reach guess(); bots move through apply(0, { seat }). The round ends when every
// word is found or the timer runs out (timeUp() reveals the rest).

import { THEMES, checkWords } from '../../core/words/index.js';
import { makeGrid, DIFFICULTY_DIRS } from './grid.js';

export const DEFAULT_RULES = {
  mode: 'everyone',
  rounds: 3,
  size: 12,
  words: 12,
  roundSeconds: 180,
  difficulty: 'normal',
};

// Seconds between a bot's finds, by difficulty (harder grids → humans are slower too, but bots
// stay beatable: they get faster so the race stays close).
export const BOT_PACE_MS = { easy: 16000, normal: 13000, hard: 11000 };
// When hints appear (seconds into a round): first letters, then the start cell of a missing word.
export const HINTS = { letters: 60, start: 120 };

const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

// The curated themes as game input (used when no ctx comes from prepare(), e.g. in tests).
export function defaultThemes() {
  return THEMES.map((t) => ({ id: t.id, theme: t.theme, words: checkWords(t.words).words }));
}

export function createGame({ seats, rng, rules: r = {}, ctx = null }) {
  const rules = { ...DEFAULT_RULES, ...r };
  if (ctx?.difficulty) rules.difficulty = ctx.difficulty;
  if (!DIFFICULTY_DIRS[rules.difficulty]) rules.difficulty = 'normal';
  const seated = rules.mode === 'seated';
  const teams = rules.mode === 'teams';
  const bySeat = seated || teams; // scores and the winner go by seat (player seat or team)
  const themes = (ctx?.themes?.length ? ctx.themes : defaultThemes()).filter((t) => t.words?.length >= 6);
  if (!themes.length) throw new Error('Glyph Hunt: no theme has enough words');
  const fixedTheme = ctx?.themeId ? themes.find((t) => t.id === ctx.themeId) ?? null : null;

  const state = {
    rules: { mode: rules.mode, rounds: rules.rounds, difficulty: rules.difficulty, roundSeconds: rules.roundSeconds },
    hints: HINTS,
    phase: 'hunt',            // hunt | over
    round: 0,
    theme: null,              // { id, name }
    grid: null,               // { size, cells }
    words: [],                // [{ text, letters, cells, dir, found: null | { key, name, seat, points } }]
    players: {},              // key → { key, name, seat, points, words }
    seatPoints: seats.map(() => 0),
    used: [],                 // theme ids already played this game
  };

  function newRound() {
    state.round++;
    let pick = fixedTheme;
    if (!pick) {
      const fresh = themes.filter((t) => !state.used.includes(t.id));
      pick = rng.pick(fresh.length ? fresh : themes);
    }
    state.used.push(pick.id);
    const g = makeGrid({ words: pick.words, pool: pick.words, size: rules.size, dirs: DIFFICULTY_DIRS[rules.difficulty], count: rules.words, rng });
    state.theme = { id: pick.id, name: pick.theme };
    state.grid = { size: g.size, cells: g.cells };
    // listed shortest first, then alphabetically — the blanks give away the lengths, not the order placed
    state.words = g.words.map((w) => ({ ...w, found: null })).sort((a, b) => a.letters.length - b.letters.length || a.letters.localeCompare(b.letters));
  }
  newRound();

  const left = () => state.words.filter((w) => !w.found).length;
  const keyOf = (seat, user) => (seated ? `s:${seat}` : `u:${user.id}`); // teams: per viewer, with their team

  function score(word, who) {
    word.found = who;
    const p = (state.players[who.key] ??= { key: who.key, name: who.name, seat: who.seat, points: 0, words: 0 });
    p.name = who.name;
    p.points += who.points;
    p.words++;
    if (who.seat != null) state.seatPoints[who.seat] += who.points;
    const index = state.words.indexOf(word);
    const events = [{ type: 'found', round: state.round, index, word: word.text, cells: word.cells, key: who.key, name: who.name, seat: who.seat, points: who.points }];
    const log = [`${who.name ?? 'A bot'} found ${word.text.toUpperCase()} (+${who.points})`];
    if (!left()) endRound(events, log);
    return { events, log };
  }

  // Shows the finished grid (all words, who found them), then the next grid or the end.
  function endRound(events, log) {
    const missed = state.words.filter((w) => !w.found);
    events.push({
      type: 'roundEnd', round: state.round, last: state.round >= rules.rounds,
      theme: state.theme, grid: state.grid,
      words: state.words.map((w) => ({ text: w.text, letters: w.letters, cells: w.cells, found: w.found })),
    });
    if (missed.length) log.push(`Missed: ${missed.map((w) => w.text).join(', ')}`);
    if (state.round >= rules.rounds) state.phase = 'over';
    else newRound();
  }

  const decision = () => {
    if (state.phase === 'over') return null;
    const all = seated ? seats.map((_, g) => g) : [];
    const n = left();
    return {
      kind: 'hunt', parallel: true, id: `hunt-${state.round}`, seats: all, waiting: all,
      prompt: `${state.theme.name}: ${n} word${n === 1 ? '' : 's'} to find`,
      hint: seated ? 'Seated players: type the words you find' : teams ? 'Type the words you find — they count for your team' : 'Type the words you find in chat — no ! needed',
      touchHint: 'Swipe across the letters of a word',
      seconds: rules.roundSeconds,
      freeText: { maxLength: 30 },
      botDelayMs: BOT_PACE_MS[rules.difficulty],
      options: [],
    };
  };

  const ranked = () => Object.values(state.players).sort((a, b) => b.points - a.points || b.words - a.words || a.name.localeCompare(b.name));

  return {
    get state() { return state; },
    decision,
    decisionFor: (g) => (state.phase === 'over' ? null : { ...decision(), seat: g, options: [{ label: 'Find a word', hidden: true }] }),

    // A chat message (or a phone's typed / swiped word) — see core free-text guesses.
    guess(text, { seat = null, user }) {
      if (state.phase === 'over') return null;
      if (bySeat && seat == null) return null; // seated: only seated players; teams: the core always sends the team
      const letters = norm(text);
      if (letters.length < 3) return null;
      const word = state.words.find((w) => w.letters === letters);
      if (!word || word.found) return { wrong: true };
      const name = user?.name ?? 'Viewer';
      return score(word, { key: keyOf(seat, user), name, seat: bySeat ? seat : null, points: letters.length });
    },

    // Bots (seated mode): find one of the missing words.
    apply(_index, { seat = null } = {}) {
      const missing = state.words.filter((w) => !w.found);
      if (!missing.length || seat == null) return { events: [], log: [] };
      const word = rng.pick(missing);
      return score(word, { key: `s:${seat}`, name: null, seat, points: word.letters.length });
    },
    botChoice: () => 0,

    timeUp() {
      if (state.phase === 'over') return { events: [], log: [] };
      const events = []; const log = [];
      endRound(events, log);
      return { events, log };
    },

    ranking() {
      if (!bySeat) return seats.map((_, g) => g);
      return seats.map((_, g) => g).sort((a, b) => state.seatPoints[b] - state.seatPoints[a]);
    },
    isDraw() {
      if (bySeat) {
        const pts = [...state.seatPoints].sort((a, b) => b - a);
        return pts.length > 1 && pts[0] === pts[1];
      }
      const r = ranked();
      return !r.length || (r.length > 1 && r[0].points === r[1].points);
    },
    // Everyone mode: the winner is a viewer, not a seat (core: game.winnerLabel / viewerResults).
    winnerLabel() {
      if (bySeat) return null; // the core names the seat ("Team Cyan")
      return ranked()[0]?.name ?? null;
    },
    viewerResults() {
      if (bySeat) return null; // teams: the core knows every team member
      const r = ranked();
      const top = r[0] && !(r[1] && r[1].points === r[0].points) ? r[0] : null;
      return { players: r.map((p) => ({ id: p.key.slice(2), name: p.name })), winnerId: top ? top.key.slice(2) : null };
    },
    resultLine(g) {
      if (teams) {
        const mine = ranked().filter((p) => p.seat === g);
        return `${state.seatPoints[g]} pts · ${mine.reduce((n, p) => n + p.words, 0)} words${mine[0] ? ` · MVP ${mine[0].name}` : ''}`;
      }
      if (seated) {
        const p = state.players[`s:${g}`];
        return `${state.seatPoints[g]} pts · ${p?.words ?? 0} word${p?.words === 1 ? '' : 's'}`;
      }
      const r = ranked().slice(0, 5);
      return r.length ? r.map((p) => `${p.name} ${p.points}`).join(' · ') : 'Nobody found a word';
    },
    seatStatus(g) { return bySeat ? `${state.seatPoints[g]} pts` : null; },
  };
}
