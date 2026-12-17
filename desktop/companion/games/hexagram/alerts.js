// Hexagram alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md).
// The game winner comes with game_ended (Hive Mind: the top viewer; Team Duel: "Team Cyan").

export function alerts({ events, decision }, api) {
  const out = [];
  const st = api.game?.state;
  if (!st) return out;
  const teams = st.rules.mode === 'teams';
  // A new word: its first decision (Hive Mind: one per word; Team Duel: the first row of a word).
  if (decision?.parallel && (decision.kind === 'word' || (decision.kind === 'row' && st.row === 0))) {
    out.push({ key: 'hexagram_word_started', vars: { round: st.round, words: st.rules.words } });
  }
  for (const e of events ?? []) {
    if (e.type !== 'wordEnd') continue;
    const answer = e.answers.map((a) => a.toUpperCase()).join(' / ');
    if (teams) {
      const w = e.result.winners ?? [];
      out.push({ key: 'hexagram_word_done', vars: {
        round: e.round, answer, solved: w.length > 0, winnerName: w.length === 1 ? api.name(w[0]) : w.length ? 'Tie' : '', rows: e.result.rows, last: e.last,
      } });
    } else {
      out.push({ key: 'hexagram_word_done', vars: {
        round: e.round, answer, solved: !!e.result.solvedBy, winnerName: e.result.solvedBy ?? '', rows: e.result.rows, last: e.last,
      } });
    }
  }
  return out;
}
