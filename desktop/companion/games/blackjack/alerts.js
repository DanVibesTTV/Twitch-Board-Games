// Neon Blackjack alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md).
// Public moments only: blackjacks, big wins, a dealer bust and eliminations.
export function alerts({ events }, api) {
  const out = [];
  for (const e of events ?? []) {
    if (e.type === 'settle') {
      for (const r of e.results) {
        if (r.natural) out.push({ key: 'blackjack_blackjack', vars: { playerName: api.name(r.seat), bet: r.bet, win: Math.max(0, r.net) } });
      }
      // one Big Win per player: all their hands of the round together
      const bySeat = new Map();
      for (const r of e.results) bySeat.set(r.seat, (bySeat.get(r.seat) ?? 0) + r.net);
      for (const [seat, net] of bySeat) if (net >= 5 * e.minBet) out.push({ key: 'blackjack_big_win', vars: { playerName: api.name(seat), amount: net, chips: e.chips[seat] } });
      if (e.dealerBust) out.push({ key: 'blackjack_dealer_bust', vars: { dealerTotal: e.dealerTotal, winners: e.results.filter((r) => r.outcome === 'win').length } });
    } else if (e.type === 'out') {
      out.push({ key: 'blackjack_player_out', vars: { playerName: api.name(e.seat), place: e.place } });
    }
  }
  return out;
}
