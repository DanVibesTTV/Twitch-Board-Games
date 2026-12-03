// English dictionary for word games (Hexagram first): which words are valid guesses and which
// are everyday words (answers, secret words). Loaded on demand per word length — the lists are
// ~100 KB, so games that don't need them never load them.
//
//   const dict = await loadDictionary(6);
//   dict.isValid('harbor')     → true   (any real word: ENABLE2K)
//   dict.isEveryday('harbor')  → true   (common word: 12dicts)
//   dict.isValid('xystus')     → true,  dict.isEveryday('xystus') → false
//   dict.everyday              → ['aboard', 'absent', …]  (pick answers from here, with the game RNG)
//
// Explicit words (core/words/explicit.js) are in neither list. Built by tools/build-dictionary.mjs.

const LOADERS = { 6: () => import('./dict/en6.js') };
const cache = new Map();

const split = (s, n) => { const out = new Array(s.length / n); for (let i = 0; i < out.length; i++) out[i] = s.slice(i * n, i * n + n); return out; };

export const dictionaryLengths = () => Object.keys(LOADERS).map(Number);

// Builds the same object from an already imported list module (games that import en6.js
// statically and need the dictionary synchronously, e.g. inside game logic).
export function makeDictionary(m) {
  const length = m.LENGTH;
  const valid = new Set(split(m.VALID, length));
  const everyday = split(m.EVERYDAY, length);
  const common = new Set(everyday);
  const norm = (w) => String(w ?? '').toLowerCase().trim();
  return { length, everyday, validCount: valid.size, isValid: (w) => valid.has(norm(w)), isEveryday: (w) => common.has(norm(w)) };
}

export function loadDictionary(length = 6) {
  if (!LOADERS[length]) return Promise.reject(new Error(`No ${length}-letter dictionary`));
  if (!cache.has(length)) {
    cache.set(length, LOADERS[length]().then((m) => makeDictionary(m)).catch((err) => { cache.delete(length); throw err; }));
  }
  return cache.get(length);
}
