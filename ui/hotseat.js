// Table mode on one device: how many people play on this screen (hot-seat) and their names.
// The choice is remembered on the device; the local bridge (bridges/local.js) turns it into
// players 1…n. Secret-card games allow at most one player here (nobody else may see the cards),
// and only a hosting device can be "table only" (0 = the players join with their phones).

const COUNT_KEY = 'boardgames.hotseat.count';
const NAMES_KEY = 'boardgames.hotseat.names';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

export class HotSeat {
  constructor({ bridge, session }) {
    Object.assign(this, { bridge, session });
    const n = Number(store.get(COUNT_KEY));
    this.wanted = Number.isFinite(n) && store.get(COUNT_KEY) !== null ? n : 1;
    try { this.names = JSON.parse(store.get(NAMES_KEY) ?? '[]'); } catch { this.names = []; }
    if (!Array.isArray(this.names)) this.names = [];
    this.apply();
    // Every lobby (and mode change) re-checks the limits: secret cards, hosting or not.
    session.on('phase', (p) => { if (p === 'lobby') this.apply(); });
  }

  // What the current lobby allows, from what the players picked.
  apply() {
    let n = this.wanted;
    if (!this.session.lanHost) n = Math.max(1, n);
    if (this.session.privateHands) n = Math.min(1, n);
    this.bridge.setSeatsHere(n, this.names);
  }

  set(n) {
    this.wanted = n;
    store.set(COUNT_KEY, String(n));
    this.apply();
  }

  // Players 2…n get names (player 1 is the ✏️ name from the game select screen).
  editNames(onDone = () => {}) {
    const n = this.bridge.seatsHere;
    if (n < 2) return;
    const modal = document.createElement('div');
    modal.className = 'lan-modal show';
    const rows = [];
    for (let i = 2; i <= n; i++) {
      rows.push(`<label class="hs-row"><span>Player ${i}</span><input name="p${i}" maxlength="20" autocomplete="off" autocapitalize="words" placeholder="Player ${i}" value="${esc(this.names[i - 2] ?? '')}"></label>`);
    }
    modal.innerHTML = `<div class="lan-card">
      <h2>Who's playing?</h2>
      <p>Player 1 is <b>${esc(this.bridge.user.name)}</b>. Names for the others on this screen:</p>
      ${rows.join('')}
      <div class="lan-row"><button class="lan-btn ghost" data-hs="cancel">Cancel</button><button class="lan-btn" data-hs="ok">Save</button></div>
    </div>`;
    const close = () => { document.activeElement?.blur?.(); modal.remove(); };
    modal.addEventListener('click', (e) => {
      const act = e.target.closest?.('[data-hs]')?.dataset.hs;
      if (act === 'cancel') close();
      if (act === 'ok') {
        for (let i = 2; i <= n; i++) this.names[i - 2] = modal.querySelector(`input[name="p${i}"]`).value.trim().slice(0, 20);
        store.set(NAMES_KEY, JSON.stringify(this.names));
        this.apply();
        close();
        onDone();
      }
    });
    modal.addEventListener('keydown', (e) => { if (e.key === 'Enter') modal.querySelector('[data-hs="ok"]').click(); });
    document.body.append(modal);
  }

  // Play: everyone on this screen takes a seat (as themselves), then the game starts.
  play(prefix = '!') {
    this.apply();
    for (const user of this.bridge.players) this.bridge.send(`${prefix}join`, user);
    this.bridge.send(`${prefix}bg start`);
  }
}
