// Neon Blackjack add-on entry. The core imports this lazily when the game is picked.
// Hidden information (the dealer's face-down card and the shoe), but no private hands:
// "sharedView" in the manifest lets chat players join without a private screen.
export { createGame, privateSummary } from './logic.js';
export { createRenderer } from './renderer.js';
export { alerts } from './alerts.js'; // Lumia Stream / Streamer.bot alerts
