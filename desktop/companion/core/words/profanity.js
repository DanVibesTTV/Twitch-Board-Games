// Words a word game must never show by accident: random filler letters in a Glyph Hunt grid that
// happen to spell one, a Hexagram answer, a "bonus word". Uppercase A–Z, matched against normalized
// letters (see normalizeWord). Kept short on purpose — it's a safety net for chance, not a chat filter.
//
// Not applied to themes and words a streamer adds themselves: those are the streamer's call.
// Short entries (ASS, FAG…) also match inside harmless words (GRASS); callers only check letters
// that chance produced (filler cells), never a placed theme word.

export const PROFANITY = [
  // swearing
  'ASS', 'ASSHOLE', 'ARSE', 'BASTARD', 'BITCH', 'BOLLOCKS', 'BOOB', 'BOOBS', 'BULLSHIT', 'COCK',
  'CRAP', 'CUM', 'CUNT', 'DAMN', 'DICK', 'DILDO', 'DOUCHE', 'FUCK', 'FUCKER', 'FUCKING', 'JIZZ',
  'KNOB', 'MILF', 'PENIS', 'PISS', 'PORN', 'PRICK', 'PUSSY', 'SEX', 'SEXY', 'SHAG', 'SHIT', 'SLUT',
  'SPUNK', 'TIT', 'TITS', 'TWAT', 'VAGINA', 'WANK', 'WANKER', 'WHORE', 'HOE', 'NUDE', 'HORNY',
  'ANAL', 'ANUS', 'RAPE', 'RAPIST', 'PEDO', 'NAZI', 'HITLER', 'KILL', 'KYS', 'DIE',
  // slurs
  'FAG', 'FAGGOT', 'DYKE', 'TRANNY', 'NIGGER', 'NIGGA', 'NIGER', 'CHINK', 'GOOK', 'SPIC', 'KIKE',
  'WOP', 'COON', 'PAKI', 'RETARD', 'RETARDED', 'SPAZ', 'GYPSY',
];

export const PROFANITY_SET = new Set(PROFANITY);
