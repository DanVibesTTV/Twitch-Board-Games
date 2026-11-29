// Every alert the Session can send to Lumia Stream / Streamer.bot, in one place.
// Used by the docs (docs/ALERTS.md), the Lumia plugin manifest (tools/build-lumia-plugin.mjs)
// and the Streamer.bot bridge (its trigger list is checked against this by a test).
//
// Every alert also carries the common variables: game, gameName, mode, modeName.
// Values are plain strings, numbers or booleans. Alerts never contain hidden cards.

export const COMMON_VARS = ['game', 'gameName', 'mode', 'modeName'];

export const ALERTS = [
  { key: 'lobby_opened', title: 'Game Lobby Opened', game: null,
    vars: ['minPlayers', 'maxPlayers', 'joinCommand', 'entry', 'lobbySeconds'],
    message: '{{gameName}} lobby is open — type {{joinCommand}} to play!',
    about: 'A game lobby opened. entry is "seat" (first come) or "draw" (random draw from !join).' },
  { key: 'player_joined', title: 'Player Joined', game: null,
    vars: ['playerName', 'seatName', 'seated', 'entries'],
    message: '{{playerName}} joined {{gameName}}',
    about: 'A viewer took a seat (seatName) or entered the draw (seatName empty, entries = entries so far).' },
  { key: 'game_started', title: 'Game Started', game: null,
    vars: ['players', 'playerCount', 'humanCount', 'botCount'],
    message: '{{gameName}} started: {{players}}',
    about: 'The board appears. players is a comma-separated list ("Alex, Bot, Chat").' },
  { key: 'game_ended', title: 'Game Ended', game: null,
    vars: ['result', 'winnerName', 'winnerSeat', 'winnerIsBot', 'ranking', 'playerCount', 'durationSeconds'],
    message: '{{winnerName}} won {{gameName}}!',
    about: 'A game finished. result is "win" or "draw" (then winnerName is empty). ranking lists everyone, winner first.' },
  { key: 'game_stopped', title: 'Game Stopped', game: null,
    vars: ['durationSeconds'],
    message: '{{gameName}} was stopped',
    about: 'A mod or the streamer stopped a running game (!bg stop).' },

  { key: 'trivia_question', title: 'Question Started', game: 'trivia',
    vars: ['playerName', 'category', 'question', 'difficulty', 'final', 'wedgeQuestion', 'seconds'],
    message: '{{playerName}}: {{category}} question!',
    about: 'A question appears. final = the winning question; wedgeQuestion = a wedge is at stake.' },
  { key: 'trivia_answered', title: 'Question Answered', game: 'trivia',
    vars: ['playerName', 'category', 'correct', 'timeout', 'answer', 'given', 'final'],
    message: '{{playerName}} answered: {{given}}',
    about: 'Any answer, right or wrong. answer = the correct answer, given = what was picked (empty on timeout).' },
  { key: 'trivia_correct', title: 'Correct Answer', game: 'trivia',
    vars: ['playerName', 'category', 'correct', 'timeout', 'answer', 'given', 'final'],
    message: '{{playerName}} got it right: {{answer}}',
    about: 'A right answer.' },
  { key: 'trivia_wrong', title: 'Wrong Answer', game: 'trivia',
    vars: ['playerName', 'category', 'correct', 'timeout', 'answer', 'given', 'final'],
    message: 'Wrong! The answer was {{answer}}',
    about: 'A wrong answer or the time ran out (timeout = true).' },
  { key: 'trivia_wedge', title: 'Wedge Won', game: 'trivia',
    vars: ['playerName', 'category', 'wedges', 'wedgesNeeded'],
    message: '{{playerName}} won the {{category}} wedge ({{wedges}}/{{wedgesNeeded}})',
    about: 'A player earned a wedge.' },

  { key: 'holdem_all_in', title: 'All In', game: 'holdem',
    vars: ['playerName', 'amount'],
    message: '{{playerName}} goes ALL IN ({{amount}})!',
    about: 'A player puts all their chips in (play chips only).' },
  { key: 'holdem_hand_won', title: 'Hand Won', game: 'holdem',
    vars: ['playerName', 'hand', 'amount', 'showdown'],
    message: '{{playerName}} wins {{amount}} chips',
    about: 'A hand was won. hand = the winning hand name at a showdown, empty when everyone else folded.' },
  { key: 'holdem_player_out', title: 'Player Out', game: 'holdem',
    vars: ['playerName', 'place'],
    message: '{{playerName}} is out in place {{place}}',
    about: 'A player lost their last chip.' },

  { key: 'chess_capture', title: 'Capture', game: 'chess',
    vars: ['playerName', 'side', 'move', 'piece', 'captured'],
    message: 'The {{piece}} takes the {{captured}}!',
    about: 'A piece was captured. side is "Cyan" or "Magenta" (the capturing side).' },
  { key: 'chess_check', title: 'Check', game: 'chess',
    vars: ['playerName', 'side', 'move', 'piece', 'defender'],
    message: 'Check on {{defender}}!',
    about: 'A move gives check (checkmate ends the game instead: game_ended).' },
  { key: 'chess_promotion', title: 'Promotion', game: 'chess',
    vars: ['playerName', 'side', 'move', 'piece', 'promotedTo'],
    message: 'A Runner becomes a {{promotedTo}}!',
    about: 'A Runner (pawn) reached the last rank.' },
];

export const GAME_NAMES = { trivia: 'Trivia Champ', holdem: "Texas Hold 'em", chess: 'Neon Chess' };
