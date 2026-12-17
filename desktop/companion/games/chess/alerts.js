// Neon Chess alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md).
import { PIECE_NAMES } from './logic.js';

const SIDE = ['Cyan', 'Magenta'];

export function alerts({ events }, api) {
  const out = [];
  for (const e of events ?? []) {
    if (e.type !== 'move') continue;
    const base = { playerName: api.name(e.seat), side: SIDE[e.seat], move: e.san, piece: PIECE_NAMES[e.piece] };
    if (e.captured) out.push({ key: 'chess_capture', vars: { ...base, captured: PIECE_NAMES[e.captured] } });
    if (e.promo) out.push({ key: 'chess_promotion', vars: { ...base, promotedTo: PIECE_NAMES[e.promo] } });
    if (e.check && !e.mate) out.push({ key: 'chess_check', vars: { ...base, defender: api.name(1 - e.seat) } });
  }
  return out;
}
