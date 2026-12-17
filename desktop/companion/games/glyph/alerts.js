// Glyph Hunt alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md). Texts read well with
// text to speech ("Grid 2: Desserts — 12 words hidden!").
// The winner needs no alert of its own: game_ended names the top viewer (game.winnerLabel).

export function alerts({ events, decision }, api) {
  const out = [];
  const st = api.game?.state;
  if (!st) return out;
  const seated = st.rules.mode === 'seated';
  const teams = st.rules.mode === 'teams';
  // Points so far of whoever found a word: their seat's total, or the viewer's own total.
  const total = (e) => (e.seat != null ? st.seatPoints[e.seat] ?? 0 : st.players[e.key]?.points ?? 0);
  const leader = () => {
    if (seated || teams) {
      const g = st.seatPoints.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0])[0];
      return g && g[0] > 0 ? { name: api.name(g[1]), points: g[0] } : null;
    }
    const p = Object.values(st.players).sort((a, b) => b.points - a.points)[0];
    return p ? { name: p.name, points: p.points } : null;
  };

  // A new grid: its decision appears once (later emits during the round don't come here).
  if (decision?.kind === 'hunt' && decision.parallel) {
    out.push({ key: 'glyph_grid_started', vars: {
      round: st.round, rounds: st.rules.rounds, theme: st.theme?.name ?? '', wordCount: st.words.length, difficulty: st.rules.difficulty,
    } });
  }

  for (const e of events ?? []) {
    if (e.type === 'found') {
      const left = e.round === st.round ? st.words.filter((w) => !w.found).length : 0; // the grid may have moved on already
      out.push({ key: 'glyph_word_found', vars: {
        playerName: e.seat != null && !teams ? api.name(e.seat) : e.name, word: e.word.toUpperCase(), points: e.points, score: total(e), wordsLeft: left,
        team: teams ? api.name(e.seat) : '',
      } });
    } else if (e.type === 'roundEnd') {
      const found = e.words.filter((w) => w.found).length;
      const top = leader();
      out.push({ key: 'glyph_grid_done', vars: {
        round: e.round, rounds: st.rules.rounds, last: e.last, theme: e.theme?.name ?? '', found, total: e.words.length,
        missed: e.words.filter((w) => !w.found).map((w) => w.text.toUpperCase()).join(', '),
        leaderName: top?.name ?? '', leaderScore: top?.points ?? 0,
      } });
    }
  }
  return out;
}
