// Megacity Tycoon add-on entry. The core imports this lazily when the game is picked.
export { createGame } from './logic.js';
export { createRenderer } from './renderer.js';
export { alerts } from './alerts.js'; // Lumia Stream / Streamer.bot alerts
export { prefetchModels as preload } from './city/index.js'; // the 3D models, while the lobby is open
export { prepare, lobbyInfo, adminCommand } from './bots.js'; // bot difficulty and personalities
export { rulebook } from './rules.js'; // rules presenter (!bg rules) and the Rules showcase
