# Desktop app and itch.io demo

One installable app (`desktop/`, Electron) for everyone: players, viewers and streamers. It will
replace the companion's `StreamBoardGames.exe`. The window shows the same game files as
the Android app and the web app (`mobile/build-www.mjs`), so every game works the same everywhere.
The shell comes from Megacity Tycoon - Standalone (`desktop/main.js` there): window modes,
resolution, `settings.json`, the installer and in-app updates.

## Status

| Phase | What | State |
|---|---|---|
| 1 | Desktop app for players and viewers: play alone or hot-seat with bots, **Join a stream**, ⚙️ Setup (window mode, window size, UI scale, sound, updates), the viewer's Twitch login stored encrypted | ✅ built |
| 1 | itch.io browser demo (play against bots) | ✅ built |
| 2 | **Streamer mode**: the companion server inside the app (OBS browser source and Dock at the same addresses), the control panel in its own app window, the same data folder as the companion (logins and settings carry over) | ✅ built |
| 3 | Replace `StreamBoardGames.exe` (after a release or two side by side) | ⏳ later |
| later | Join codes for closed sessions (the streamer plays only with the viewers who got the code; the streamer's name stays the open way in) · same-WiFi play on desktop · "pass the screen" for secret-card games in hot-seat | 💡 |

## Streamer mode

⚙️ **Setup → Streamer mode** runs the companion inside the app: the same server as
`StreamBoardGames.exe` (`app/server.mjs`, copied to `desktop/companion/` when building), on the
same port (8765, or the port set in the companion's `settings.json`) with the same data folder
(`%APPDATA%\TwitchBoardGames`). So OBS browser sources, the Dock, the Twitch and bot logins,
Phone players, stats and word lists all carry over; nothing changes in OBS.

- Setup shows the OBS overlay and dock addresses (Copy buttons) and **🎥 Open control panel**:
  the companion's panel in its own window (Twitch login, bot account, Phone players, overlay
  options including Lumia and Streamer.bot alerts). Its links open in the browser.
- **📂 Streamer.bot files** opens the install folder's `streamerbot\` folder: `BoardGames.sb`
  (the import), `BoardGamesBridge.cs` and a read-me (`docs/STREAMERBOT.md`).
- It stays on: the next start of the app starts it again. Untick it to stop it (frees the port).
- **Close `StreamBoardGames.exe` first.** Both use port 8765; if it's taken, Setup says so, with
  **Try again**.
- Updates come with the app (Setup → Check for updates); the companion's own updater is off
  inside the app, and its panel says so. A settings change that needs a restart restarts only
  the server, not the app.
- Closing the game window ends the app, and the companion saves its data first.

Inside, `startServer({ embedded })` (`app/server.mjs`) never ends the process: a restart calls
`embedded.onExit(75)` and the app starts the server again; `stop()` ends it cleanly; a busy port
throws a readable error. Tested in `tests/companion-server.test.mjs`.

## Run and build

```
cd desktop
npm install            # once: Electron, electron-builder, Three.js
npm start              # copies the game into desktop/game/ and opens the app
node build.mjs win     # dist/Stream-Board-Games-Setup-<version>.exe (on Windows)
node build.mjs linux   # dist/Stream-Board-Games-<version>.AppImage (Linux, Steam Deck)
node build.mjs dir     # the unpacked app folder only
```

The version is the repository's (`package.json`), so the app, the overlay and the phone app carry
the same number (Join a stream compares them). GitHub Actions (**Build desktop app**) builds both
on every PR that touches the app or the games, and attaches them to each release
(`release.yml` → `build-desktop.yml`).

**Installer:** a setup wizard with choices: *for anyone using this computer* (Program Files,
asks for admin) or *only for me* (no admin), then the folder. Start menu and desktop shortcuts.
Settings and the Twitch login live in `%APPDATA%\stream-board-games` (Linux:
`~/.config/stream-board-games`), outside the install folder, so updates and reinstalls keep them.
Not code-signed yet: Windows SmartScreen warns on first run (**More info → Run anyway**).

**Updates:** ⚙️ Setup → **Check for updates** looks at this repository's latest release
(`latest.yml` / `latest-linux.yml`), shows what's new, and installs on **Update now**. Nothing
happens on its own. Off when running from source, in the unpacked folder, and in itch.io/Steam
builds (`node build.mjs win --itch`: the itch app updates those).

## How it fits together

| File | What it does |
|---|---|
| `desktop/main.js` | the window, `app://game/` (serves `desktop/game/`), window modes, zoom, settings, encrypted login, links open in the browser, Streamer mode (starts/stops/restarts the companion, the control panel window) |
| `desktop/preload.cjs` | `window.boardgamesDesktop`: the only bridge between the page and the app |
| `desktop/display.js` | settings and their defaults, resolutions, automatic UI scale (pure, tested in `tests/desktop-settings.test.mjs`) |
| `desktop/updater.js` | Check for updates (electron-updater, GitHub Releases) |
| `desktop/prepare.mjs`, `build.mjs`, `electron-builder.yml` | building (`prepare.mjs` copies the game to `game/` and the companion to `companion/`) |
| `ui/setup.js` | ⚙️ Setup on the game select screen: display and updates in the desktop app, sound everywhere |
| `main.js` | `desktop` / `isDemo` / `isWebApp`: what each kind of copy shows |

The page never gets Node or Electron: `contextIsolation`, `sandbox`, no `nodeIntegration`. Only
https links open, and only in the default browser. The viewer's Twitch login is encrypted with
the system's key store (Windows DPAPI, macOS Keychain, Linux keyring); without one (Linux with no
keyring) it's kept for the run only and never written in plain text.

## itch.io demo

The web app cut down to **one player against bots**: no Join a stream, no WiFi games, no hot-seat.
A line next to ⚙️ Setup says what the full version adds and links to it.

```
cd mobile && npm install && cd ..                       # once, for Three.js
node tools/build-itch.mjs https://<you>.itch.io/<page>  # the full version's page for the link
```

→ `dist/stream-board-games-demo-<version>.zip` (about 180 files, 9 MB; itch.io allows 1000 files
and 500 MB). GitHub Actions builds it too, with the link from the repository variable `ITCH_PAGE`.

On itch.io (the same project as the downloads, or its own): **Edit game → Kind of project: HTML**
→ upload the zip → tick **This file will be played in the browser** → *Embed options*: viewport
**1280 × 720**, **Fullscreen button** on, *Mobile friendly* on with **Landscape** orientation.
**Automatic uploads:** every release pushes the Windows installer, the Linux AppImage and the
demo to [danvibes.itch.io/stream-board-games](https://danvibes.itch.io/stream-board-games) with
butler (job `itch` in `build-desktop.yml`; channels `windows`, `linux`, `html5`; needs the secret
`BUTLER_API_KEY`). For an existing release: **Actions → Build desktop app → Run workflow** with
its tag (e.g. `v0.37.0`). After the first push, tick *This file will be played in the browser*
on the html5 upload once.
