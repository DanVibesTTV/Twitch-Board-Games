// Words a word game never shows: not as an answer, not as a secret word, not even as a guess on
// the board (Hexagram's Hive Mind fills a row with the first valid guess, so a guess is public).
// Slurs, sexual violence and crude sex words. Lewd and cheeky words are fine (DanVibes'
// call: "not explicit, but lewd and cheeky is totally ok") — e.g. ORGASM, SEXPOT, BITCHY,
// PISSED, SHITTY, HARLOT stay playable. Lowercase, the lengths the games use.
// Separate from profanity.js, which is stricter on purpose (random grid letters).

export const EXPLICIT = [
  // slurs
  'nigger', 'niggas', 'faggot', 'fagots', 'chinks', 'chinky', 'spicks', 'retard', 'queers', 'trannie',
  // sexual violence / abuse
  'rapist', 'rapers', 'incest', 'molest', 'sodomy', 'sodoms',
  // crude
  'fucked', 'fucker', 'fuckup', 'dildos', 'dildoe', 'whores', 'whored', 'slutty',
];
