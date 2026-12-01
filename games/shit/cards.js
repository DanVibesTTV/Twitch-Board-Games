// The cards for S.H.I.T.: black prompt cards ("_" = a blank) and white answer cards.
//
// Source: REST Against Humanity (https://www.restagainsthumanity.com/api/v2/), the official Cards
// Against Humanity packs, © Cards Against Humanity, LLC, licensed CC BY-NC-SA (not affiliated).
// - Family-friendly (the default): only the Family Edition pack, built in (family.js), no request.
// - Adult (the streamer allows it, ?adult=1): the packs below, fetched once and cached
//   (core/storage.js); the built-in family pack if the API can't be reached.
// The API answers the bare domain with a redirect, so the www host is used directly. It sends
// Access-Control-Allow-Origin, so the overlay can fetch it from any page.

import { storage as defaultStorage } from '../../core/storage.js';
import { FAMILY_PACK, FAMILY_BLACK, FAMILY_WHITE } from './family.js';

export const API = 'https://www.restagainsthumanity.com/api/v2';
export { FAMILY_PACK };

// Adult default: the main game and its expansions.
export const DEFAULT_PACKS = [
  'CAH Base Set', 'CAH: First Expansion', 'CAH: Second Expansion', 'CAH: Third Expansion',
  'CAH: Fourth Expansion', 'CAH: Fifth Expansion', 'CAH: Sixth Expansion',
  'CAH: Red Box Expansion', 'CAH: Blue Box Expansion', 'CAH: Green Box Expansion', 'Absurd Box Expansion',
];
// Never used, not even with "!bg packs all": packs built around politics, religion or identity —
// the likeliest to break Twitch's hateful-conduct rules on stream.
export const BLOCKED_PACKS = [
  'Fascism Pack', 'Jew Pack/Chosen People Pack', 'Vote For Trump Pack', 'Vote For Hillary Pack',
  'Trump Bug Out Bag/Post-Trump Pack', 'Cards Against Humanity Saves America Pack',
  'Gen Con 2018 Midterm Election Pack', 'Pride Pack',
];

const KEYS = { cache: 'boardgames.shit.cards.v1', packs: 'boardgames.shit.packs' };
const CACHE_MAX_AGE = 7 * 24 * 3600 * 1000;
const MAX_BLACK = 200, MAX_WHITE = 110;  // longer cards don't fit on a card on stream

const clean = (t) => String(t ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

// Cards as the game uses them: black [{ text, pick }] (pick 1 or 2), white [text]; duplicates and
// cards too long for the screen are dropped.
export function normalize(data) {
  const seen = new Set();
  const black = [];
  for (const c of data?.black ?? []) {
    const text = clean(c.text).replace(/_+/g, '_');
    const pick = Number(c.pick) || 1;
    if (!text || pick > 2 || text.length > MAX_BLACK || seen.has(`b${text}`)) continue;
    const blanks = (text.match(/_/g) ?? []).length;
    if (blanks && blanks !== pick) continue;
    seen.add(`b${text}`);
    black.push({ text, pick });
  }
  const white = [];
  for (const c of data?.white ?? []) {
    const text = clean(typeof c === 'string' ? c : c.text);
    if (!text || text.length > MAX_WHITE || seen.has(`w${text}`)) continue;
    seen.add(`w${text}`);
    white.push(text);
  }
  return { black, white };
}

// The API's copy of the Family Edition beta still has a few cards that aren't family-friendly
// (swearing, alcohol and drugs, nudity, politics). They're left out of family-friendly games.
// Potty humour stays — that's what the Family Edition is.
export const NOT_FAMILY = /\b(fuck\w*|bitch\w*|drunk|drugs?|beer|vodka|wine|racism|sexism|homophobia|sexy|sex|boob\w*|naked|nude|democrats?|republicans?|president|police|murder\w*|kill\w*|dead body)\b|into everyone's mouth/i;

export function familyCards() {
  const cards = normalize({ black: FAMILY_BLACK.map(([text, pick]) => ({ text, pick })), white: FAMILY_WHITE });
  return {
    black: cards.black.filter((c) => !NOT_FAMILY.test(c.text)),
    white: cards.white.filter((t) => !NOT_FAMILY.test(t)),
    source: 'builtin', packs: [FAMILY_PACK], adult: false,
  };
}

export class CardBank {
  constructor({ fetch = globalThis.fetch?.bind(globalThis), storage = defaultStorage, now = () => Date.now() } = {}) {
    this.fetch = fetch;
    this.storage = storage;
    this.now = now;
    const saved = this.#read(KEYS.packs);
    this.packs = Array.isArray(saved) && saved.length ? saved.filter((p) => !BLOCKED_PACKS.includes(p)) : [...DEFAULT_PACKS];
    this.loading = null;
    this.status = 'idle'; // idle | loading | ready | offline
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #changed() { for (const fn of this.listeners) { try { fn(); } catch { /* ignore */ } } }

  // Which packs adult games use ("default", "all" or a list of names).
  setPacks(list) {
    this.packs = list.filter((p) => !BLOCKED_PACKS.includes(p));
    if (!this.packs.length) this.packs = [...DEFAULT_PACKS];
    this.#write(KEYS.packs, this.packs);
    this.loading = null;
    this.#changed();
    return this.packs;
  }

  async allPacks() {
    const res = await this.fetch(`${API}/packs`);
    if (!res.ok) throw new Error(`packs: HTTP ${res.status}`);
    const names = await res.json();
    return names.filter((p) => !BLOCKED_PACKS.includes(p));
  }

  // The cards for the next game. content: 'sfw' | 'adult'.
  async cards(content = 'sfw') {
    if (content !== 'adult') return familyCards();
    const key = this.packs.join(',');
    const cached = this.#read(KEYS.cache);
    if (cached?.key === key && this.now() - cached.at < CACHE_MAX_AGE && cached.black?.length) {
      this.status = 'ready';
      return { black: cached.black, white: cached.white, source: 'api', packs: this.packs, adult: true };
    }
    this.loading ??= this.#download(key).finally(() => { this.loading = null; });
    return this.loading;
  }

  async #download(key) {
    this.status = 'loading';
    this.#changed();
    try {
      // Pack names are comma-separated without spaces after the commas (else HTTP 400).
      const url = `${API}/cards?includePackNames=false&packs=${encodeURIComponent(key)}`;
      const res = await this.fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cards = normalize(await res.json());
      if (cards.black.length < 10 || cards.white.length < 60) throw new Error('too few cards');
      this.#write(KEYS.cache, { key, at: this.now(), ...cards });
      this.status = 'ready';
      this.#changed();
      return { ...cards, source: 'api', packs: this.packs, adult: true };
    } catch (err) {
      console.warn('[shit] card API not reachable, using the built-in family pack', err?.message ?? err);
      this.status = 'offline';
      this.#changed();
      return { ...familyCards(), offline: true };
    }
  }

  #read(key) {
    try { const raw = this.storage?.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
  }

  #write(key, value) {
    try { this.storage?.setItem(key, JSON.stringify(value)); } catch { /* storage full or unavailable */ }
  }
}
