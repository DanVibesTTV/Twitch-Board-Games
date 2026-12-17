# Stream Board Games — Android app (test builds)

The phone app is the same overlay and the same games, wrapped by [Capacitor](https://capacitorjs.com).
Inside the app the **local bridge** (`bridges/local.js`) is the default: you play by tapping, and
empty seats are filled by bots. There is no chat and no Twitch connection.

## Get a test APK

1. Open the **Actions** tab → **Build Android APK** → the latest run (every PR/push that touches
   the games or `mobile/` builds one; "Run workflow" builds one by hand).
2. Download the `stream-board-games-apk` artifact and unzip it.
3. Copy the `.apk` to the phone and open it. Android asks once to allow installs from that app
   (browser / file manager).

Test builds are signed with the fixed test key in `test-signing/`, so a newer test build installs
over an older one. (Builds made before that key existed were signed with a random key per run:
uninstall that version once.) Before APKs are shared with other people we create a real signing
key once and keep it as a GitHub secret (losing it means users must uninstall).

## Join a stream

**📺 Join a stream** on the game select screen → the streamer's Twitch name → log in with Twitch
(the app shows a code to confirm on twitch.tv/activate; the phone stays logged in). The phone then
follows the streamer's overlay like a joined WiFi phone, over the internet: tap **Join the game** in
the lobby, play your own moves, see only your own cards in Texas Hold 'em. Needs the streamer's
companion app with **Phone players** on, and the session server (`docs/SESSION_SERVER.md`,
default `https://games.danvibes.net`; `?bridge=local&sessionserver=http://127.0.0.1:8790` in a
browser for testing). Patch versions may differ between app and streamer (x.y.*).

## iPhone and any phone's browser: the web app

GitHub Pages publishes the same files under **/app/**
(`https://danvibesttv.github.io/Twitch-Board-Games/app/`), so the app also runs in a phone's
browser. That's the way in for iPhones (no APK, no App Store). Viewers usually arrive through the
stream's short link, `games.danvibes.net/play/<streamer>` (the session server forwards it to
`/app/?streamer=<streamer>`, which opens **Join a stream** with that name filled in).

- **Home screen:** in Safari, *Share → Add to Home Screen*. `build-www.mjs` writes
  `manifest.webmanifest` and the Apple meta tags, so it opens full screen with the dice icon. Safari
  shows a hint about this (`ui/web-app.js`) until it's closed with ×. The home screen copy has its
  own storage, so viewers log in with Twitch once more there.
- **Landscape:** iOS doesn't let a web page lock the rotation, so in portrait a *Turn your phone
  sideways* screen covers the page (phones and small tablets).
- **Background:** iPhones pause the page as soon as another app is in front (the Twitch app, to
  watch). The seat waits 90 s (`graceMs` in `net/lan.js`), and the page reconnects the moment it's
  back (`RelayClient.wake()`). Join a stream suggests Twitch's picture-in-picture on iPhones.
- **Login:** the device code login (twitch.tv/activate) suits a home screen app: Twitch never has
  to send the viewer back to a page. The session server does the Twitch calls (`/api/login/*`).
- **Same-WiFi play** needs the Android app (browsers can't find or host games on the WiFi). Solo
  play with bots works.
- **Testing without an iPhone:** any desktop browser at `/app/` with the window wider than tall;
  for Safari's engine, Playwright's WebKit (`npx playwright install webkit`); for the real thing,
  a cloud iPhone (BrowserStack / LambdaTest trials) or a tester with an iPhone.

## Same-WiFi multiplayer

1. One phone taps **📶 Host a WiFi game** on the game select screen (asks for a name once). It shows
   a **QR code** (tap it to make it bigger; it also sits in every lobby for late joiners).
2. The others join: **🔗 Join a WiFi game → 📷 Scan the QR code** (Google's scanner, no camera
   permission), or scan it with the normal phone camera — the link opens a page on GitHub Pages
   (`join/`) with **Open in the app** (`streamboardgames://join?a=…`) or the APK download. Games on
   the WiFi are also listed, and the address can be typed (e.g. `192.168.1.23`).
3. The host picks a game: everyone connected is seated, empty seats become bots, **Play**.
   Each phone taps its own moves; the others see "Waiting for Alex…". ✕ leaves.

### Table mode (one tablet in the middle of the table)

- **Players here** (lobby): 1–4 people share one screen (hot-seat). Taps count for whoever's turn it
  is; the panel and the Roll button say whose turn it is. **✏️ Names** names players 2–4.
- While hosting, **On this screen: Table only** — the tablet shows the public table and plays no
  seat; everyone plays on their phone. The tablet's screen stays on while hosting.
- Secret-card games (Texas Hold 'em): at most one player on the shared screen; everyone else joins
  with a phone and sees only their own cards (the table only shows card backs).
- Code: `bridges/local.js` (players on this screen, `sendAs`), `ui/hotseat.js` (count + names,
  remembered on the device), `core/qr.js` (QR encoder), `net/lan-link.js` (join links).
- QR scanning and join links need an APK from v0.23 on; older APKs still get the update over the
  air (QR shown on the host, no Scan button) because the JS checks `Lan.features()`.

How it works: the host's phone runs the real game (rules, timers, bots). Every other phone runs an
identical copy, kept in step by tiny messages — which option was chosen plus the dice RNG's
state ("seat N chose option K"). Trivia questions are recorded on the host and sent along.
Phones must run the same app version. Someone who leaves mid-game is replaced by a bot.

- Native side: `mobile/native/LanPlugin.java` (TCP on port 47823 + Android network service
  discovery `_sbgames._tcp`), registered by `prepare-android.mjs`. JS: `net/transport.js`,
  `net/lan.js`, `ui/lan-ui.js`; Session follower mode in `core/session.js`.
- Test in a browser without phones: two tabs of
  `http://127.0.0.1:8765/?bridge=local&lanvia=bc&player=a` and `…&player=b`
  (BroadcastChannel between tabs).
- Android 17 will require a local-network permission for apps targeting it; the app targets
  Android 16 for now.

## Over-the-air updates

New games and fixes reach the app without a new APK:

1. Every push to `main` publishes the app's files to GitHub Pages under `/app/`
   (`version.json`, `files.json` with a SHA-256 for every file, and the files themselves).
2. The app checks that address at start and when you return to game select (at most every
   30 min). If `package.json`'s **version** there is newer than its own, it downloads every file
   into its own storage and checks each checksum.
3. On the game select screen (never mid-game) it switches to the new files and reloads.
   The header shows the running version ("on this device · v0.13.0").

So phones update when the version is bumped — the same moment the desktop companion gets its
release.

- **Shell number** (`"shell"` in `mobile/package.json`): raise it whenever the native side
  changes (a new Capacitor plugin, permissions, `prepare-android.mjs`). Updates built for a newer
  shell are not applied to older APKs; the app says to install the new APK instead.
- **Safety:** a downloaded version only becomes permanent once it has started. If it doesn't
  start, closing and reopening the app brings back the previous version, and that version is not
  tried again automatically. Installing a new APK always returns to the files inside the APK.
- **Forks:** point `"updateUrl"` in `mobile/package.json` at your own Pages site.

## Try it in a browser

`node tools/serve.mjs` in the repo root, then open
`http://127.0.0.1:8765/?bridge=local` (use the browser's device toolbar for a phone-sized,
landscape viewport). `?touch=1` turns on tap-to-play with any other bridge, e.g. `?bridge=dev&touch=1`.

## Build locally (optional)

Needs Node 22+, JDK 21 and the Android SDK (Android Studio).

```sh
cd mobile
npm install
npm run android:init     # once: generates mobile/android and patches it
npm run apk              # → android/app/build/outputs/apk/debug/app-debug.apk
```

`mobile/www` and `mobile/android` are generated and not committed.

## What's in it / what's next

- Touch HUD: tap a game, pick mode and player count, **Play**; tap your move or answer.
  The ✕ button goes back to game select.
- Landscape only; the 3D board gets the space left of the side panel on any aspect ratio;
  safe areas (notches, rounded corners, system bars) via Capacitor's SystemBars plugin.
- On-screen keyboard: the window resizes, but the board keeps its size while you type
  (`renderer/stage.js`). No text fields exist yet — this matters once join codes arrive.
- Three.js is bundled, so bot games work offline. Trivia Champ uses Open Trivia DB when online
  and its built-in questions otherwise.
- Tap pieces on the board (pawns, columns, dice, trivia spaces); a Roll button pops up when you
  can roll.
- Same-WiFi multiplayer (see above).
- Texas Hold 'em: secret hole cards — each phone shows only its own cards; over WiFi the host
  sends every phone its own view (`docs/GAME_API.md`, "Hidden information"). Not available on
  the stream overlay until there is a private screen for the streamer (the dock, planned).
- Not yet: QR code to join, a high-resolution app icon.
