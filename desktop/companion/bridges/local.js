// Local bridge: people playing on this device (the Android app, or a browser with ?bridge=local).
// There is no chat — the touch HUD turns taps into the same commands chat would send
// (!bg play ludo, !join, !3, …), so the Session works unchanged.
// The local player counts as the broadcaster, so they can start and stop games.
//
// Table mode (a tablet in the middle of the table): `seatsHere` players share this screen
// (hot-seat). Player 1 is `user`; the others are guests with ids "<id>#2", "<id>#3", … Taps are
// sent as whoever's turn it is (sendAs). 0 = nobody plays on this screen: it only shows the public
// table, and the players join with their phones (same-WiFi hosting).
// Secret cards: a shared screen can't hide one player's cards from another, so with more than one
// player here, nobody on this screen gets a private view — those games need phones.

import { Bridge } from './bridge.js';

export const MAX_SEATS_HERE = 4;

export class LocalBridge extends Bridge {
  // privateView: this screen can belong to one player, so it may show their secret cards.
  capabilities = { chat: true, sendChat: false, whisper: false, predictions: false, extension: false, local: true, privateView: true };

  constructor(options = {}) {
    super(options);
    const name = String(options.playerName ?? '').trim().slice(0, 25) || 'You';
    // playerId: a random id per phone (main.js keeps it), so players stay apart in same-WiFi games.
    const id = String(options.playerId ?? '').trim() || 'local-player';
    this.user = { id, login: 'you', name, isBroadcaster: true, isMod: true };
    this.seatsHere = 1;
    this.guestNames = [];
    this.guests = [];
    this.setSeatsHere(options.seatsHere ?? 1, options.guestNames ?? []);
  }

  async connect() { this.status('connected', 'on this device'); }

  // n players on this screen (0–4). names: guests' names (players 2…n).
  setSeatsHere(n, names = this.guestNames) {
    this.seatsHere = Math.max(0, Math.min(MAX_SEATS_HERE, Math.floor(Number(n)) || 0));
    this.guestNames = names.map((x) => String(x ?? '').trim().slice(0, 20));
    this.guests = [];
    for (let i = 2; i <= Math.max(this.seatsHere, 1); i++) {
      const name = this.guestNames[i - 2] || `Player ${i}`;
      this.guests.push({ id: `${this.user.id}#${i}`, login: `player${i}`, name, isBroadcaster: false, isMod: false, guest: true });
    }
  }

  get maxSeatsHere() { return MAX_SEATS_HERE; }

  // Everyone who plays on this screen, in seat order (empty in "table only" mode).
  get players() { return this.seatsHere === 0 ? [] : [this.user, ...this.guests]; }
  isLocal(user) { return !!user && (user.id === this.user.id || this.guests.some((g) => g.id === user.id)); }

  // Phones that joined this table have their own screen; on this one, only a lone player may see secret cards.
  privateViewFor(user) { return !this.isLocal(user) || this.seatsHere <= 1; }

  // Sends a command exactly as if it was typed in chat — by the local player, or by `as` (a guest).
  send(text, as = null) {
    this.emit('chat', { platform: 'local', text, user: as && this.isLocal(as) ? as : this.user });
  }
}
