# Privacy Policy: Stream Board Games

*Last updated: 29 November 2026*

This policy covers the **Stream Board Games Twitch extension**, the **Stream Board Games phone app**, the **companion app and overlay** streamers run, and the **session server** at `games.danvibes.net` that connects them. Stream Board Games is a hobby project by DanVibes (Austria), [twitch.tv/danvibes](https://twitch.tv/danvibes), [danvibes.me](https://danvibes.me). It shows no ads, sells nothing and has no tracking or analytics.

## What we process and why

**When you open the Twitch extension**, Twitch gives the extension a signed token containing:
- the channel you are watching;
- an anonymous viewer ID made up by Twitch;
- your role (viewer, moderator or broadcaster).

Only if you choose to **share your Twitch identity** with the extension does it also contain your Twitch user ID. The session server then looks up your **display name** from Twitch. We use these to:

- check that the connection really comes from Twitch, and that you are watching a channel that is running Stream Board Games;
- seat you in the game and show your name on the stream, like a chat name;
- send you only what you may see: your own cards and your own buttons.

You can use the extension without sharing your identity. Then you can watch, but not join a game.

**When you use the phone app**, you log in with Twitch (device code at twitch.tv/activate). The app keeps your Twitch login token **on your phone** to stay logged in, and sends it to the session server so the server can check who you are with Twitch. The server does not store the token.

**What you send while playing**: your moves, votes and chat-style commands. They go to the streamer's overlay, which runs the game.

## Where it goes and how long it is kept

- **Session server** (a computer run by DanVibes in Austria, reachable through Cloudflare):
  - Keeps who is connected to which stream **in memory only**, while you are connected. Nothing about players is written to disk, and it is gone when you disconnect or the server restarts.
  - Its load statistics are anonymous numbers (how many sessions and connections, CPU, memory) kept in memory for 24 hours.
  - When a streamer opens a session, their Twitch login name appears in the server's console output.
- **The streamer's overlay and companion app** run on the **streamer's own PC**. Like any chat-based game, they may keep a local game history with player names and results, for example for leaderboards shown on stream. That data stays on the streamer's PC and is under the streamer's control.
- **The stream itself**: your display name, moves and results can appear on the live stream and in recordings (VODs, clips), just like chat messages.
- **Cloudflare** carries the connection to the session server and processes technical data such as IP addresses to do so ([Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/)).
- **Twitch** provides the login, the extension token and the display name lookup ([Twitch privacy notice](https://www.twitch.tv/p/legal/privacy-notice/)).

We do not sell, rent or share your data with anyone else, and we don't use it for advertising or profiling.

## Cookies and storage

The extension and the session server set no cookies. The phone app and the web app store their Twitch login and settings on your phone (the web app in the browser's storage for that page); logging out from **Join a stream** deletes the login.

## Your choices and rights

- Stop sharing your identity with the extension at any time in the extension's settings on Twitch, and log out of the phone app or web app from **Join a stream**.
- Under the GDPR you have the right to access, correct or delete your data, to object to its processing, and to complain to a data protection authority (in Austria: the [Datenschutzbehörde](https://www.dsb.gv.at)). Since the session server keeps nothing about players after they disconnect, there is usually nothing stored to hand over or delete. For local game history on a streamer's PC, ask that streamer.
- The legal basis is providing the service you ask for when you join a game (Art. 6(1)(b) GDPR) and keeping the service secure (Art. 6(1)(f) GDPR).

## Children

Stream Board Games is meant for people who may use Twitch under Twitch's own rules (13 and older, or the higher age required in your country).

## Changes and contact

When this policy changes, the date at the top changes too. You can see every change in the history of this file in the [GitHub repository](https://github.com/DanVibesTTV/Twitch-Board-Games).

Questions or requests: contact DanVibes via [danvibes.me](https://danvibes.me) or the DanVibes Discord server.
