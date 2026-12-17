// Megacity Tycoon alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md).
// Big public moments only: takeovers, bankruptcies, the Backer Wheel, council events,
// the Jackpot-or-Bust coin, accepted trades and stakes (Classic).
import { SQUARES, DISTRICTS, COUNCIL } from './logic.js';

const sqName = (i) => SQUARES[i]?.name ?? `Square ${i}`;
const councilText = (e) => (COUNCIL[e.kind] ?? e.kind).replace('{district}', e.district != null ? DISTRICTS[e.district].name : '');

export function alerts({ events }, api) {
  const out = [];
  for (const e of events ?? []) {
    switch (e.type) {
      case 'takeover':
        out.push({ key: 'megacity_takeover', vars: { playerName: api.name(e.seat), fromName: api.name(e.from), property: sqName(e.sq), district: DISTRICTS[SQUARES[e.sq].district]?.name ?? '', cost: e.cost } });
        break;
      case 'bankrupt': {
        const left = api.game?.state?.players?.filter((p) => !p.out).length;
        out.push({ key: 'megacity_bankrupt', vars: { playerName: api.name(e.seat), creditorName: e.to >= 0 ? api.name(e.to) : '', amount: e.amount, playersLeft: left ?? '' } });
        break;
      }
      case 'wheel':
        out.push({ key: 'megacity_wheel', vars: { playerName: api.name(e.winner), tickets: e.tickets.find((t) => t.seat === e.winner)?.n ?? 0, totalTickets: e.tickets.reduce((a, t) => a + t.n, 0) } });
        break;
      case 'council':
        out.push({ key: 'megacity_council', vars: { event: e.event.kind, eventText: councilText(e.event) } });
        break;
      case 'coin':
        out.push({ key: 'megacity_jackpot', vars: { playerName: api.name(e.seat), call: e.call ? 'Tails' : 'Heads', result: e.flip ? 'Tails' : 'Heads', win: e.win, amount: e.win ? 200 : -100 } });
        break;
      case 'stake':
        out.push({ key: 'megacity_stake', vars: { playerName: api.name(e.seat), targetName: api.name(e.target), cost: e.cost, switched: !!e.switched } });
        break;
      case 'trade':
        out.push({ key: 'megacity_trade', vars: { playerName: api.name(e.seat), partnerName: api.name(e.rival), got: sqName(e.want), gave: sqName(e.give), cash: e.cash } });
        break;
    }
  }
  return out;
}
