Stream Board Games for Streamer.bot
===================================

BoardGames.sb        The Streamer.bot import: two actions ("BoardGames · Bridge" and
                     "BoardGames · Resolve"). Chat, predictions and the game alert triggers.
BoardGamesBridge.cs  The C# code inside "BoardGames · Bridge" (for a manual setup or an update).

Setup (about 2 minutes)
1. Streamer.bot -> Servers/Clients -> WebSocket Server: Auto Start + Start Server on,
   127.0.0.1, port 8080, endpoint /, Authentication off.
2. Streamer.bot -> Import -> drag BoardGames.sb into the Import String field -> Import.
3. Open "BoardGames · Bridge", double-click its Execute C# Code sub-action -> Compile ->
   Save and Compile.

Then either
- use Streamer.bot as the overlay's chat connection (overlay address with bridge=streamerbot), or
- keep the companion / Streamer mode as the connection and tick "Streamer.bot alerts" in the
  control panel (OBS section), then paste the new overlay address into your OBS browser source.

Game alerts arrive as custom triggers: in any action, Triggers -> Add -> Custom ->
Stream Board Games. Full guide: docs/STREAMERBOT.md on
https://github.com/DanVibesTTV/Twitch-Board-Games
