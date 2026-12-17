# Game alerts (Lumia Stream and Streamer.bot)

Stream Board Games sends an alert at moments worth reacting to: a lobby opens, a game starts, someone wins, a trivia answer is right or wrong, a poker player goes all in. Lumia Stream and Streamer.bot can turn them into lights, sounds, chat messages, OBS scene changes or anything else they do.

Alerts only ever contain public information: never a hidden card.

## Lumia Stream

1. Install **Stream Board Games** from the Lumia Stream plugin marketplace (Lumia Stream 9 or newer).
2. Keep the plugin enabled. It listens on your PC only: `127.0.0.1`, port **39250** (changeable in the plugin settings).
3. Overlay URL:
   - with Lumia as the chat connection (`bridge=lumia`), alerts are on automatically;
   - with the companion app (`bridge=node`) or Streamer.bot, add `&lumiaalerts=1` (the companion's OBS URL builder has a **Lumia Stream plugin alerts** switch);
   - a different port: add `&lumiaport=<port>`; turn alerts off: `&lumiaalerts=0`.
4. In Lumia, open **Alerts → Stream Board Games**, turn on the alerts you want and set what happens.

Variables are used like `{{winnerName}}`. The lobby, start and end alerts have a **variation per game**; trivia alerts vary by **category**; chess captures by the **captured piece**. The plugin also keeps four variables up to date: `current_game`, `current_players`, `last_game`, `last_winner`.

## Streamer.bot

Two ways, the same triggers either way:
- **Streamer.bot is the chat connection** (`bridge=streamerbot`): alerts go over that connection, nothing else to switch on.
- **Another connection reads chat** (the companion app or the desktop app's Streamer mode, `bridge=node`; also Lumia or read-only IRC): add `&sbalerts=1` to the overlay URL. The companion's control panel has a **Streamer.bot alerts** switch in its OBS options, with the WebSocket port (`&sbport=<port>` if it isn't 8080). The overlay then connects to Streamer.bot's WebSocket server only to fire the alerts. Lumia and Streamer.bot alerts can both be on.

Import (or re-import) `streamerbot/BoardGames.sb` as described in [STREAMERBOT.md](STREAMERBOT.md). The bridge action registers one custom trigger per alert: in any action, **Triggers → Add → Custom → Stream Board Games**. Variables are used like `%winnerName%`. Each alert's event name is `boardgames_<key>`.

## All alerts

Every alert has these variables: `game`, `gameName`, `mode`, `modeName` (`game` is the short id like `trivia`).

### Every game

| Alert (key) | When | Variables |
|---|---|---|
| **Game Lobby Opened** (`lobby_opened`) | A game lobby opened. entry is "seat" (first come), "draw" (random draw from !join) or "everyone" (no seats — the whole chat plays, e.g. Glyph Hunt). | `minPlayers`, `maxPlayers`, `joinCommand`, `entry`, `lobbySeconds` |
| **Player Joined** (`player_joined`) | A viewer took a seat (seatName) or entered the draw (seatName empty, entries = entries so far). | `playerName`, `seatName`, `seated`, `entries` |
| **Game Started** (`game_started`) | The board appears. players is a comma-separated list ("Alex, Bot, Chat"). | `players`, `playerCount`, `humanCount`, `botCount` |
| **Game Ended** (`game_ended`) | A game finished. result is "win" or "draw" (then winnerName is empty). ranking lists everyone, winner first. | `result`, `winnerName`, `winnerSeat`, `winnerIsBot`, `ranking`, `playerCount`, `durationSeconds` |
| **Game Stopped** (`game_stopped`) | A mod or the streamer stopped a running game (!bg stop). | `durationSeconds` |
| **Other Game Event** (`game_event`) | Fallback for an alert your Lumia plugin or Streamer.bot import does not know yet (it came with a newer overlay). event = the alert key, eventTitle and eventText = its name and ready-made message; its own variables come along too. Lumia varies it by event. After updating the plugin or import, that alert arrives as itself. | `event`, `eventTitle`, `eventText`, `playerName` |

### Trivia Champ

| Alert (key) | When | Variables |
|---|---|---|
| **Question Started** (`trivia_question`) | A question appears. final = the winning question; wedgeQuestion = a wedge is at stake. | `playerName`, `category`, `question`, `difficulty`, `final`, `wedgeQuestion`, `seconds` |
| **Question Answered** (`trivia_answered`) | Any answer, right or wrong. answer = the correct answer, given = what was picked (empty on timeout). | `playerName`, `category`, `correct`, `timeout`, `answer`, `given`, `final` |
| **Correct Answer** (`trivia_correct`) | A right answer. | `playerName`, `category`, `correct`, `timeout`, `answer`, `given`, `final` |
| **Wrong Answer** (`trivia_wrong`) | A wrong answer or the time ran out (timeout = true). | `playerName`, `category`, `correct`, `timeout`, `answer`, `given`, `final` |
| **Wedge Won** (`trivia_wedge`) | A player earned a wedge. | `playerName`, `category`, `wedges`, `wedgesNeeded` |

### Texas Hold 'em

| Alert (key) | When | Variables |
|---|---|---|
| **All In** (`holdem_all_in`) | A player puts all their chips in (play chips only). | `playerName`, `amount` |
| **Hand Won** (`holdem_hand_won`) | A hand was won. hand = the winning hand name at a showdown, empty when everyone else folded. | `playerName`, `hand`, `amount`, `showdown` |
| **Player Out** (`holdem_player_out`) | A player lost their last chip. | `playerName`, `place` |

### Neon Blackjack

| Alert (key) | When | Variables |
|---|---|---|
| **Blackjack!** (`blackjack_blackjack`) | A player was dealt Ace + ten-value card. win = what it pays at 3:2 (0 when the dealer has blackjack too: push). | `playerName`, `bet`, `win` |
| **Big Win** (`blackjack_big_win`) | A player won at least 5 times the minimum bet in one round (all their hands together). chips = their stack afterwards. | `playerName`, `amount`, `chips` |
| **Dealer Busts** (`blackjack_dealer_bust`) | The dealer went over 21. winners = how many hands got paid. | `dealerTotal`, `winners` |
| **Player Out** (`blackjack_player_out`) | A player lost their last chip. | `playerName`, `place` |

### Neon Chess

| Alert (key) | When | Variables |
|---|---|---|
| **Capture** (`chess_capture`) | A piece was captured. side is "Cyan" or "Magenta" (the capturing side). | `playerName`, `side`, `move`, `piece`, `captured` |
| **Check** (`chess_check`) | A move gives check (checkmate ends the game instead: game_ended). | `playerName`, `side`, `move`, `piece`, `defender` |
| **Promotion** (`chess_promotion`) | A pawn reached the last rank. | `playerName`, `side`, `move`, `piece`, `promotedTo` |

### S.H.I.T.

Made for text to speech: in Lumia, give a command for these alerts a **TTS** step with the message `{{prompt}}` / `{{answer}}` (turn on *Wait for TTS* so answers are read one after another); in Streamer.bot, add a TTS action using `%prompt%` / `%answer%`. The cards then read themselves.

| Alert (key) | When | Variables |
|---|---|---|
| **Round Started (prompt card)** (`shit_round_started`) | A new black card. prompt is ready for text to speech (blanks read as "blank"), promptText has "_" for blanks. pick = cards to play (1 or 2). judgeName = who judges ("Chat" in Viewers Choice). | `round`, `prompt`, `promptText`, `pick`, `judgeName` |
| **Answer Revealed** (`shit_answer`) | One per answer while they are revealed (anonymous), a few seconds apart. answer = the black card filled in with the white card(s), ready for text to speech. | `index`, `total`, `answer`, `cards` |
| **Round Won** (`shit_round_won`) | The judge (or chat) picked the funniest answer. playerName = its player(s), score = their points now. | `playerName`, `answer`, `score`, `judgeName` |

### Glyph Hunt

| Alert (key) | When | Variables |
|---|---|---|
| **Grid Started** (`glyph_grid_started`) | A new grid appears. theme = its theme (the words themselves stay secret), round of rounds (3 grids per game), difficulty easy / normal / hard. | `round`, `rounds`, `theme`, `wordCount`, `difficulty` |
| **Word Found** (`glyph_word_found`) | Someone found a hidden word first. points = the word's length, score = their total now (in Team battle: the team's total), wordsLeft = words still hidden in this grid, team = "Team Cyan" / "Team Magenta" in Team battle (else empty). | `playerName`, `word`, `points`, `score`, `wordsLeft`, `team` |
| **Grid Done** (`glyph_grid_done`) | A grid ended (all words found or time up). missed = the words nobody found (comma-separated, empty if none). last = the final grid (then Game Ended follows). leaderName = the leading player, or team in Team battle. | `round`, `rounds`, `last`, `theme`, `found`, `total`, `missed`, `leaderName`, `leaderScore` |

The winner comes with **Game Ended**: in *Everyone plays* `winnerName` is the top viewer, in *Team battle* "Team Cyan" / "Team Magenta". Joining a team sends **Player Joined** (`seatName` = the team).

### Hexagram

| Alert (key) | When | Variables |
|---|---|---|
| **Word Started** (`hexagram_word_started`) | A new word to crack (Team Duel: both teams get theirs). round of words = which word of the game. | `round`, `words` |
| **Word Done** (`hexagram_word_done`) | A word ended. answer = the word (Team Duel: both, "HARBOR / PICKLE"). solved = someone cracked it; winnerName = who solved it (Hive Mind), the team that won the word or "Tie" (Team Duel). rows = rows used. last = the final word (then Game Ended follows). | `round`, `answer`, `solved`, `winnerName`, `rows`, `last` |

### Megacity Tycoon

| Alert (key) | When | Variables |
|---|---|---|
| **Hostile Takeover** (`megacity_takeover`) | A player bought a rival's property out from under them. | `playerName`, `fromName`, `property`, `district`, `cost` |
| **Bankruptcy** (`megacity_bankrupt`) | A player went broke. creditorName = who collects what was left (amount), empty when the bank does. playersLeft = players still in. | `playerName`, `creditorName`, `amount`, `playersLeft` |
| **Backer Wheel** (`megacity_wheel`) | The Backer Wheel picked a winner (chance by chat backing). tickets = the winner's tickets, totalTickets = all tickets. | `playerName`, `tickets`, `totalTickets` |
| **City Council Event** (`megacity_council`) | A City Council event takes effect for the round. event = its short id (rentcap, construction, taxholiday, transitstrike, dataleak, foodshortage, crackdown, goldrush). | `event`, `eventText` |
| **Jackpot or Bust** (`megacity_jackpot`) | The Glitch coin flip landed. call and result are "Heads" or "Tails"; win = chat called it right; amount is 200 or -100. | `playerName`, `call`, `result`, `win`, `amount` |
| **Trade Accepted** (`megacity_trade`) | A property trade went through. cash = credits playerName paid on top (negative: received). | `playerName`, `partnerName`, `got`, `gave`, `cash` |
| **Stake Bought** (`megacity_stake`) | Classic mode: a player bought (or switched, switched = true) a stake: from now on they take 10% of every fee targetName collects. Needs the next Lumia plugin release; until then Lumia gets it as Game Event. | `playerName`, `targetName`, `cost`, `switched` |

## Plugin versions and updates

The overlay updates often; the Lumia plugin only now and then, because every plugin update goes through Lumia's marketplace review. They don't have to match:

- When the overlay sends an alert your plugin doesn't know yet, it arrives as **Other Game Event** (`game_event`) with `event` set to the alert's key, `eventTitle`/`eventText` set to its name and ready-made message, and all its own variables. Turn on Other Game Event and use its variations (one per alert key) to react to new alerts right away. After the next plugin update the alert shows up under its own name.
- The same goes for Streamer.bot: an older import fires **Other Game Event** for alerts it doesn't list. Re-import `BoardGames.sb` to get the new triggers.
- New variables on an existing alert reach older plugins too; Lumia just doesn't list them in the variable picker until the update.
- Alert keys and variables are never renamed or removed, so an alert you set up keeps working across versions.

## For game authors


A game adds its own alerts with an optional `alerts` export (see [GAME_API.md](GAME_API.md)) and lists them in `core/alert-list.js`, which feeds this page's table, the Lumia plugin's manifest (`node tools/build-lumia-plugin.mjs --manifest`, which also records the key in `core/alert-keys.json`) and the Streamer.bot trigger table (`streamerbot/BoardGamesBridge.cs`, then `node tools/update-streamerbot-pack.mjs`; tests check both). Keys are permanent: a shipped key can't be removed or renamed.

Releasing the Lumia plugin: its version is in `lumia-plugin/package.json`, separate from the overlay's. Bump it only when submitting to the marketplace (at most about once a week, bundling the alerts added since), then run `node tools/build-lumia-plugin.mjs` and upload `dist/stream-board-games-<version>.lumiaplugin`. Every overlay release also attaches the current plugin build.
