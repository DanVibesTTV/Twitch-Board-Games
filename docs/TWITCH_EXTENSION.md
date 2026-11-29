# Twitch extension: Stream Board Games

Viewers play straight from the Twitch player or the Twitch mobile app: their own seat, their own cards and big buttons for their moves, no extra app. The design study (views, mobile layout, review rules) is the Doc *Twitch Extension design study*; this file covers what's built and how to set it up.

## Status

| Part | State |
|---|---|
| Session server: `/ws/ext`, Twitch token check, load stats | ✅ built (0.19.0) |
| Overlay: controller snapshots for extension viewers | ✅ built (0.19.0) |
| Extension front end (video component, panel, mobile), zip build | ⏳ next |
| Hosted test with allowlisted streamers | ⏳ after the front end |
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
   - *Images*: `extension/assets/` holds the logo (100×100), taskbar icon (24×24), discovery image (300×200) and screenshot (1024×768). The screenshot shows the overlay for now; swap it for one of the extension once the front end exists.
5. **Allowlist** (Access → Testing account allowlist): your own channel first; add streamers from the Discord sign-up later.
6. Send the **Client ID** (not the secret) so it can go into the extension build.
7. Copy the **Extension Secret** to the mini PC as described in [SESSION_SERVER.md, section 5](SESSION_SERVER.md#5-twitch-extension-optional).
8. In the companion app, **Phone players** must be on: the extension joins the same session.

## Twitch review

From Twitch's extension life-cycle docs: a review usually takes about 8–14 days (longer around weekends and US holidays), only one version can be in review at a time, and an extension that needs a live stream asks you for availability between 9 AM and 5 PM Pacific (18:00–02:00 German time). Twitch doesn't announce the day in advance; if the channel isn't live when they test, they ask for another time. Panel-only views don't need a live channel, the video component does, so the submission will offer a few concrete evenings with test viewers in chat.
