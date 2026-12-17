// S.H.I.T. alerts for Lumia Stream / Streamer.bot (see docs/ALERTS.md). Made for text to speech:
// hook them up to Lumia's TTS (command → TTS tab, message {{prompt}} / {{answer}}) or a
// Streamer.bot TTS action and the cards read themselves.
// Public moments only: the prompt, the answers once revealed (anonymous), the round winner.
import { spokenPrompt } from './logic.js';

export function alerts({ events, decision }, api) {
  const out = [];
  // A new round starts with everyone answering (one simultaneous decision per round).
  if (decision?.parallel && decision.kind === 'answer' && decision.seat == null) {
    const v = api.view?.();
    const prompt = v?.prompt;
    if (prompt) {
      out.push({ key: 'shit_round_started', vars: {
        round: v.round, prompt: spokenPrompt(prompt.text), promptText: prompt.text, pick: prompt.pick,
        judgeName: v.judge != null ? api.name(v.judge) : 'Chat',
      } });
    }
  }
  for (const e of events ?? []) {
    if (e.type === 'reveal') {
      e.answers.forEach((a, k) => out.push({ key: 'shit_answer', vars: { index: k + 1, total: e.answers.length, answer: a.text, cards: a.cards.join(' / ') } }));
    } else if (e.type === 'winner') {
      out.push({ key: 'shit_round_won', vars: {
        playerName: e.seats.map((g) => api.name(g)).join(' & '),
        answer: e.text,
        score: Math.max(...e.seats.map((g) => e.scores[g] ?? 0)),
        judgeName: e.judge != null ? api.name(e.judge) : 'Chat',
      } });
    }
  }
  return out;
}
