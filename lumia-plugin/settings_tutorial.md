# Stream Board Games alerts

This plugin turns moments from **Stream Board Games** into Lumia alerts: a lobby opens, a game starts, someone wins, a trivia answer is right or wrong, a poker player goes all in, a chess piece gets captured. React to them like any other alert: lights, sounds, chat messages, OBS scenes.

## Setup

1. Install this plugin and keep it enabled. It listens on your own PC only (127.0.0.1, port 39250).
2. Use the Stream Board Games overlay in OBS as usual.
   - **With Lumia as the chat connection** (`bridge=lumia`), alerts are on automatically.
   - **With the companion app or Streamer.bot**, add `&lumiaalerts=1` to the overlay URL (the companion's OBS URL builder has a "Lumia plugin alerts" switch).
3. Open **Alerts** in Lumia, find the **Stream Board Games** alerts and turn on the ones you want.

## Variables

Every alert has `{{gameName}}`, `{{game}}` (short id like `trivia`), `{{modeName}}` and `{{mode}}`. Each alert adds its own, for example:

- **Game Ended**: `{{winnerName}}`, `{{winnerSeat}}`, `{{result}}` (win or draw), `{{ranking}}`, `{{durationSeconds}}`
- **Game Started**: `{{players}}`, `{{playerCount}}`
- **Trivia Champ: Correct Answer**: `{{playerName}}`, `{{answer}}`, `{{category}}`
- **Texas Hold 'em: All In**: `{{playerName}}`, `{{amount}}`

The full list is in the project's docs/ALERTS.md.

## Variations

- Lobby, start and end alerts have a variation per game, so Trivia can turn the lights blue while Neon Chess goes cyan and magenta.
- Trivia alerts vary by category, chess captures by the captured piece.

## Port already in use

If Lumia shows that port 39250 is busy, pick another port here and add `&lumiaport=<that port>` to the overlay URL.
