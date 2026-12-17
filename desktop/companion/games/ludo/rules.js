// Ludo rulebook — the rules as pages, for the rules presenter (!bg rules, the "?" on phones) and the
// Rules showcase (showcase/?game=ludo). Built from DEFAULT_RULES plus the lobby's rules, so the
// text follows rule switches like safeSquares or captureBonus. tests/ludo-rules.test.mjs checks it.
//
// Text uses **bold**. A chapter's focus says what the board highlights:
//   { colors: ['red'…] (yard, start, lane, home), yards, starts, lanes, homes: [color…],
//     track: [absolute square…], safe: true, all: true }

import { DEFAULT_RULES, START_OFFSET, SAFE_SQUARES, TRACK_LEN, LAST_TRACK, FINISH } from './logic.js';

export const COLOR_IDS = ['red', 'green', 'yellow', 'blue'];
export const COLOR_NAMES = { red: 'Red', green: 'Green', yellow: 'Yellow', blue: 'Blue' };
const LANE_LEN = FINISH - LAST_TRACK - 1; // 5 squares in each home lane

// The squares a pawn of this colour walks from its start square: [0..n] → absolute track squares.
const walk = (color, from, n) => Array.from({ length: n }, (_, k) => (START_OFFSET[color] + from + k) % TRACK_LEN);

export function rulebook(rules = {}) {
  const R = { ...DEFAULT_RULES, ...rules };
  const n = R.pawnsPerPlayer;
  const stars = [...SAFE_SQUARES].filter((sq) => !Object.values(START_OFFSET).includes(sq));

  const chapters = [
    {
      id: 'goal', title: 'Goal',
      text: [
        'Ludo is the classic race game (you may know it as **Mensch ärgere dich nicht**, Parcheesi or Sorry!).',
        `Each player has **${n} pawns**. Race all of them once around the board and into the **centre**. The first player with every pawn home wins.`,
        'The others keep playing for 2nd and 3rd place.',
      ],
      focus: { all: true },
    },
    {
      id: 'board', title: 'The board',
      text: [
        `The white path is a track of **${TRACK_LEN} squares**. Everyone moves **clockwise** around it.`,
        'Each colour has a **yard** in its corner, a **start square** with an arrow, and a coloured **home lane** that leads to the centre.',
      ],
      focus: { track: Array.from({ length: TRACK_LEN }, (_, i) => i) },
    },
    {
      id: 'start', title: 'Getting out',
      text: [
        'All pawns begin in their **yard**.',
        'Roll a **6** to bring a pawn out onto your **start square** (the square with the arrow in your colour).',
        ...(R.threeTriesWhenStuck ? ['While you have no pawn on the board you get **3 tries** per turn to roll that 6.'] : []),
      ],
      focus: { yards: ['red'], starts: ['red'] },
    },
    {
      id: 'move', title: 'Your turn',
      text: [
        'Type **!roll** to roll the die, then pick a pawn with **!1**–**!4** (the numbers float above your pawns).',
        'The pawn moves exactly that many squares clockwise. Your own pawns may share a square.',
        'If no pawn can move, your turn passes.',
      ],
      focus: { starts: ['red'], track: walk('red', 1, 6) },
    },
    {
      id: 'six', title: 'Rolling a 6',
      text: [
        ...(R.sixExtraTurn ? ['A **6** gives you **another roll** after your move.'] : ['A 6 lets you bring a pawn out, but gives no extra roll in this mode.']),
        ...(R.sixExtraTurn && R.tripleSixForfeit ? ['But a **third 6 in a row** ends your turn at once.'] : []),
      ],
      focus: { yards: ['red'], starts: ['red'] },
    },
    {
      id: 'capture', title: 'Knocking pawns out',
      text: [
        'Land **exactly** on a rival\'s pawn and it is sent **back to its yard**. It needs another 6 to come out again.',
        ...(R.captureBonus ? ['Knocking a pawn out also gives you **another roll**.'] : []),
        'Passing over a pawn does nothing; only landing on it counts.',
      ],
      focus: { track: walk('red', 6, 1), starts: ['green'] },
    },
    R.safeSquares ? {
      id: 'safe', title: 'Safe squares',
      text: [
        'The **star squares** and every **start square** are safe: pawns there cannot be knocked out.',
        'Rival pawns may stand on the same safe square together.',
      ],
      focus: { track: [...SAFE_SQUARES] },
    } : {
      id: 'safe', title: 'No safe squares',
      text: ['In this mode **no square is safe**: stars and start squares can be landed on like any other square.'],
      focus: { track: stars },
    },
    {
      id: 'lane', title: 'Home lane',
      text: [
        `After **${LAST_TRACK} squares**, just before your own start, your pawn turns off into **your coloured home lane** (${LANE_LEN} squares).`,
        'Only your pawns may enter it, so nobody can knock them out there.',
      ],
      focus: { track: [walk('red', LAST_TRACK, 1)[0]], lanes: ['red'] },
    },
    {
      id: 'home', title: 'Reaching home',
      text: [
        'A pawn reaches the **centre** with an **exact roll**. A roll that goes too far cannot be used for that pawn.',
        `Pawns in the centre are finished. Bring all ${n} home to win.`,
      ],
      focus: { lanes: ['red'], homes: ['red'] },
    },
    {
      id: 'colors', title: 'Who plays which colour',
      text: [
        'Every colour has the same path, just started a quarter of the board further on.',
        'Join a seat in the lobby with **!join** (or **!join blue**). Empty seats can be bots.',
      ],
      focus: { colors: COLOR_IDS },
    },
  ];

  // Details for the showcase panel.
  function track(i) {
    const startOf = COLOR_IDS.find((c) => START_OFFSET[c] === i);
    const safe = R.safeSquares && SAFE_SQUARES.has(i);
    return {
      title: startOf ? `${COLOR_NAMES[startOf]} start` : stars.includes(i) ? 'Star square' : `Track square ${i + 1}`,
      subtitle: `Track · square ${i + 1} of ${TRACK_LEN}`,
      text: [
        ...(startOf ? [`${COLOR_NAMES[startOf]} pawns come out here with a 6.`] : []),
        safe ? '**Safe**: pawns here cannot be knocked out.' : 'Not safe: a rival landing here knocks your pawn back to its yard.',
      ],
      table: COLOR_IDS.map((c) => {
        const step = (i - START_OFFSET[c] + TRACK_LEN) % TRACK_LEN;
        return [`${COLOR_NAMES[c]} reaches it after`, step === 0 ? 'its start' : `${step} square${step === 1 ? '' : 's'}`];
      }),
    };
  }
  const lane = (color, k) => ({
    title: `${COLOR_NAMES[color]} home lane`,
    subtitle: `Square ${k + 1} of ${LANE_LEN}`,
    text: [`Only ${COLOR_NAMES[color]} pawns enter it, and nobody can knock them out here.`, `${LAST_TRACK + 1 + k} squares from ${COLOR_NAMES[color]}'s start; ${FINISH - LAST_TRACK - 1 - k} more to the centre.`],
    table: null,
  });
  const yard = (color) => ({
    title: `${COLOR_NAMES[color]} yard`,
    subtitle: `Where ${COLOR_NAMES[color]}'s ${n} pawns start`,
    text: ['A pawn leaves the yard with a **6**, onto the start square with the arrow.', 'Knocked-out pawns come back here.'],
    table: null,
  });
  const home = (color) => ({
    title: `${COLOR_NAMES[color]} home`,
    subtitle: 'The centre',
    text: ['Pawns get here with an exact roll and are finished.', `All ${n} home: ${COLOR_NAMES[color]} is done.`],
    table: null,
  });
  const color = (c) => ({
    title: COLOR_NAMES[c],
    subtitle: `Starts on track square ${START_OFFSET[c] + 1}`,
    text: [`Yard, start square, home lane and home of ${COLOR_NAMES[c]}.`, `A ${COLOR_NAMES[c]} pawn walks ${LAST_TRACK} track squares, then ${LANE_LEN} lane squares, then into the centre: ${FINISH} steps in all.`],
    table: null,
  });

  return { rules: R, chapters, track, lane, yard, home, color, cards: {} };
}
