# Twitch Board Games

**Turn your Twitch chat into a live 3D game night.**
Nine board, dice, card and trivia games that run as an OBS Browser Source. Viewers play from Twitch chat or their phones, and you run the show from a private dock in OBS.

[![Latest release](https://img.shields.io/github/v/release/DanVibesTTV/Twitch-Board-Games?label=latest%20release)](https://github.com/DanVibesTTV/Twitch-Board-Games/releases/latest)

![Neon Chess capture, a Neon Blackjack round and a Jazzy Dice roll, as they look on stream](docs/media/preview.gif)

### Why add it to your stream?

- **Viewers become players.** They type `!join` and play from chat. Empty seats fill with bots, so a game starts even on a quiet night, and in *Chat vs Streamer* modes the whole chat votes together as one player.
- **Try it in a minute, nothing to install.** Paste one URL into an OBS Browser Source. Want more? The small Windows companion app adds Twitch login, a bot account, Twitch predictions, local stats and one-click updates.
- **Works with your tools.** Connects to **Streamer.bot**, **Lumia Stream**, the companion app's own Twitch login, or read-only chat with no login at all. Wins, chess captures, blackjacks and more send alerts you can hook your own effects to.
- **You stay in control.** The private **OBS Streamer Dock** lets you seat, kick or block viewers in one click; blocked trolls stay out of chat, the phone app and the extension. In *Texas Hold 'em* it also keeps your own cards off stream.
- **More than chat.** Viewers can join from the **Stream Board Games** Android app, with their own secret cards on their phone. A **Twitch extension** is in testing.
- **Something to come back for.** Every game keeps a viewer leaderboard, and a Twitch prediction can open automatically when a game starts.

### Quick start

1. In OBS, add a **Browser Source** (1920×1080) with `https://danvibesttv.github.io/Twitch-Board-Games/?bridge=irc&channel=YOURNAME`
2. Type `!bg play chess` in your chat (or any game id: `ludo`, `tubes`, `four`, `trivia`, `jazzy`, `pokerdice`, `holdem`, `blackjack`, `shit`).
3. Viewers type `!join`. The game starts when the lobby countdown ends, or right away with `!bg start`.

This setup only reads chat. For chat replies, predictions and alerts, pick a connection under [Use it](#use-it).

### The games

| Game | Players | Good for | How it plays |
|---|---|---|---|
| **Neon Chess** | 2 | A focused duel | Real chess in a cyberpunk plaza. Neon 3D pieces with a battle and camera close-up on every capture, or classic glass pieces that are easy to read. Modes: *Blitz* (5 min each), *Rapid* (10 min), *Duel the Streamer*, *Chat vs Streamer*, *Relaxed*. |
| **Megacity Tycoon** | 2–6 | A long main event | A property game on a neon octagon city. Own a whole district (plus its permit) to build apartment towers, or collect one type across the city for tier bonuses, and force-buy rivals' properties with hostile takeovers. Chat votes on city events and backs players. Modes: *Quick* (8 rounds), *Full* (15 rounds), *Classic* (last player standing; save it and continue next stream). |
| **Texas Hold 'em** | 2–6 | A main segment | Secret hole cards on the dock or the phone, 1000 play chips each, rising blinds. Modes: *Tournament*, *Turbo*. |
| **Neon Blackjack** | 2–6 | Fast chat action | Everyone against the dealer: `!bet 50`, then `!hit`, `!stand`, `!double`, `!split`. The minimum bet doubles every 3 rounds; last player with chips wins. Modes: *Full Table*, *Quick*. Play chips only. |
| **S.H.I.T.** *(Streamers Having Intrusive Thoughts)* | 3–8 | A party night | Fill-in-the-blank party cards: everyone answers a black card at the same time, the funniest answer wins. *Classic*: secret hands on your phone, a rotating judge (tap a card to see it big, then Commit). *Viewers Choice*: one shared row on stream, chat votes — no phone needed. Family-friendly cards unless you allow adult content. Best with everyone in a Discord voice chat, or with the card alerts read out by TTS. |
| **Hexagram** | Whole chat / two teams | A quick party round | Wordle-style with 6-letter words and hexagon tiles. *Hive Mind*: the whole chat shares one board, the first valid guess fills the next row. *Team Duel*: Cyan vs Magenta, each row is a team vote. No `!` needed. |
| **Glyph Hunt** | Whole chat | A party with any audience | A word search for everyone: a grid hides themed words and only the blanks are shown. Spot one, type it in chat — no `!` needed. First finder scores. *Everyone plays* (no seats), *Team battle* (Cyan vs Magenta) or *Seated race* (with bots). Your own themes through the word list editor. |
| **Trivia Champ** | 2–6 | A crowd pleaser | Trivial Pursuit style on a sci-fi holo-wheel, with questions from Open Trivia DB. Modes: *Quick* (~8 min), *Standard* (~20 min), *Classic* (~40 min). |
| **Jazzy Dice** | 2–4 | A chill lounge vibe | Five dice on a spinning vinyl record. Hold, reroll and go for JAZZ (five alike). Modes: *Classic*, *Quick* (7 turns), *Chat vs Streamer*. |
| **Poker Dice** | 2–4 | A quick duel | Bone dice on a pirate table. Three rolls for the best poker hand; the round winner takes a doubloon. Modes: *First to 3*, *Quick* (first to 2), *Chat vs Streamer*. |
| **Tubes & Teleporters** | 2–8 | Big, chaotic groups | Snakes and Ladders on a neon grid: teleporters beam you up, tubes suck you down. |
| **Ludo** | 2–4 | A classic rivalry | Roll a 6 to leave the yard, race your pawns home and knock rivals back to start. |
| **Four in a Row** | 2 | A short break | Drop discs from chat and line up four. Modes: *Duel the Streamer*, *Viewer Duel*, *Chat vs Streamer*. |

New games plug in as add-ons and show up in the built-in game browser ([writing a game](docs/GAME_API.md)).

## Use it

### Option A: hosted (no install)
The overlay is published with GitHub Pages:
**https://danvibesttv.github.io/Twitch-Board-Games/**

Paste that URL plus the settings below into an OBS Browser Source. Every push to `main` runs the tests and redeploys.

### Option B: companion app (runs on your PC)
A small program that serves the overlay, logs in to Twitch itself and keeps everything on your PC. You need it if you use neither Lumia Stream nor Streamer.bot but still want chat messages and predictions. It's also handy alongside them:

- **Twitch login built in:** read and write chat, plus Twitch predictions (Affiliate/Partner), with no extra app. Optionally connect your **bot account** so game messages come from the bot instead of you.
- **Stats in a file** on your PC instead of the browser source's cache, with daily backups.
- **Updates from this repo:** the app checks GitHub for new versions and installs them with one click. Your stats and login are kept.
- **Streamer dock** for OBS (see below): your own cards in Texas Hold 'em, your move buttons, and seat controls.

**Windows (no install needed):**
1. Download **`StreamBoardGames-vX.Y.Z-windows-x64.zip`** from the latest [release](https://github.com/DanVibesTTV/Twitch-Board-Games/releases/latest) and extract it somewhere permanent, e.g. `Documents\StreamBoardGames`.
2. Double-click **`StreamBoardGames.exe`**. The first time, Windows may show *"Windows protected your PC"* because the exe isn't code-signed: click **More info → Run anyway**.
3. The control panel opens in your browser (`http://127.0.0.1:8765/panel/`). Click **Log in with Twitch** and confirm the code on twitch.tv.
4. In OBS, add a Browser Source with **`http://127.0.0.1:8765/?bridge=node`**. The panel's OBS section has checkboxes and fields for the game options and builds the URL for you (copy button included).

Keep the exe in its folder: it loads the game files next to it, and updates replace those files.

**Streamer dock (OBS):** in OBS choose **Docks → Custom Browser Docks…**, name it e.g. "Board Games" and use the URL **`http://127.0.0.1:8765/dock/`**. Only you see it:
- In secret-card games (**Texas Hold 'em**) it shows **your own cards** and move buttons; the stream only shows them face down. While a dock is open, Hold 'em can be played on stream: you against bots, plus viewers on their phones (see *Phone players*).
- Seat list with **kick** (lobby: frees the seat; during a game: a bot takes over), **Bot** / **Chat** per seat, bots count, mode, start and stop.
- **Seat a player by Twitch username** in a chosen seat, e.g. whoever is next in your Lumia Stream or Streamer.bot queue. They show up as "not in chat yet" until they write anything in chat.
- **Block** a troll with ⛔ next to their seat: removes them like a kick and keeps them out — no joining, voting or moves from chat, the phone app or the Twitch extension. Blocked viewers are listed in the dock with an **Unblock** button; the list is saved (with the companion app in its file on your PC).
- Every button is an ordinary mod command, so chatbot queues can do the same: `!bg seat 3 username`, `!bg kick 3` (or `!bg kick username`), `!bg block 3` / `!bg block username`, `!bg unblock username`.

**Phone players:** viewers play from their phone instead of chat. Any phone, iPhones included: open the short link the lobby shows, **games.danvibes.net/play/<your name>** (the web app, no install; on an iPhone *Share → Add to Home Screen* makes it open like an app). Or the **Stream Board Games** Android app (download `StreamBoardGames-vX.Y.Z-android.apk` from the [latest release](https://github.com/DanVibesTTV/Twitch-Board-Games/releases/latest), open it on the phone and allow installing apps once; it's a test build, so Android asks to confirm): **📺 Join a stream** → your Twitch name → log in with Twitch once → **Join the game** in the lobby. Each phone shows the table, and in secret-card games like Texas Hold 'em only that player's own cards. Turn it on in the control panel (**Phone players**). It connects through a small *session server* that has to run somewhere the internet can reach; DanVibes runs one on a mini PC at home behind a free Cloudflare Tunnel — setup guide: [`docs/SESSION_SERVER.md`](docs/SESSION_SERVER.md).

**Twitch extension (testing):** viewers play straight from the Twitch player and the Twitch mobile app — Join, their own cards and move buttons, crowd votes. In testing on DanVibes' channel before it opens to other streamers — see [`docs/TWITCH_EXTENSION.md`](docs/TWITCH_EXTENSION.md).

**macOS/Linux (or Windows with Node.js):**
1. Install **Node.js 22 or newer** ([how](#installing-nodejs)).
2. Download this repo (green **Code** button → **Download ZIP**) and extract it somewhere permanent.
3. Open a terminal in the folder and run `npm start` (same as `node app/companion.mjs`). On Windows you can double-click **`Start Board Games.bat`** instead.
4. Continue with steps 3–4 above.

Keep the app's window open while you stream. Details, troubleshooting and how updates work: [`docs/COMPANION.md`](docs/COMPANION.md).

### Option C: host your own copy
- **Fork** this repo, then in your fork go to **Settings → Pages → Source: "GitHub Actions"** and push any commit (or run the workflow from the Actions tab). Your copy goes live at `https://<you>.github.io/Twitch-Board-Games/`.
- **Or just serve the folder** without the companion's extras: `node tools/serve.mjs` (or `npm run serve`), then use `http://127.0.0.1:8765/` instead of the GitHub URL. ES modules don't load from `file://`, so the folder has to be served over http.

### Installing Node.js
Not needed for the Windows exe. Only needed for running the companion app from the source files, or `tools/serve.mjs` (and `npm test` if you work on the code). The hosted URL and GitHub Pages forks need nothing installed.

You need version **22 or newer**; just pick the current **LTS** ("Long Term Support") release.

**Windows**
1. Go to **https://nodejs.org**, download the **LTS** Windows Installer (`.msi`) and run it. Clicking *Next* through the default options is fine.
   *Or*, in a terminal: `winget install -e --id OpenJS.NodeJS.LTS`
2. **Close and reopen** any terminal windows so the `node` command is found.

**macOS**
1. Download the **LTS** macOS Installer (`.pkg`) from **https://nodejs.org** and run it.
   *Or*, with Homebrew: `brew install node`

**Linux**
Use your distro's package manager or the instructions on https://nodejs.org/en/download.

**Check it worked:** open a new terminal and run
```bash
node -v
```
It should print `v22.x.x` or higher.

**Opening a terminal in the folder** (for `npm start` or `node tools/serve.mjs`):
- Windows: open the folder in Explorer, click the address bar, type `cmd` and press Enter (or right-click an empty spot → *Open in Terminal*).
- macOS: right-click the folder in Finder → *New Terminal at Folder*.

**Troubleshooting**
- *"'node' is not recognized"* / *"command not found: node"*: the terminal was opened before Node.js was installed. Close it and open a new one (restart the PC if it still fails).
- *"needs Node.js 22 or newer"*: install the current LTS from nodejs.org over your old version.
- *"Cannot find module …"*: the terminal isn't in the repo folder. Check that the folder you opened contains `index.html` and the `app` and `tools` folders.
- *"Port 8765 is already in use"*: the app is already running in another window (or another program uses the port). Close the other window, or pick another port: `node app/companion.mjs 8766` (then use that port in the URLs).

### Desktop app (test builds)
**Stream Board Games** as an installable app for Windows and Linux (also the Steam Deck): play alone or with friends on one screen against bots, or **📺 Join a stream** to play on a streamer's table from your PC. Window mode, window size, UI scale, sound and updates in **⚙️ Setup**. Download `Stream-Board-Games-Setup-*.exe` or `Stream-Board-Games-*.AppImage` from the [latest release](https://github.com/DanVibesTTV/Twitch-Board-Games/releases/latest). Streamers: **⚙️ Setup → Streamer mode** runs the companion inside the app (same OBS addresses, Dock and Twitch login as `StreamBoardGames.exe`, which it will replace; close the exe first). Details, building and the itch.io browser demo: [`docs/DESKTOP_APP.md`](docs/DESKTOP_APP.md).

### Try it without Twitch
Open the overlay URL with `?bridge=dev` in a normal browser. Use the box at the bottom to chat as anyone:
`!bg play ludo` → `alice: !join red` → `bob: !join` → `!bg start` → `alice: !roll` → `alice: !1`

Lines without a name are sent as the streamer. Names starting with `@` are mods.

Three.js is loaded from jsDelivr (pinned to 0.170.0, see the import map in `index.html`).

## In OBS
Add a **Browser Source** (1920×1080). Use the hosted URL (or your own / `http://127.0.0.1:8765/`) with one of these settings:

| Setup | URL |
|---|---|
| No extra app (chat read-only) | `https://danvibesttv.github.io/Twitch-Board-Games/?bridge=irc&channel=YOURNAME` |
| Lumia Stream | `https://danvibesttv.github.io/Twitch-Board-Games/?bridge=lumia&token=YOUR_LUMIA_API_TOKEN` |
| Streamer.bot | `https://danvibesttv.github.io/Twitch-Board-Games/?bridge=streamerbot` (import `streamerbot/BoardGames.sb` once, see `docs/STREAMERBOT.md`) |
| Companion app | `http://127.0.0.1:8765/?bridge=node` (only while the app runs, see [Option B](#option-b-companion-app-runs-on-your-pc)) |

The hosted page still talks to Lumia / Streamer.bot on your own PC (`127.0.0.1`), so nothing goes through GitHub. Keep the Lumia token out of screenshots: it is part of the URL.

Options: `game=ludo`, `game=tubes`, `game=four`, `game=trivia`, `game=jazzy` or `game=pokerdice` (skip the browser; add `mode=duel` etc. for a game's mode), `turn=30`, `lobby=45`, `vote=15`, `bots=0`, `predictions=0`, `after=lobby` (rematch instead of returning to game select), `prefix=!`, `fps=60`, `volume=0.8`, `mute=1`, `stats=0`, `adult=1` (S.H.I.T. uses its adult card packs instead of the family-friendly ones — set Twitch's content labels while you play), `bg=dark` (dark background instead of transparent; or a solid colour like `bg=102030`).

**Sound:** tick **"Control audio via OBS"** on the browser source so the game shows up in the audio mixer. All sounds are synthesized in code: a classic set (dice rattle, wooden steps, punch, whoosh) and a futuristic set (zaps, teleport, tube slide, win jingle). To use your own recordings, see `sounds/README.md`. In a normal browser, click the page once to enable audio.

## Testing and feedback

Testing it? Please fill in the [feedback form](https://docs.google.com/forms/d/e/1FAIpQLScnVs9sxd3QYG_Et63xIWz-HGwLvjavYeIKdYizL1eo_ljq0A/viewform) (about 5 minutes). More for testers: [docs/TESTERS.md](docs/TESTERS.md).

## Chat commands

| Who | Command | |
|---|---|---|
| everyone | `!join [color]`, `!leave` | take or leave a seat in the lobby |
| player | `!roll`, `!1` … `!9` | act on your turn (the bot plays for you on timeout, and takes over after 3 timeouts) |
| crowd | `!1` … | vote for a chat-controlled seat |
| viewers | `!vote 1` … `!vote 3` | vote on an event that runs while play goes on (Megacity Tycoon's City Council); seated players don't vote |
| viewers | `!back <color>` | back a player, once per game with one switch (Megacity Tycoon); the winner's backers are named as Top Investors |
| everyone | `!bgstats`, `!bgstats me`, `!bgstats <game>` | next leaderboard page on the game select screen; your own stats in chat; jump to a game's board |
| everyone (draw modes) | `!join` | enter the draw; players are picked at random when the lobby closes |
| mods | `!bg play ludo` / `!bg play tubes` / `!bg play four [streamer\|duel\|chat]` / `!bg play trivia [standard\|quick\|classic]` / `!bg play jazzy [classic\|quick\|chat]` / `!bg play pokerdice [match\|quick\|chat]` / `!bg play megacity [quick\|full\|classic]`, `!bg mode <mode>`, `!bg cat …` (trivia categories), `!bg vote`, `!bg start`, `!bg stop`, `!bg menu`, `!bg seat <seat> <username>`, `!bg kick <seat\|username>`, `!bg block <seat\|username>`, `!bg unblock <username>`, `!bg blocked`, `!bg crowd <seat>`, `!bg bot <seat>`, `!bg bots <n>`, `!bg stats reset [game] confirm`, `!bg save`, `!bg resume [game]`, `!bg open`, `!bg rules` (then `!next` / `!previous` / `!close`), `!bg look <look>` (Neon Chess: `neon` or `classic`) | run the show (`!bg bots 6` = bots fill up to 6 seats, `0` = no bots; seats by number or name; `!bg seat` works in the lobby and, during a game, for seats a bot plays) |

While a lobby is open, the board area shows a **How to play** panel with the game's steps, the join call-to-action and a big countdown that turns red in the last 10 seconds. Chat gets reminders at **30 s and 10 s left**, with the seat or entry count. Short countdowns skip the reminders that wouldn't fit.

**Explaining the rules** (Ludo, Megacity Tycoon): in the lobby, `!bg rules` (or **📖 Rules** in the streamer dock) shows the rules on stream page by page, each highlighting what it explains on the board. `!next`, `!previous` and `!close` (streamer and mods, or the dock buttons) turn the pages; joining and the lobby countdown wait until the rules close. In the phone app, tap **?** next to the game name. The same pages, clickable, are in the [Rules showcase](showcase/) for making tutorials.

When at least 2 humans play and the connection supports it (Lumia, Streamer.bot, companion app), a **Twitch prediction** with every seat as an outcome opens at game start. It resolves for the winner, or is refunded if the game is stopped or ends in a draw. A chat-vote seat counts as a player, so *Chat vs Streamer* gets a prediction too.

## Trivia Champ
- **Turn:** `!roll`, then pick a destination (`!1`…). You move exactly the number rolled, you can't step back, and you can turn at an HQ or the hub. You then answer a question in that space's category (`!1`–`!4`, 30 s). A right answer lets you roll again, and on a category HQ it also earns that wedge. A wrong answer or a timeout passes the turn. Roll-again spaces skip the question, and on the hub you pick the category.
- **Winning (Standard/Classic):** with enough wedges, reach the hub and answer a final question. The *next player* picks its category.
- **Categories:** General Knowledge, History, Entertainment (Film + Music + TV + Video Games), Science & Nature, Mathematics, Comics. Mods change them in the lobby with `!bg cat <1-6> <category>` (e.g. `!bg cat 6 sports`), list them with `!bg cat`, and reset with `!bg cat reset`. Choices are saved. Available: general, history, entertainment, science, math, comics, arts, books, film, music, theatre, tv, videogames, boardgames, computers, mythology, sports, geography, politics, art, celebrities, animals, vehicles, gadgets, anime, cartoons.
- **Questions** come from the [Open Trivia Database](https://opentdb.com) (CC BY-SA 4.0, credited on screen). The API allows one request per IP every 5 seconds, so questions start loading as soon as the lobby opens, and unused ones are cached for next time. A session token avoids repeats. If the API can't be reached, a small built-in question set keeps the game going.
- A crowd seat (`!bg crowd <seat>`) works too: chat votes on moves and answers.

## Jazzy Dice
- **Turn:** `!roll`, then up to two more rolls. Between rolls, `!1`–`!5` holds or releases a die (held dice move to the *HELD* lane), and `!roll` rolls the rest. Shortcut: `!keep 135` holds exactly dice 1, 3 and 5 and rolls the others in one go (`!keep` alone rerolls everything).
- **Scoring:** `!score` (or automatically after the third roll), then pick a box with `!1`–`!13`. The scorecard on the board shows what each box would score right now; `!14` goes back to the dice if rolls are left.
- **Boxes:** Ones–Sixes (sum of that number; 63+ in total gives a 35 bonus in Classic), Three/Four of a kind (sum of all dice), Full house 25, Small straight 30, Large straight 40, **JAZZ** (five alike) 50, Chance (sum). Every further JAZZ is worth +100 if your JAZZ box holds 50, and works as a joker (classic rules).
- In *Chat vs Streamer*, chat votes with the same commands; `!keep 135` is the quickest way to vote for a whole move.

## Poker Dice
- **Round:** every player gets one turn (the starting player rotates). `!roll`, hold with `!1`–`!5` or `!keep 135` like in Jazzy Dice, `!roll` again, and `!stand` when you like your hand (the third roll stands automatically).
- **Hands, best first:** five of a kind, four of a kind, full house, straight (9–K or 10–A), three of a kind, two pair, one pair, bust. Ties are decided by the higher faces (A is the skull). The best hand of the round wins a doubloon; tied best hands each get one.
- **Winning:** first to 3 doubloons (2 in *Quick*), as long as nobody else has as many. The ledger on the table shows everyone's hand this round, the hand to beat and the doubloons.

## Hexagram

Find the hidden 6-letter word in 6 guesses. Green = right letter, right place · yellow = in the word, elsewhere · grey = not in it. Viewers type 6-letter words in chat, **without `!`**. On the phone app, tap the word on the on-screen keyboard.

- **Hive Mind** (no seats): one board for the whole chat. The first valid guess after a row opens fills it (short pause between rows). Every new green letter scores 1 for whoever typed it; solving scores 7 minus the rows used. Top viewer wins.
- **Team Duel**: `!join cyan` / `!join magenta` (or just start typing). Each team cracks its own word; every row is a 25-second vote — the most typed word becomes the team's guess. Fewer rows wins the word, best of 3 (or 5). Twitch prediction on the winning team.
- Mods in the lobby: `!bg words 3|5` (also a tappable chip on phones and a button in the dock).
- Words: guesses can be any of ~15,000 real 6-letter words, answers are everyday words only. Slurs and crude words are blocked even as guesses; cheeky words are fine. Word lists are public domain (`core/words/dict/SOURCES.md`).

## Glyph Hunt

A 12×12 grid hides 12 words from one theme; the overlay only shows the theme and a blank (with the length) for each word. Viewers type the words they spot in chat, **without `!`** — the first finder scores the word's length. 3 grids of 3 minutes; hints after a minute. On the phone app, swipe across a word.

- Modes: **Everyone plays** (no seats, no `!join` — the whole chat hunts, the top viewer wins), **Team battle** (`!join cyan` / `!join magenta`, or just start typing to join the smaller team; finds score for your team, with a Twitch prediction on the winning team) and **Seated race** (`!join`, only seated players count, bots fill empty seats).
- Mods in the lobby: `!bg difficulty easy|normal|hard` (→↓ / + diagonals / + backwards), `!bg theme random|custom|<name>`, `!bg themes`.
- **Your own themes:** 37 themes are built in. Add your own (channel in-jokes, emote names, your mods…) or switch built-in ones off in the **word list editor**: companion app → panel → *Word lists*; phone app → 📝 *Word lists* on the game select screen. Your own themes need the companion app (or the phone app): OBS keeps the overlay's saved data separate from your browser, so themes edited in a normal browser don't reach it. *Export* / *Import* moves themes between installs, e.g. to share them with other streamers. Words are 3–12 letters; what you add is up to you (no word filter on your own themes).

## Neon Chess
- **Moving:** pick a piece by its number (`!3` — the pieces that can move get numbers on the board), then the square (`!7`), or `!back`. Or type the whole move: `!e4`, `!Nf3`, `!exd5`, `!O-O`, `!e2e4`, `!e7e8q`. Taps on a phone work the same way. `!resign` gives up.
- **Two looks:** *Neon models* (the default) or *Classic glass*. Switch the stream with the dock's **Look** buttons or `!bg look neon` / `!bg look classic`; the overlay remembers it. Phones and tablets have their own **♟** button in the side panel, so every player can pick what they read best. Only the picture changes, never the game.
  - *Neon models:* King = Syndicate Overlord (visor laser), Queen = Cyber-Assassin (plasma blades), Rook = Bastion Mech (shoulder cannons), Bishop = Technomancer (arc lightning), Knight = Jetpack Soldier (lands on its target), Pawn = Street Runner. Every capture is a battle with a camera close-up.
  - *Classic glass:* traditional pieces in clear glass with a glowing core in the side's colour. They glide and hop; a capture shatters the taken piece, without a close-up.
- **Names:** chat, the move buttons, the log and alerts always use the traditional names (King, Queen, Rook, Bishop, Knight, Pawn). A pawn on the last rank asks which piece it becomes.
- **Clocks:** *Blitz* and *Duel the Streamer* give each side 5 minutes, *Rapid* 10; running out loses (or draws if the other side can't checkmate any more). *Relaxed* has no clock, 90 seconds per step, and the bot moves for you if time runs out. *Chat vs Streamer* has no clock; chat votes the piece, then the square.
- **Draws:** stalemate, the same position three times, 50 moves without a capture or pawn move, too few pieces to mate, or 150 moves each.
- The models are in `games/chess/models/` (made with Modly + UniRig). `python3 tools/optimize-glb.py <file>` shrinks a new model's textures before committing it.

## Megacity Tycoon
- **A turn:** `!roll`, then `!1` to buy the property you land on or `!2` to pass. A card in the middle of the board shows its fees at every level and what it means for you. Landing on a rival's property charges its fee; then `!1` takes it over for 2× its price (not in districts with apartments, and taken-over properties are safe for a round).
- **District control:** own all 4 properties of a district plus its **district permit** (offered on City Levy, square 35, or with a Permit voucher card) to double its fees and build up to 4 apartments per property, evenly: `!build <square>`.
- **Type control:** collect one type (Food & Supply, Cybernetics, Data, Transit) across districts. At 2 / 4 / 6 owned, `!upgrade <type>` unlocks tiers that add +2 / +4 / +8 × the base fee on every property of that type; tier 3 adds a special power.
- **Commercial buildings:** from tier 2 of a type, buy its commercial permit (200) and put one commercial building (150) on one of your squares of that type; at tier 3 upgrade it once (250). It doubles that square's tier bonus (triples it upgraded). It stays with the square when that is sold, traded or taken over, and the price includes it; it stands idle (grey) until the owner has the permit and the tier. `!commercial <type>` buys the permit, `!commercial <square>` builds or upgrades.
- **Bots:** each bot plays its own style (districts, types or balanced; aggressive, steady or passive). Mods in the lobby: `!bg botlevel easy|normal|hard` (also a chip on phones and in the dock).
- **Trading:** one 1-for-1 swap with optional cash, on the Property Exchange (square 20, *Quick*), when passing Payday Uplink (*Full*) or both (*Classic*). Both properties light up on the board while the rival decides.
- **Stakes (*Classic*):** for 600 cr, buy a stake in a rival and take 10% of every fee they collect, apartments and bonuses included (it comes out of their fee). Sold on City Levy and, from round 10, in any build phase (`!stake`). One at a time; after 3 rounds you can switch it to another rival for 300 when passing Payday Uplink. Ends when either player goes bankrupt.
- **Chat:** viewers vote each round's City Council event (`!vote 1`–`!vote 3`, play doesn't pause), pick Glitch cards (`!1`–`!3`) and back players (`!back <color>`); the Backer Wheel gives a backed player double Payday every 3–5 rounds.
- **Money:** each player's cash shows next to their seat; the centre of the board shows the active player's net worth. At the round limit, the highest net worth wins (cash, plus properties, apartments, tiers, commercial buildings and permits at cost).
- **Save and continue:** the game saves itself every round; `!bg save` saves now, `!bg resume megacity` brings it back next stream and the players take their seats back with `!join`. Handy for *Classic*.
- **Two looks:** *Calm city* (the default) shows the 3D city with parked vehicles, and the board is only redrawn when something happens. *City life* adds driving traffic, street lights and billboards, which keeps the graphics card busy all the time. Switch with the dock's **Look** buttons, `!bg look life` / `!bg look calm`, or the 🏙️ button on phones; each screen remembers its own. If the models can't be loaded, the board uses simple shapes.
- **3D models:** all made for this game, see [games/megacity/models/CREDITS.md](games/megacity/models/CREDITS.md).
- `!sell <square>` sells to the bank for half the price. The build phase only appears when there's something to build, upgrade, trade, permit, a commercial building or (in *Classic*) a stake to buy.

## Alerts for Lumia Stream and Streamer.bot

Lobby opened, game started, game ended (with `winnerName`), trivia answers, poker all-ins, chess captures and more can trigger your own automations: lights, sounds, chat messages, scene changes.
- **Lumia Stream:** install the Stream Board Games plugin from the Lumia plugin marketplace. Alerts appear under Alerts → Stream Board Games, with variations per game. Works with any connection (Lumia, companion app or Streamer.bot).
- **Streamer.bot:** the imported bridge action adds custom triggers under **Custom → Stream Board Games**. Only when Streamer.bot is the overlay's connection (`bridge=streamerbot`).

Setup and the full list of alerts and variables: [docs/ALERTS.md](docs/ALERTS.md).

## Viewer stats
The game select screen shows a leaderboard. `!bgstats` turns the page: **most wins across all games**, then **longest winning streak**, then **most wins per game** (a game's page appears once it has results). `!bgstats me` posts your own numbers in chat: wins, games played, best streak, current streak and best game.

- Only human players count; bots and chat-vote seats are never credited.
- Everyone seated at the start has played, even if they leave or go AFK. Leaving can't protect a streak, and a bot playing for you can't win for you.
- A win adds to your streak, a loss resets it, and a draw leaves it unchanged. Games stopped with `!bg stop` aren't recorded.
- Stats are saved in the browser source's own storage (localStorage). They survive OBS restarts, but they belong to that one URL in that one browser: the hosted page and `127.0.0.1` keep separate stats, and clearing the browser source's cache can delete them.
- With the **companion app** (`?bridge=node`) stats go to a file on your PC instead, with daily backups. The first time the overlay connects to the app, stats that browser source already saved for `127.0.0.1:8765` are copied into the file (stats from the hosted GitHub URL live under a different address and stay there).
- Turn stats off with `&stats=0`; mods reset them with `!bg stats reset confirm` (or `!bg stats reset four confirm` for one game).

## What each connection can do

| | Chat in | Chat out | Predictions |
|---|---|---|---|
| `irc` (anonymous) | ✓ | – | – |
| `lumia` | ✓ | ✓ | ✓ |
| `streamerbot` | ✓ | ✓ | ✓ |
| `node` (companion app) | ✓ | ✓ | ✓ |
| `dev` | typed | logged | logged |

Secret cards (Texas Hold 'em) never go through chat: they show on the streamer dock, in the phone app and in the Twitch extension. So every connection works for every game.

## How it's built
A Three.js board with 3D pieces and dice, a DOM HUD, and one bridge interface for Lumia Stream, Streamer.bot, the companion app and anonymous chat. Games are add-ons with their own logic, renderer and manifest.

```
core/        session (lobby, timers, votes, AFK, predictions), commands, registry, rng
bridges/     irc-anon, lumia, streamerbot, dev  → one interface (bridge.js)
renderer/    stage (render-on-demand), unfold (folding board), dice, pieces, view
ui/          HUD (game browser, seats, turn, moves, log, winner)
games/       add-ons: index.json + one folder per game
docs/        GAME_API.md (writing a game), STREAMERBOT.md (Streamer.bot setup)
streamerbot/ BoardGames.sb (Streamer.bot import file) + the C# source of its bridge action
tests/       npm test  (logic + session, runs in Node)
```

## Status
- **Tested live:** Ludo and Tubes & Teleporters in OBS. Twitch predictions work through both Lumia Stream and Streamer.bot.
- **Companion app** (0.8): Twitch login, stats file, one-click updates, OBS URL builder. Tested live.
- **Bot account** (0.9): optional bot for the companion's chat messages (first release delivered through the in-app updater). Tested live.
- **Windows exe** (0.10): `StreamBoardGames.exe`, so streamers don't need Node.js. Built and smoke-tested by GitHub Actions for every release. Tested live.
- **Jazzy Dice** (0.11). Tested live.
- **New in 0.12:** Poker Dice. Jazzy and Poker Dice share their dice code (`core/dice.js`, `renderer/dicerow.js`).
- **Twitch extension:** in testing on DanVibes' channel, with the session server as its backend (see [`docs/TWITCH_EXTENSION.md`](docs/TWITCH_EXTENSION.md)).
