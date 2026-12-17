// Playing cards shared by the card games (pure, no graphics).
// A card is a number 0–51: rank = card % 13 (0 = 2 … 12 = A), suit = floor(card / 13).
// Multi-deck shoes (Blackjack) simply hold each number several times.

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUITS = ['♠', '♥', '♦', '♣'];

export const rankOf = (c) => c % 13;
export const suitOf = (c) => Math.floor(c / 13);
export const cardText = (c) => `${RANKS[rankOf(c)]}${SUITS[suitOf(c)]}`;
export const isRed = (c) => suitOf(c) === 1 || suitOf(c) === 2;

// A fresh shoe of `decks` decks, shuffled with the game's rng (Fisher–Yates).
export function shuffledShoe(rng, decks = 1) {
  const d = [];
  for (let k = 0; k < decks; k++) for (let c = 0; c < 52; c++) d.push(c);
  for (let i = d.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
