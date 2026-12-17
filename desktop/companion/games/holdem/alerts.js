// Texas Hold 'em alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md).
// Only public moments: bets,
// showdowns and eliminations — never a card that wasn't shown at the table.
export function alerts({ events }, api) {
  const out = [];
  for (const e of events ?? []) {
    if (e.type === 'bet' && e.allIn) {
      out.push({ key: 'holdem_all_in', vars: { playerName: api.name(e.seat), amount: e.to } });
    } else if (e.type === 'showdown') {
      for (const pot of e.pots.slice(0, 1)) {
        out.push({ key: 'holdem_hand_won', vars: { playerName: pot.winners.map(api.name).join(' and '), hand: pot.hand ?? '', amount: e.pots.reduce((n, p) => n + p.amount, 0), showdown: true } });
      }
    } else if (e.type === 'win' && e.uncontested) {
      const pot = e.pots[0];
      out.push({ key: 'holdem_hand_won', vars: { playerName: pot.winners.map(api.name).join(' and '), hand: '', amount: pot.amount, showdown: false } });
    } else if (e.type === 'out') {
      out.push({ key: 'holdem_player_out', vars: { playerName: api.name(e.seat), place: e.place } });
    }
  }
  return out;
}
