// Trivia Champ alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md).
export function alerts({ events, decision }, api) {
  const out = [];
  if (decision?.kind === 'question') {
    const q = decision.question;
    out.push({ key: 'trivia_question', vars: {
      playerName: api.name(decision.seat), category: q.category, question: q.text,
      difficulty: q.difficulty ?? '', final: !!q.final, wedgeQuestion: !!q.hq, seconds: decision.seconds ?? '',
    } });
  }
  for (const e of events ?? []) {
    if (e.type === 'answer') {
      const vars = { playerName: api.name(e.seat), category: e.category ?? '', correct: e.correct, timeout: e.timeout, answer: e.answer ?? '', given: e.given ?? '', final: !!e.final };
      out.push({ key: 'trivia_answered', vars });
      out.push({ key: e.correct ? 'trivia_correct' : 'trivia_wrong', vars });
    } else if (e.type === 'wedge') {
      out.push({ key: 'trivia_wedge', vars: { playerName: api.name(e.seat), category: e.category ?? '', wedges: e.total, wedgesNeeded: e.needed ?? '' } });
    }
  }
  return out;
}
