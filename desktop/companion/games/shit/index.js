// S.H.I.T. (Streamers Having Intrusive Thoughts) add-on entry. The core imports this lazily.
// Hidden information: secret hands (Classic) and secret answers until the reveal.
import { CardBank, DEFAULT_PACKS, FAMILY_PACK } from './cards.js';

export { createGame, privateSummary } from './logic.js';
export { createRenderer } from './renderer.js';
export { alerts } from './alerts.js'; // Lumia Stream / Streamer.bot alerts (TTS-ready texts)

let bank = null;
const getBank = () => (bank ??= new CardBank());
let content = 'sfw';

// The lobby opened: adult games start loading their cards right away.
export function preload({ content: c } = {}) {
  content = c === 'adult' ? 'adult' : 'sfw';
  if (content === 'adult') getBank().cards('adult').catch(() => {});
}

// Before the game starts (max 15 s): the cards for this game.
export async function prepare({ content: c } = {}) {
  return getBank().cards(c === 'adult' ? 'adult' : content);
}

export function lobbyInfo() {
  const b = getBank();
  const adult = content === 'adult';
  return {
    chips: [adult
      ? { color: '#ff4fb4', label: `🔞 Adult cards · ${b.packs.length} pack${b.packs.length === 1 ? '' : 's'}`, ready: b.status !== 'loading' }
      : { color: '#4ade80', label: '👪 Family-friendly cards' }],
    note: `Most fun with everyone in a Discord voice chat — read the cards out loud! ${b.status === 'offline' && adult ? 'Card service not reachable: the family pack is used. ' : ''}Cards: Cards Against Humanity (CC BY-NC-SA)${adult ? ' via restagainsthumanity.com' : ''}.`,
  };
}

// !bg packs              → which packs adult games use
// !bg packs default|all  → the main game + expansions / every pack (except the blocked ones)
export function adminCommand(sub, arg, { say, prefix, refresh }) {
  if (sub !== 'packs') return false;
  const b = getBank();
  const p = prefix;
  if (content !== 'adult') {
    say(`S.H.I.T. is family-friendly right now (${FAMILY_PACK}). The streamer can allow adult content in the companion app's panel (or with adult=1 in the overlay URL).`);
    return true;
  }
  const what = String(arg ?? '').trim().toLowerCase();
  if (what === 'default') {
    b.setPacks([...DEFAULT_PACKS]);
    say(`S.H.I.T. uses the main game + expansions (${b.packs.length} packs).`);
    b.cards('adult').then(refresh, refresh);
    refresh();
  } else if (what === 'all') {
    b.allPacks().then((names) => {
      b.setPacks(names);
      say(`S.H.I.T. uses every pack (${b.packs.length}; packs about politics, religion or identity stay out).`);
      return b.cards('adult');
    }).catch(() => say("Couldn't reach the card service — packs unchanged.")).finally(refresh);
  } else {
    say(`S.H.I.T. packs (${b.packs.length}): ${b.packs.slice(0, 8).join(', ')}${b.packs.length > 8 ? ', …' : ''}. Change with ${p}bg packs default | all.`);
  }
  return true;
}
