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

Streamer.bot alerts only fire when Streamer.bot is the overlay's chat connection (`bridge=streamerbot`): the overlay sends them through that connection. With the companion app or Lumia as the connection, use the Lumia plugin instead.

Import (or re-import) `streamerbot/BoardGames.sb` as described in [STREAMERBOT.md](STREAMERBOT.md). The bridge action registers one custom trigger per alert: in any action, **Triggers → Add → Custom → Stream Board Games**. Variables are used like `%winnerName%`. Each alert's event name is `boardgames_<key>`.

## All alerts

Every alert has these variables: `game`, `gameName`, `mode`, `modeName` (`game` is the short id like `trivia`).

### Every game

| Alert (key) | When | Variables |
|---|---|---|
| **Game Lobby Opened** (`lobby_opened`) | A game lobby opened. entry is "seat" (first come) or "draw" (random draw from !join). | `minPlayers`, `maxPlayers`, `joinCommand`, `entry`, `lobbySeconds` |
| **Player Joined** (`player_joined`) | A viewer took a seat (seatName) or entered the draw (seatName empty, entries = entries so far). | `playerName`, `seatName`, `seated`, `entries` |
| **Game Started** (`game_started`) | The board appears. players is a comma-separated list ("Alex, Bot, Chat"). | `players`, `playerCount`, `humanCount`, `botCount` |
| **Game Ended** (`game_ended`) | A game finished. result is "win" or "draw" (then winnerName is empty). ranking lists everyone, winner first. | `result`, `winnerName`, `winnerSeat`, `winnerIsBot`, `ranking`, `playerCount`, `durationSeconds` |
| **Game Stopped** (`game_stopped`) | A mod or the streamer stopped a running game (!bg stop). | `durationSeconds` |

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
| **Promotion** (`chess_promotion`) | A Runner (pawn) reached the last rank. | `playerName`, `side`, `move`, `piece`, `promotedTo` |

### S.H.I.T.

Made for text to speech: in Lumia, give a command for these alerts a **TTS** step with the message `{{prompt}}` / `{{answer}}` (turn on *Wait for TTS* so answers are read one after another); in Streamer.bot, add a TTS action using `%prompt%` / `%answer%`. The cards then read themselves.

| Alert (key) | When | Variables |
|---|---|---|
| **Round Started (prompt card)** (`shit_round_started`) | A new black card. prompt is ready for text to speech (blanks read as "blank"), promptText has "_" for blanks. pick = cards to play (1 or 2). judgeName = who judges ("Chat" in Viewers Choice). | `round`, `prompt`, `promptText`, `pick`, `judgeName` |
| **Answer Revealed** (`shit_answer`) | One per answer while they are revealed (anonymous), a few seconds apart. answer = the black card filled in with the white card(s), ready for text to speech. | `index`, `total`, `answer`, `cards` |
| **Round Won** (`shit_round_won`) | The judge (or chat) picked the funniest answer. playerName = its player(s), score = their points now. | `playerName`, `answer`, `score`, `judgeName` |

## For game authors

A game adds its own alerts with an optional `alerts` export (see [GAME_API.md](GAME_API.md)) and lists them in `core/alert-list.js`, which feeds this page's table, the Lumia plugin's manifest (`node tools/build-lumia-plugin.mjs --manifest`) and the Streamer.bot trigger list (`streamerbot/BoardGamesBridge.cs`; a test checks it).
