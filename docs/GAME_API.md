# Writing a game add-on

A game is a folder in `games/<id>/` plus one line in `games/index.json`. The core does everything else: lobby, seats, turn timers, AFK bots, crowd votes, predictions and chat.

```
games/
  index.json            ["ludo", "yourgame"]
  yourgame/
    manifest.json
    index.js            export { createGame } and { createRenderer }
    logic.js            rules (no DOM, no Three.js — runs in Node tests)
    renderer.js         Three.js visuals
    thumbnail.svg
```

## manifest.json

| field | meaning |
|---|---|
| `id`, `name`, `tagline`, `version` | shown in the game browser |
| `coreVersion` | core version the game targets; a different major version means the game is skipped |
| `players` | `{ "min": 2, "max": 8, "botFillTo": 4 }`. `botFillTo` (optional) = how many seats bots fill up to by default; mods change it with `!bg bots <n>` |
| `seats` | `[{ "id": "red", "name": "Red", "color": "#e5484d" }, …]`. Viewers type `!join <id>` |
| `needs` | `[]`, or any of `"hiddenInfo"`, `"sendChat"`, `"predictions"`. The game is greyed out if the bridge can't provide them |
| `commands` | short command reference; commands starting with `!bg` are listed as mod commands in the lobby |
| `howTo` | 3–4 short steps shown in the big "How to play" panel while the lobby is open. Commands like `!roll` or `!1–!4` are highlighted automatically. A mode can override it with its own `howTo`. |
| `modes` | optional ways to play, e.g. `[{ "id": "streamer", "name": "Duel the Streamer", "description": "…", "seats": { "red": "host" }, "entry": "draw" }]`. Seat roles: `host` (reserved for the broadcaster) and `crowd` (chat votes). `entry: "draw"` = viewers `!join` a pool and open seats are drawn at random when the lobby closes. The first mode is the default; mods pick one with `!bg play <game> <mode>` or `!bg mode <mode>`. |
| `defaultRules` | passed to `createGame` as `rules` |
| `extension` | optional; `false` keeps the game out of the Twitch extension (casino-style games: Twitch doesn't approve them). The extension then only says the game is played in chat, and ignores its taps. Chat, the dock and the phone app are unaffected. Adult-optional games are off in the extension too while adult content is allowed |
| `lookIcon` | optional emoji for the look button on phones (default ♟) |
| `looks` | optional ways to draw the same game, e.g. `[{ "id": "neon", "name": "Neon models" }, { "id": "classic", "name": "Classic glass" }]` (Neon Chess). Only the picture changes. The first look is the default. Each screen remembers its own choice per game: the overlay switches with `!bg look <id>` or the dock's **Look** buttons, a phone or tablet with its own button in the side panel. The renderer gets the look (see Renderer) |

## Logic: `createGame({ seats, rng, rules })`

`seats` is the list of seat ids in turn order (only the seats in play). Always use `rng` (`rng.int(1, 6)`, `rng.next()`, `rng.pick(arr)`), never `Math.random`, so games can be replayed from their seed.

Return an object with:

```js
{
  state,                 // anything serializable; the renderer reads it
  decision(),            // what happens next, or null when the game is over:
                         //   { seat, kind, prompt, options: [{ label, alias?, data? }] }
                         //   seat = index into `seats`. Chat picks with !1..!n, or !<alias>.
  apply(optionIndex, { elapsedMs }),  // perform it → { events: [...], log: ["text", …] }
                                     // elapsedMs = how long the decision took (for clocks, e.g. chess);
                                     // the same number reaches joined phones, so keep using it deterministically
  botChoice(),           // index the bot (and AFK fallback) would pick
  ranking(),             // seat indices, winner first
  isDraw(),              // optional: true when the game ended without a winner (prediction gets refunded)
}
```

Options can be `disabled: true` (for example a full column). They stay in the list, so `!3` always means option 3; the core rejects disabled picks and the HUD greys them out. With 6 or more options the HUD shows a compact number grid; set `decision.layout = 'list'` to keep the labels.

Options can also be `hidden: true`: they aren't shown and `!<number>` can't pick them, but a game's `command()` hook can (see below). Put them after the visible options so the visible numbers stay 1, 2, 3 … Jazzy Dice uses this for `!keep 135`: 32 hidden "hold exactly these dice and roll" options.

**Everything is a decision.** Rolling dice is a decision with one option (`alias: 'roll'`). The game rolls inside `apply()`. Keep option lists short (ideally 9 or fewer). If a turn has many possibilities, split it into steps, for example "pick a piece" and then "pick a target".

`events` are for the renderer only (for example `{type:'move', …}`). The core passes them through untouched.

### Optional extras

| Export / field | What it does |
|---|---|
| `preload({ manifest, mode })` | called when the lobby opens; start loading data here (Trivia Champ fetches questions) |
| `async prepare({ manifest, mode, rules })` | awaited before `createGame` (max 15 s); whatever it returns arrives as `createGame({ ctx })` |
| `adminCommand(sub, arg, { say, prefix, refresh })` | handle your own `!bg <sub>` commands in the lobby; return `true` if handled, call `refresh()` to redraw the lobby |
| `rulebook(rules)` | the rules as pages, `{ chapters: [{ id, title, text: [...], focus }] }` (see `games/megacity/rules.js`). With it, `!bg rules` shows them in the lobby, drawn by a showcase adapter in `showcase/games/<id>.js` |
| `lobbyInfo()` | `{ chips: [{ color, label, ready }], note }` shown in the lobby panel |
| `game.command(alias, arg)` | map a chat command with an argument to an option index, e.g. `!keep 135` → `('keep', '135')`. Return -1 to fall back to normal alias matching. Can return hidden options; crowd seats vote with it too |
| `game.timeoutChoice()` | what a timeout means for the current decision (e.g. `'timeout'` = wrong answer); return `undefined` to let the bot move |
| `decision.seconds` | time limit for this decision instead of the default turn time |
| `decision.question` | `{ text, category, color, difficulty, final, hq, source }`: the HUD shows a big question card; an `{ type: 'answer', correctIndex, chosen, correct, timeout }` event reveals the result |
| `mode.rules` (manifest) | rules merged over `defaultRules` for that mode |

The HUD also receives each move's events (`session.on('gameEvents')`), so games can drive HUD effects like the answer reveal.

| More extras | What it does |
|---|---|
| `game.resultLine(g)` | a short line shown next to each player on the winning screen, e.g. `"3,420 cr net worth"`, so viewers see why and by how much someone won |
| `game.seatStatus(g)` | a short public line for seat g, e.g. `"1,250 cr"`: shown next to the seat in the HUD, the streamer dock and the Twitch extension, refreshed after every move. Public information only, also in hidden games |
| `decision.hint` | the hint the touch HUD shows on the player's turn (default: "Tap a numbered piece on the board, or a move below") |
| `alerts({ events, decision }, api)` (export) | game-specific alerts for Lumia Stream / Streamer.bot. Called with a move's `events` (after `apply`) and with each new `decision`; return `[{ key, vars }]`. `api.name(seat)` gives the player's plain name, `api.seat(seat)` the seat name. Keys and variables must be listed in `core/alert-list.js`; public information only. See [ALERTS.md](ALERTS.md) |
| `lan` (export) | same-WiFi play, for setup data other phones can't rebuild: `{ hostCtx(ctx, record), spec(ctx), clientCtx(spec, next) }`. Trivia Champ records each question drawn on the host and replays it on the other phones (`games/trivia/lan.js`) |

## Save and continue

Long games can be saved and continued in a later stream. A game opts in with two hooks:

```js
createGame({ seats, rng, rules, saved })  // saved = an earlier game.save(): continue from it
game.save()        // a JSON-safe snapshot of everything the game needs (usually a copy of state)
game.saveLabel()   // optional: shown in lists, e.g. "Round 5 / 8"
```

- The core saves state, not the move list: the snapshot, the RNG state, the rules, the mode and who sat where. The RNG is already set to the saved state when `createGame` runs, so don't draw random numbers when `saved` is given.
- **Auto-save:** after any move whose events include `{ type: 'round' }`, the game is saved. Mods save any time with `!bg save`.
- **One slot per game type:** a new save replaces that game's old one. A game that ends deletes its save; `!bg stop` keeps it.
- **Resume:** `!bg resume` lists the saves, and `!bg resume <game>` opens a resume lobby (`resumeLobbySeconds`, default 60 s). Original players take their seat back with `!join`; other viewers can only take seats a bot played. `!bg open` opens the waiting seats to anyone. When the lobby closes, unclaimed seats become bots.
- Saves live in `core/storage.js` (the companion app's file, or the browser) under `boardgames.saves`. They can't be made or continued in WiFi games, and `prepare()` isn't called on resume (`ctx` is `null`), so games that need setup data must keep it in their snapshot.
- `tests/save-continue.test.mjs` has a small saveable example game (`counter`) and covers the session side. Megacity Tycoon (`games/megacity/`) is the first real game using it.

## Side inputs: votes that don't pause play, and backing a player

Some chat input changes a game without being anyone's move. The game receives it through one hook, called between moves:

```js
game.side(kind, payload)   // → { events, log }, like apply(); may use rng
```

**Side votes** run while play goes on (a city event for the next round, say). Return the open vote from `sideVote()`, or `null`:

```js
game.sideVote()  → { id, prompt, options: [{ label }], seconds?, fallback?, seatedMayVote?, due? }
```

- The core opens a vote whenever a new `id` appears (checked at every decision) and posts it in chat. Viewers vote with `!vote 1`, `!vote 2` …; seated players don't vote unless `seatedMayVote` is set.
- When the time is up: majority wins, ties go to the lowest number, no votes → `fallback` (default 0). The result arrives between two moves as `side('vote', { id, index })`; ignore an `id` that is no longer open. The current decision then starts again, since the result may change its options.
- Set `due: true` when the vote's window is about to end before the timer would (Megacity: the round can end with this turn). The core then closes it right away with the votes so far, before this decision is played, so a game never has to fall back while chat's votes are still waiting.
- `!vote` without a number stays a normal alias, so games can still use it.

**Backing:** with `"backing": true` in the manifest, viewers who aren't seated type `!back <seat>` to back a player, once per game, with one switch. The HUD, dock and Twitch extension show the counts. The game gets `side('backers', { counts })` (one number per game seat) at the next move boundary. When the game ends, the winner's backers are named in chat as Top Investors. `game.canBack(g)` (optional) can refuse a seat, for example a bankrupt one. `!back` without a seat stays a normal alias.

Over WiFi, side inputs reach the other phones like moves (`lanSide` → `followSide`), with the RNG state, so every copy of the game stays the same. `tests/side-inputs.test.mjs` has a small example game.

## Everyone at once: simultaneous decisions

Normally one seat decides at a time. When every player should decide at the same moment (S.H.I.T.: everyone picks an answer card), `decision()` returns a **parallel** decision instead:

```js
decision()  → { seat: null, parallel: true, id: round, seats: [g…], waiting: [g…], prompt, hint, seconds, options: [] }
decisionFor(g) → that seat's own steps: a normal decision { seat: g, parallel: true, id, seats, waiting, options, … } or null
apply(index, { seat: g })   // a move of seat g (index into decisionFor(g).options)
botChoice(g)                // what a bot in seat g picks
timeUp()                    // the shared timer ran out → { events, log } (e.g. random cards for the late ones)
command(alias, arg, g)      // third argument: whose command it is
```

- `seats`: who takes part; `waiting`: who still has to decide (shown as ✓ / … in the HUD). One shared timer (`seconds`) for everyone.
- The Session keeps the decision open while `decision()` returns a parallel decision with the same `id` — a seat may take several steps (look at a card, go back, commit, change its mind). The round moves on as soon as `decision()` returns something else (everyone is done) or the time is up.
- Moves of different seats don't block each other: their animations queue up. Bots answer after a short think. No AFK takeover during simultaneous decisions.
- Each screen gets its own steps: the HUD and the renderer's `showDecision` get `decisionFor(this screen's player)`, every phone gets its own over WiFi / stream sessions, the streamer dock and the Twitch extension show the player's own buttons. The stream shows the public decision.
- Hidden games: `decisionFor(g)` travels to seat g's phone only — it may contain that seat's cards, but nothing of anyone else.
- `botDelayMs` (optional) on the decision sets how long bots think before each move, instead of the Session's `botDelayMs` — for games where bots keep moving while the decision is open (Glyph Hunt: a bot finds a word every few seconds).

## Typing answers without "!": free-text guesses

Word games want chat to type the answer itself ("otter", not "!otter"). Set `freeText` on a simultaneous decision and add `guess()`:

```js
decision()  → { parallel: true, id, seats: [g…] or [], waiting, seconds, freeText: true | { maxLength }, options: [] }
guess(text, { seat, user, elapsedMs })   // → null | { wrong: true } | { events, log }
```

- While that decision is open, every chat message that **isn't a command** goes to `guess()`: Twitch chat, phones and the Twitch extension (their typed text arrives as chat). `text` is the message as typed (trimmed); messages longer than `maxLength` (default 40) never reach the game, so normal chat sentences are skipped.
- `seat` = the guesser's game seat, or `null` when they aren't seated (`seats: []` lets everyone in chat play, no `!join`). `user` = `{ id, login, name }`. The game decides who may guess.
- Return `null` when the message isn't a guess (ignored), `{ wrong: true }` for a wrong guess, or `{ events, log }` when it was right and the game changed. **`null` and `wrong` must not change the game.** Normalize the text yourself (case, spaces, punctuation) — the core passes it unchanged.
- Accepted guesses apply at once (no waiting for a move boundary); their animations queue like simultaneous moves. When `decision()` no longer returns the same `id` (everything found), the round moves on; `timeUp()` ends it when the time runs out.
- **Spam guard:** `guessWrongLimit` wrong guesses within `guessWindowMs` mute that viewer's guesses for `guessMuteMs` (Session config; 4 / 10 s / 10 s). Silent — no chat reply. Blocked viewers (`!bg block`) can't guess.
- Over WiFi, accepted guesses reach the other phones as `lanGuess` → `followGuess`, with the RNG state; wrong guesses are never sent. A follower that refuses a guess the host accepted is out of sync.
- `tests/free-text.test.mjs` has a small example game.
- `touchHint` (optional) on the decision replaces `hint` in the side panel on touch screens (Glyph Hunt: "Swipe across the letters of a word", Hexagram: "Tap a word on the keyboard, then Enter").

**Everyone plays (no seats).** A mode with `"everyone": true` (Glyph Hunt) has nobody to seat: the core puts one chat seat in seat 1 (the game gets `seats: [thatSeatId]`), `!join` does nothing, and the lobby countdown starts as soon as the lobby opens. Use `seats: []` in the free-text decision so every chatter's guess reaches `guess()` with `seat: null`. The winner is a viewer, so the game names them and reports who took part:

```js
winnerLabel()   → 'NightOwl_42' | null   // shown on the winner screen, in chat and in the game_ended alert
viewerResults() → { players: [{ id, name }], winnerId } | null   // viewer stats (played / wins) for chatters without a seat
```

A mode can also set its own `botFillTo` (e.g. `0`), overriding `players.botFillTo`.

**Typing on a phone.** In touch mode `stage.sendText(text)` sends text the way a chat message would (Glyph Hunt: the letters of a swiped word); it doesn't exist on the stream overlay.

## Chat votes without a seat: table decisions

`{ seat: null, crowd: true, options, prompt, seconds }` = a decision that belongs to nobody: everyone in chat votes, seated players included (majority wins, ties at random; no votes → `timeoutChoice()`). `game.canVote(g, index)` (optional) can refuse a seated player's vote, e.g. for their own answer. S.H.I.T.'s *Viewers Choice* picks the funniest answer this way.

## Per-mode needs and secret hands; mature content

- A mode can have its own `needs` (S.H.I.T. *Classic*: `["privateView"]`). If the connection can't provide them, the lobby opens the first mode that works instead (and says so when that mode was asked for by name).
- A mode can set `sharedView` (overrides the manifest's), e.g. *Classic* has secret hands, *Viewers Choice* only a shared row, so chat players can join.
- Games with mature content: manifest `"content": "adult-optional"`. `preload` and `prepare` get `content: 'sfw' | 'adult'` — `'adult'` only when the streamer allowed it (`?adult=1`, the companion panel's *Allow adult content*). Never let chat change it.

## Word games: the word library

`core/words/index.js` is shared by word games (Glyph Hunt, later Hexagram). English only.

```js
import { normalizeWord, checkWords, findInside, findProfanity, WordListStore } from '../../core/words/index.js';
normalizeWord('Ice cream')      // 'ICECREAM' — grid letters, A–Z only
checkWords(list)                // { words: [{ text, letters }], problems: [{ text, problem: 'short'|'long'|'duplicate'|'empty' }] } — 3–12 letters
findInside(words)               // [{ inner, outer, backwards }] — CAKE in CUPCAKE, BUS backwards in SUBWAY: never use both in one grid
findProfanity(letters)          // first blocked word inside a letter string, or null — for letters chance produced (grid filler)
new WordListStore().playable()  // switched-on themes (curated + the streamer's own) with enough usable words
```

- **Curated themes** live in `core/words/themes.js` (37 themes × 30 words). `tests/words.test.mjs` checks every pack: 3–12 letters, no duplicates, no word inside another, none on the profanity list. Run it after adding words.
- **The streamer's own themes:** `WordListStore` (saved as `boardgames.words.v1` through `core/storage.js`) — `add`, `update`, `remove`, `setEnabled` (curated themes can be switched off), `export` / `import` (JSON packs or plain text: first line = theme name, then words by line or comma). Custom words are **not** profanity-checked — that's the streamer's call.
- The profanity list (`core/words/profanity.js`) is a safety net against chance, not a chat filter. Short entries match inside harmless words (GRASS), so only check letters nobody chose.
- **English dictionary** (`core/words/dictionary.js`, loaded on demand, ~100 KB per length — 6 letters for now):
  ```js
  const dict = await loadDictionary(6);   // e.g. in prepare()
  dict.isValid('xystus')    // true  — any real word (ENABLE2K): accept as a guess
  dict.isEveryday('harbor') // true  — common word (12dicts): answers and secret words
  dict.everyday             // sorted array: pick answers with the game RNG
  ```
  Explicit words (`core/words/explicit.js`: slurs, sexual violence, crude sex words) are in neither list — lewd and cheeky words stay. All sources are public domain (`core/words/dict/SOURCES.md`); rebuild with `node tools/build-dictionary.mjs`.

## Your own DOM instead of 3D

A renderer may draw plain DOM into `stage.container` (S.H.I.T. draws text cards that way). Touch taps on it: `stage.tapOption(i)` sends option `i` of the current decision, exactly like a tap on a 3D piece (`stage.touchEnabled` says whether touch play is on).

## Hidden information (secret cards)

Set `"hidden": true` in the manifest and add `"privateView"` to `needs` (a screen only one player sees: the phone app, or the streamer dock in the companion app — there only the streamer gets one, so chat viewers can't be seated). Then also return `viewFor(seat)` from `createGame`:

```js
viewFor(seat)   // what that game seat may see; seat = null → the public view (stream, spectators)
```

- The renderer never gets the real game: `game.state` is `viewFor(<this screen's player>)`. Write the renderer against the view only.
- Over WiFi there is no replay (the RNG state would reveal the deck): the host sends each phone its own view and the public events.
- **Events and log lines are public.** Never put a hidden card in them. Cards that become public (a showdown) may appear in an event.
- `game.state` may hold everything (the deck, every hand); it stays on the host.
- Optional, in the module (`index.js`): `privateSummary(view)` → `{ title, cards: [{ text, red }], board: [...], facts: [[label, value], …] }` for the **streamer dock**, which shows it as the streamer's private panel (Hold 'em: hole cards, board, chips, pot, to call). Without it the dock only shows the move buttons.

**Secret deck, open hands:** if every player sees the same thing and only the deck (or a dealer card) is secret, add `"sharedView": true` and leave `"privateView"` out of `needs`. The game still runs hidden (no replay over WiFi, views only), but chat viewers can be seated without a private screen. Neon Blackjack (`games/blackjack/`) works this way: `viewFor()` returns the same table for everyone, with the dealer's second card as `-1` until it's turned over.

Texas Hold 'em (`games/holdem/`) is the reference: `viewFor` replaces other players' cards with `-1` until a showdown. `tests/holdem.test.mjs` and `tests/lan-hidden.test.mjs` check that no view and no WiFi message ever leaks a hidden card.

## Renderer: `createRenderer(stage, { seats, look })`

`stage` is the shared `Stage` (`stage.scene`, `stage.animate(ms, t => …)`, `stage.wait(ms)`, `stage.frame(size, opts)`, `stage.invalidate()`). Return:

```js
{
  async intro(game),           // board unfold etc. (renderer/unfold.js does the folding board)
  async present(events, game), // animate events; resolve when done (the core waits)
  showDecision(decision, game),// e.g. number badges over choosable pieces (badgeSprite from stage.js)
  dispose(),
  setLook(look),            // optional: the look changed mid-game (manifest "looks"); redraw in the new look
}
```

Rendering is on demand: the loop only runs during `stage.animate()` calls or after `stage.invalidate()`. Avoid endless idle animations. Each one keeps the GPU busy for the whole stream.

Shared helpers:
- `renderer/unfold.js`: folding board intro (square or rectangular via `size`/`depth`, `edgeColor`).
- `renderer/dice.js`: rounded die that lands on a given value and plays the dice sound (`roll(v, { sound: false })` when several dice roll together and you play one rattle). Style it with `faceColor`, `pipColor`, `onePipColor`, `glow`, or paint your own faces with `drawFace(ctx, value, px)` (Poker Dice); `upright: true` lands so letters on the top face read upright; `roughness`, `radius` tune the look.
- `renderer/dicerow.js` + `core/dice.js`: everything for "five dice, three rolls, hold what you like" games. `DiceRow` animates rolls, holding and the 1–5 badges; `core/dice.js` builds the hold step (`holdOptions`, `applyHold`, `keepCommand` for `!keep 135`, `rollDice`) and plans bot moves exactly (`bestKeep(dice, rollsLeft, valueOfHand)`). See Jazzy Dice and Poker Dice.
- `renderer/pieces.js`: lathe pawn and blob shadow.
- `renderer/stage.js`: `blobShadow`, `badgeSprite`, easing.
- `stage.sfx.play(name, opts)`: shared sounds, `dice` (`{ dice: n }` for several at once), `step`, `punch`, `whoosh`, `zap`, `teleport`, `slide`, `win`, `clack`, `correct`, `wrong`, `wedge`, `jazz` (`{ big, pitch }`), `coin`, `thud` (see `renderer/audio.js`; add new synths to `SYNTHS` and a level to `LEVELS`).

## Testing

Logic runs in Node: `npm test`. See `tests/ludo.test.mjs`. A good first test is "bots finish 200 seeded games".
