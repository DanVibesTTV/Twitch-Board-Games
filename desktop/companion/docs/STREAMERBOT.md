# Streamer.bot setup

The overlay connects to Streamer.bot's WebSocket server. It reads chat from the `Twitch.ChatMessage` event and runs **two actions** for everything it sends out: chat messages, whispers and predictions. Setup takes about 2 minutes: turn on the WebSocket server and import one file.

## 1. Enable the WebSocket server
Streamer.bot → **Servers/Clients → WebSocket Server**:
- **Auto Start** and **Start Server**: on
- Address `127.0.0.1`, port `8080`, endpoint `/` (the defaults)
- **Authentication: off** (the overlay doesn't support WebSocket passwords yet)

Overlay URL: `https://danvibesttv.github.io/Twitch-Board-Games/?bridge=streamerbot` (add `&port=…` if you changed the port).

## 2. Import the actions (one click)
1. Take `BoardGames.sb` from the `streamerbot` folder next to the app (desktop app: ⚙️ Setup → Streamer mode → **📂 Streamer.bot files**; companion: next to `StreamBoardGames.exe`), or download [`streamerbot/BoardGames.sb`](../streamerbot/BoardGames.sb) (on GitHub, open the file and click the **Download raw file** button).
2. In Streamer.bot, click **Import** at the top.
3. Drag the `.sb` file into the **Import String** field, or open it in a text editor and paste its contents there.
4. Check that you see **BoardGames** with 2 actions, then click **Import**.
5. Open the action `BoardGames · Bridge`, double-click the *Execute C# Code* sub-action and click **Compile** once. The log should say *Compiled successfully*. Then **Save and Compile**.
6. In the same sub-action, make sure **Precompile on application start** is ticked (the pack sets it). That registers the game alert triggers whenever Streamer.bot starts.

That's it. Start a game with at least 2 human players and a prediction opens with every seat as an outcome. It resolves for the winner, or is cancelled (points refunded) if a mod types `!bg stop`.

The pack contains only these two actions: no commands, timers or triggers, and nothing that changes your existing setup.

### Manual setup (if the import doesn't work)
**`BoardGames · Bridge`** handles chat messages, whispers, and creating, locking and cancelling predictions.
1. **Actions** tab → right-click → **Add**. Name: `BoardGames · Bridge` (exactly, including the `·`). No trigger.
2. Sub-Actions → right-click → **Core → C# → Execute C# Code**. Replace the example code with [`streamerbot/BoardGamesBridge.cs`](../streamerbot/BoardGamesBridge.cs) → **Compile** → **Save and Compile**.

**`BoardGames · Resolve`** pays out the prediction.
1. Add an action named `BoardGames · Resolve`. No trigger.
2. Sub-Actions → right-click → **Twitch → Predictions → Resolve Last Prediction**, index `%winnerIndex0%`.

### Updating the pack
If `BoardGamesBridge.cs` changes, re-import the new `.sb`, or paste the new C# into the existing sub-action. To make a new export: select both actions → right-click → **Export**.

## 3. Game alerts as triggers (optional)

Works with Streamer.bot as the overlay's connection (`bridge=streamerbot`, the alerts travel over that connection), **and** with the companion app or the desktop app's Streamer mode as the connection: in the control panel's OBS options tick **Streamer.bot alerts** (set the port if your WebSocket server isn't on 8080) and paste the new overlay URL into OBS. That adds `&sbalerts=1` (and `&sbport=…`): the overlay connects to Streamer.bot's WebSocket server (step 1) only to fire the alert triggers, while chat, chat messages and predictions stay with the companion. Lumia Stream alerts can be on at the same time.

**Where are the files?** `BoardGames.sb`, `BoardGamesBridge.cs` and a short `README.txt` are in the `streamerbot` folder: in the desktop app's install folder (⚙️ Setup → Streamer mode → **📂 Streamer.bot files** opens it), in the companion's download (next to `StreamBoardGames.exe`), and in this repository.

The bridge action also registers **custom triggers** for game moments: a lobby opens, a game starts or ends, trivia answers, poker all-ins, chess captures and more. In any action, right-click **Triggers → Add → Custom → Stream Board Games** and pick one, for example **Game Ended**. The action then runs every time a game ends, with variables like `%winnerName%`, `%gameName%` and `%ranking%`, ready for chat messages, OBS scene changes or sounds.

The full list of triggers and their variables is in [ALERTS.md](ALERTS.md). The triggers appear after the bridge has been compiled once (step 5); after restarting Streamer.bot they're registered again by the precompile option.

## What the overlay sends

| Action | Arguments |
|---|---|
| `BoardGames · Bridge` | `op=chat`, `message` |
| | `op=whisper`, `user`, `message` |
| | `op=predictionCreate`, `title`, `outcomes` (`a\|b\|c`, 2–10), `seconds` |
| | `op=predictionLock` / `op=predictionCancel` |
| | `op=alert`, `alertKey` (e.g. `game_ended`), `alertVars` (`game\|gameName\|…`), plus one argument per variable → fires the custom trigger `boardgames_<alertKey>` |
| `BoardGames · Resolve` | `winnerIndex0` (0-based), `winnerIndex` (1-based), `winnerTitle` |

All arguments are strings. The prediction id is kept in the non-persisted global variable `boardGamesPredictionId`.

## Requirements and limits
- Predictions need an **Affiliate or Partner** channel with Channel Points enabled, and Streamer.bot connected to your *broadcaster* account. You can have one prediction running at a time, with 2–10 outcomes and a betting window of 30 s to 30 min.
- Whispers are sent from your bot account, which needs a verified phone number. Twitch limits whispers to 40 different recipients per day. No game uses whispers yet.

## Troubleshooting
- **The overlay shows "is the Streamer.bot WebSocket server started?"**: check step 1, and that nothing else uses port 8080.
- **The overlay shows "authentication is on"**: turn off WebSocket authentication.
- **No chat messages or predictions**: open Streamer.bot's **Action History**. If the actions don't appear there, they weren't imported or the names don't match exactly. If they appear with errors, check the log and recompile the C# sub-action.
- **The prediction isn't resolved**: check that `BoardGames · Resolve` uses `%winnerIndex0%`, not `%winnerIndex%`.
