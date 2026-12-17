# Twitch extension: Stream Board Games

Viewers play straight from the Twitch player or the Twitch mobile app: their own seat, their own cards and big buttons for their moves, no extra app. The design study (views, mobile layout, review rules) is the Doc *Twitch Extension design study*; this file covers what's built and how to set it up.

## Status

| Part | State |
|---|---|
| Session server: `/ws/ext`, Twitch token check, load stats | ✅ built (0.19.0) |
| Overlay: controller snapshots for extension viewers | ✅ built (0.19.0) |
| Extension front end (video component, panel, mobile, config page), zip build | ✅ built (0.20.0) |
| Hosted Test on DanVibes' channel (desktop + Twitch app) | ⏳ next |
| Hosted test with allowlisted streamers | ⏳ after that |
| Twitch review | ⏳ later |

## Decisions

| Question | Decision |
|---|---|
| Name | Stream Board Games |
| Who may install it | Allowlist first; streamers sign up in the *Stream Board Games* category on DanVibes' Discord |
| Identity | Viewers must share their Twitch identity to **join**; without it they can watch the controller (turn, seats, votes) but not play |
| Phone app | Stays; *Join a stream* works as before, side by side with the extension |
| Bits | None for now; maybe harmless extras later (flash the board, cheer a player) |
| Server load | Watch the N100 during the test run with `/stats` |
| Review | DanVibes streams during the review window |
| Casino-style games | Not in the extension (Twitch review, Dec 2026: no gambling games, 13+ on mobile). Neon Blackjack, Texas Hold 'em and Poker Dice have `"extension": false` in their manifest: the extension only says *This one is played in chat* and ignores taps. Chat, the dock and the phone app still play them. Adult-optional games (S.H.I.T.) are off in the extension too while adult content is allowed. No betting words anywhere in the extension or its listing |

## How it works

```
viewer's Twitch (extension iframe) ──wss /ws/ext──► session server ──relay──► overlay in OBS (LanHost)
                                    JWT from Twitch    checks the JWT          Session.controllerState(user)
```

1. The extension gets a signed token from Twitch (`window.Twitch.ext.onAuthorized`). It contains the channel, an opaque viewer id and, once the viewer shares their identity, their Twitch user id.
2. It connects to `/ws/ext` and sends `{t:'auth', jwt, helixToken}`. The server checks the signature with the extension secret (HS256), the expiry and the role, finds the session of that channel (opened by the streamer's companion) and looks up the display name with the Helix token.
3. It sends `{t:'hello', client:'controller', protocol:1}`. The overlay answers `welcome` and then a `ctrl` snapshot every time something changes (phase, seats, lobby, turn, votes…), at most one per tick.
4. Taps send chat-style commands `{t:'cmd', text:'!join'}`, `{t:'cmd', text:'!2'}`. The overlay runs them exactly like chat, with platform `extension`.

The overlay stays the only place that knows the game. A snapshot only contains what that viewer may see:

```js
{
  phase, game, mode, prefix, seats: [{ n, name, label, type, host, active }], turn, lobbyEndsAt, entrants,
  seat,                 // the viewer's seat number, or null
  me: { seat, name, private, options, prompt },   // own cards/facts (hidden games) and own buttons when it's their turn
  vote: { options: [{ n, label, votes }], mine, prompt },  // chat-team votes when the viewer isn't seated
}
```

Other players' hole cards never leave the overlay: the tests check that a second viewer's snapshots don't contain them.

Viewers who haven't shared their identity are *watchers*: they get snapshots, but their commands are ignored and they don't count as players.

Messages from the server: `auth-ok {user, name, live}`, `auth-fail {reason}` (closes with 4001 bad token, 4004 full, 4404 the channel isn't running Stream Board Games), `host-gone` / `host-back` while the overlay reconnects.

## The front end

`extension/src/` holds the whole front end: one page template for the three views, `controller.js`, `controller.css`, the logo, and the config page. Plain HTML/CSS/JS, no build step besides copying, about 40 KB.

- **One column for every view.** Top: game, phase, connection dot. Pinned under it: the status line (*Your turn*, *Chat's turn — vote!*, *Lobby open*) with the timer bar. Then the one thing to do now (Join, your cards and move buttons, vote buttons, the result), then the table.
- **Join** asks Twitch to share the viewer's username first if they haven't (Twitch's own dialog), then joins by itself. Logged-out viewers can watch.
- **Hidden cards:** only the viewer's own cards. On your turn the facts give way to the buttons; the status line already says them.
- **Short spaces** (phone in landscape): the seat list hides, and cards sit beside the buttons.
- **Stream delay:** the winner appears only after Twitch's reported broadcaster latency, so the extension doesn't spoil the end before the video shows it.
- **Hidden component:** viewers who aren't seated disconnect 5 s after hiding the component; seated players stay connected.
- `config.html` (Extension Manager) shows whether the channel's session is running and how to turn it on.

Build the zip for the developer console:

```
node tools/build-extension.mjs
```

→ `dist/stream-board-games-extension-<version>.zip` (files at the zip root, as Twitch expects). Releases attach the same zip.

## Setup (one time, DanVibes)

1. **Twitch developer console** (dev.twitch.tv/console/extensions) → **Create Extension** → name **Stream Board Games**.
2. Extension types: **Video – Component** and **Panel**; turn on **Mobile** too.
3. **Capabilities**:
   - *Request Identity Link*: **on** (needed to join).
   - *Allowlist for URL Fetching Domains* / connect-src: `https://games.danvibes.net` and `wss://games.danvibes.net`.
   - *Bits*: off. *Chat capabilities*: off (moves don't go through chat).
4. **Details**:
   - *Terms of Service URL*: `https://github.com/DanVibesTTV/Twitch-Board-Games/blob/main/TERMS.md`
   - *Privacy Policy URL*: `https://github.com/DanVibesTTV/Twitch-Board-Games/blob/main/PRIVACY.md`
   - *Images*: `extension/assets/` holds the logo (100×100), taskbar icon (24×24), discovery image (300×200) and screenshot (1024×768). The screenshot shows three extension views with sample data; `node tools/extension-screenshot/shoot.mjs` renders it again (needs Chrome).
5. **Asset Hosting**: Panel / Mobile / Video – Component, paths `panel.html`, `mobile.html`, `video_component.html`, config `config.html`; component *Target Height* 70 %, *Aspect Ratio* 9:16, *Autoscale* off; panel height 420.
6. **Allowlist** (Access → Testing account allowlist): your own channel first; add streamers from the Discord sign-up later.
7. Send the **Client ID** (not the secret) so it can go into the extension build.
8. Copy the **Extension Secret** to the mini PC as described in [SESSION_SERVER.md, section 5](SESSION_SERVER.md#5-twitch-extension-optional).
9. In the companion app, **Phone players** must be on: the extension joins the same session.

## Hosted Test (trying it on your channel)

1. Developer console → the extension → **Files** → **Upload Version Assets** → the zip from the release (or `node tools/build-extension.mjs`).
2. **Status** → **Move to Hosted Test**.
3. On twitch.tv: **Creator Dashboard → Extensions → My Extensions** → *Stream Board Games* → **Activate** → **Set as Component 1** (and a panel slot if you like).
4. Start the companion with **Phone players** on and the overlay in OBS. Go live (components only show while live), open your channel in another browser or on the phone with a second account, and click the extension icon in the player (on the phone: the extensions icon above chat).

A new zip for the same version: move the version back to Local Test, upload, then Hosted Test again.

## Twitch review

### Listing text (no gambling words)

- **Summary:** Play board games with the streamer: join a seat, make your moves and vote with big buttons — no typing in chat.
- **Description:** Stream Board Games puts the streamer's board games in the player. Tap Join when a lobby opens, get your own buttons when it's your turn, and vote on chat's move when chat plays a seat. Games include Four in a Row, Ludo, Chess, Megacity Tycoon, trivia and word games. Free, no Bits, nothing of value is won or lost. The streamer runs the games with the free Stream Board Games companion app.
- Don't name Blackjack, Hold 'em, Poker Dice, chips or betting anywhere in the listing, the screenshots or the review notes.

### Resubmitting after the December 2026 review

Note for the reviewer: *"Removed all gambling-style games from the extension on every view, including mobile: if the streamer runs one of them on stream, the extension only shows 'This one is played in chat' and accepts no input. Removed all betting terminology from the extension, its listing, screenshot and Terms of Service."*

### Timing

From Twitch's extension life-cycle docs: a review usually takes about 8–14 days (longer around weekends and US holidays), only one version can be in review at a time, and an extension that needs a live stream asks you for availability between 9 AM and 5 PM Pacific (18:00–02:00 German time). Twitch doesn't announce the day in advance; if the channel isn't live when they test, they ask for another time. Panel-only views don't need a live channel, the video component does, so the submission will offer a few concrete evenings with test viewers in chat.
