// S.H.I.T. renderer. A card game is mostly text, so this one draws crisp DOM cards over the
// (empty, transparent) 3D stage instead of meshes: the black prompt card, the scores, and below
// it whatever the round needs — your hand (phones), the shared row (Viewers Choice), face-down
// answers, then the revealed answers. A zoom layer enlarges one card: the card you're looking at
// (Back / Commit), the answer the judge is considering, the winning answer.
//
// It only sees `game.state` = this screen's view (logic.js viewFor). Taps on cards go through
// stage.tapOption(i), the same "!n" a tap on a 3D piece would send (touch mode only).

import { fillParts } from './logic.js';

const STYLE_ID = 'shit-style';
const REVEAL_MS = 2600;   // per answer during the reveal (TTS alerts get read in this rhythm)
const WINNER_MS = 4200;   // how long the winning answer stays big

const CSS = `
.shit { position: absolute; inset: 3vh calc(min(30vw, 460px) + 4vw) 3vh 2.5vw; display: flex; flex-direction: column; gap: 1.6vh;
  font-family: "Inter", "Segoe UI", system-ui, sans-serif; color: #f4f1ea; pointer-events: none; }
body.touch .shit { inset: 1.5vh 1.5vw; gap: 1.2vh; }
.shit * { box-sizing: border-box; }
.shit-top { display: flex; gap: 1.6vw; align-items: stretch; flex: none; }
.shit-black { position: relative; flex: 0 0 min(30vw, 46vh); min-height: 24vh; background: #0d0c10; border: 2px solid #2a2733; border-radius: 1.4vh;
  padding: 2vh 1.6vw 4.2vh; box-shadow: 0 1vh 3vh rgba(0,0,0,.45), 0 0 0 1px rgba(255,79,180,.25) inset; font-weight: 800; line-height: 1.22; white-space: pre-line;
  transition: transform .35s ease; }
.shit-black.new { animation: shit-drop .5s ease-out; }
.shit-black .blank { display: inline-block; min-width: 5.5em; border-bottom: .14em solid #ff4fb4; transform: translateY(-.15em); }
.shit-black .foot, .shit-card .foot { position: absolute; left: 1.2vw; right: 1.2vw; bottom: 1.2vh; display: flex; justify-content: space-between; font-size: max(10px, 1.25vh); font-weight: 800; letter-spacing: .08em; opacity: .55; }
.shit-black .pick { color: #ff4fb4; opacity: 1; }
.shit-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1vh; }
.shit-round { font-size: max(12px, 1.8vh); font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #ffcf5a; }
.shit-round small { color: rgba(244,241,234,.55); font-weight: 600; letter-spacing: 0; text-transform: none; margin-left: .6em; }
.shit-scores { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(15vw, 210px), 1fr)); gap: .7vh .8vw; }
.shit-score { display: flex; align-items: center; gap: .6em; background: rgba(20,18,28,.82); border: 1px solid rgba(255,255,255,.08); border-radius: 1vh; padding: .7vh .8vw;
  font-size: max(12px, 1.7vh); min-width: 0; }
.shit-score i { width: .8em; height: .8em; border-radius: 50%; background: var(--c); flex: none; }
.shit-score .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shit-score .pt { font-weight: 900; font-size: 1.2em; font-variant-numeric: tabular-nums; }
.shit-score .st { font-size: .9em; width: 1.4em; text-align: center; }
.shit-score.judge { border-color: #ffcf5a; }
.shit-score.ready .st { color: #4ade80; }
.shit-score.bump .pt { animation: shit-bump .8s ease-out; color: #ffcf5a; }
.shit-note { font-size: max(12px, 1.7vh); color: rgba(244,241,234,.75); }
.shit-note b { color: #ffcf5a; }
.shit-area { flex: 1; min-height: 0; display: grid; gap: 1.2vh 1vw; align-content: start; grid-template-columns: repeat(5, minmax(0, 1fr)); }
.shit-area.answers { grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr)); }
.shit-card { position: relative; background: #fbfaf6; color: #15131c; border-radius: 1.2vh; padding: 1.3vh .8vw 3.2vh; min-height: 15vh;
  font-weight: 700; line-height: 1.2; box-shadow: 0 .6vh 1.8vh rgba(0,0,0,.35); white-space: pre-line; overflow: hidden; transition: transform .2s ease, box-shadow .2s ease, opacity .3s ease; }
.shit-card .num { position: absolute; right: .6vw; bottom: .8vh; font-weight: 900; font-size: max(12px, 1.8vh); color: #ff4fb4; }
.shit-card .foot { color: #15131c; left: .8vw; right: 2.6vw; bottom: .9vh; }
.shit-card.tap { pointer-events: auto; cursor: pointer; }
.shit-card.tap:active { transform: scale(.97); }
.shit-card.chosen { box-shadow: 0 0 0 .5vh #ff4fb4, 0 .6vh 1.8vh rgba(0,0,0,.35); }
.shit-card .tick { position: absolute; left: .6vw; bottom: .7vh; background: #ff4fb4; color: #fff; font-weight: 900; border-radius: 1vh; padding: 0 .5em; font-size: max(11px, 1.5vh); }
.shit-card.back { background: repeating-linear-gradient(135deg, #1a1622 0 12px, #221c2c 12px 24px); color: #ff4fb4; display: grid; place-items: center; font-size: max(14px, 2.4vh); font-weight: 900; letter-spacing: .1em; }
.shit-card.back.waiting { opacity: .35; }
.shit-card.back.ready { animation: shit-pop .35s ease-out; }
.shit-card .owner { position: absolute; left: 0; right: 0; bottom: 0; padding: .5vh .6vw; background: var(--c, #333); color: #fff; font-size: max(11px, 1.5vh); font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.shit-card.win { box-shadow: 0 0 0 .6vh #ffcf5a, 0 0 4vh rgba(255,207,90,.6); transform: scale(1.03); }
.shit-card.lose { opacity: .55; }
.shit-card.flip { animation: shit-flip .45s ease-out; }
.shit-card .ans + .ans { margin-top: .8vh; padding-top: .8vh; border-top: 1px dashed #c8c2b4; }
.shit-zoom { position: absolute; inset: 0; display: none; place-items: center; background: rgba(8,6,12,.84); border-radius: 2vh; pointer-events: none; }
.shit-zoom.show { display: grid; animation: shit-fade .2s ease-out; }
.shit-zoom .box { width: min(92%, 980px); display: flex; flex-direction: column; gap: 2vh; align-items: stretch; }
.shit-zoom .big { background: #0d0c10; border: 2px solid #2a2733; border-radius: 2vh; padding: 3.5vh 2.4vw; font-weight: 800; line-height: 1.25; white-space: pre-line; box-shadow: 0 2vh 6vh rgba(0,0,0,.6); }
.shit-zoom .big .a { background: #fbfaf6; color: #15131c; border-radius: .4em; padding: 0 .25em; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.shit-zoom .big .blank { display: inline-block; min-width: 4em; border-bottom: .12em solid #ff4fb4; }
.shit-zoom.win .big { border-color: #ffcf5a; box-shadow: 0 0 6vh rgba(255,207,90,.45); }
.shit-zoom .head { font-size: max(12px, 1.9vh); font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: rgba(244,241,234,.6); margin-bottom: 1.6vh; }
.shit-zoom .head b { color: #ffcf5a; text-transform: none; letter-spacing: 0; font-size: 1.35em; }
.shit-zoom .btns { display: flex; gap: 1.2vw; justify-content: center; }
.shit-zoom .btn { pointer-events: auto; cursor: pointer; border: 0; border-radius: 1.4vh; padding: 1.6vh 2.4vw; font: inherit; font-weight: 900; font-size: max(14px, 2.2vh); background: #2a2733; color: #f4f1ea; }
.shit-zoom .btn.go { background: #ff4fb4; color: #fff; }
.shit-zoom .btn b { opacity: .7; margin-right: .4em; }
.shit-credit { flex: none; font-size: max(9px, 1.1vh); color: rgba(244,241,234,.45); }
.shit-over { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 1vh; align-items: center; padding-top: 3vh; }
.shit-over .t { font-size: max(20px, 4vh); font-weight: 900; color: #ffcf5a; }
@keyframes shit-drop { from { transform: translateY(-4vh) rotate(-3deg); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes shit-pop { from { transform: scale(.8); } 60% { transform: scale(1.06); } to { transform: none; } }
@keyframes shit-flip { from { transform: rotateY(90deg); } to { transform: none; } }
@keyframes shit-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes shit-bump { from { transform: scale(1.8); } to { transform: none; } }
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Font size (vh) by text length, so long cards still fit.
const size = (text, base, min) => `${Math.max(min, base - Math.max(0, String(text).length - 30) * (base - min) / 110).toFixed(2)}vh`;

function promptHtml(prompt) {
  return String(prompt).split('_').map(esc).join('<span class="blank"></span>');
}
function filledHtml(prompt, answers) {
  return fillParts(prompt, answers).map((p) => (p.answer != null ? `<span class="a">${esc(p.answer)}</span>` : p.blank ? '<span class="blank"></span>' : esc(p.text))).join('');
}

export function createRenderer(stage, { seats }) {
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.append(st);
  }
  const root = document.createElement('div');
  root.className = 'shit';
  (stage.container ?? document.body).append(root);

  let view = null;          // this screen's view of the game
  let decision = null;      // the decision shown right now (own steps, judge, vote or public)
  let revealed = Infinity;  // during the reveal: how many answers are face up
  let winner = null;        // { index, owners } while the winner is shown
  let bump = new Set();     // seats whose score just went up
  let lastPrompt = null;
  let freshReady = new Set();

  const name = (g) => {
    const o = seats[g]?.occupant;
    return o?.type === 'human' ? o.user.name : o?.type === 'crowd' ? 'Chat' : o?.type === 'reserved' ? 'Streamer' : `${seats[g]?.name ?? `Seat ${g + 1}`} 🤖`;
  };
  const color = (g) => seats[g]?.color ?? '#888';
  const touch = () => !!stage.touchEnabled;
  const mySeat = () => view?.me?.seat ?? null;
  // Is the current decision this screen's to make (taps allowed)?
  const mine = () => {
    if (!decision || !touch()) return false;
    if (decision.seat == null) return !!decision.crowd;   // chat vote: anyone may tap
    return decision.seat === mySeat();
  };

  root.addEventListener('click', (e) => {
    const t = e.target.closest?.('[data-opt]');
    if (!t || !mine()) return;
    stage.tapOption?.(Number(t.dataset.opt));
  });

  function scoresHtml() {
    const v = view;
    return seats.map((_, g) => {
      const judge = v.judge === g && v.phase !== 'over';
      const answering = v.answerers.includes(g);
      const st = judge ? '⚖️' : v.phase === 'answer' && answering ? (v.ready[g] ? '✓' : '…') : '';
      return `<div class="shit-score${judge ? ' judge' : ''}${v.ready[g] && v.phase === 'answer' ? ' ready' : ''}${bump.has(g) ? ' bump' : ''}" style="--c:${esc(color(g))}">
        <i></i><span class="nm">${esc(name(g))}</span><span class="st">${st}</span><span class="pt">${v.scores[g]}</span></div>`;
    }).join('');
  }

  function cardHtml(text, { num = null, opt = null, chosen = null, extra = '', owner = null, cls = '' } = {}) {
    const tap = opt != null && mine();
    return `<div class="shit-card${tap ? ' tap' : ''}${chosen != null ? ' chosen' : ''} ${cls}"${tap ? ` data-opt="${opt}"` : ''} style="font-size:${size(text, 2.3, 1.35)}">
      ${esc(text)}${extra}
      ${chosen != null ? `<span class="tick">✓${chosen}</span>` : ''}
      ${num != null ? `<span class="num">${touch() ? num : `!${num}`}</span>` : ''}
      ${owner ?? ''}</div>`;
  }

  // Which option index the hand/row card k is in the current decision (or null: not tappable).
  function cardOption(k) {
    if (!decision || decision.kind !== 'answer' || decision.step !== 'hand') return null;
    const i = decision.options.findIndex((o) => o.data?.card === k);
    return i >= 0 && !decision.options[i].disabled ? i : null;
  }

  function areaHtml() {
    const v = view;
    const me = v.me;
    if (v.phase === 'over') {
      const order = seats.map((_, g) => g).sort((a, b) => v.scores[b] - v.scores[a]);
      return { cls: '', html: `<div class="shit-over"><div class="t">Final scores</div>${order.map((g) => `<div class="shit-score" style="--c:${esc(color(g))};min-width:40%"><i></i><span class="nm">${esc(name(g))}</span><span class="pt">${v.scores[g]}</span></div>`).join('')}</div>` };
    }
    if (v.phase === 'answer') {
      const chosenMark = (k) => {
        const at = me?.chosen?.indexOf(k) ?? -1;
        return at === -1 ? null : v.pick > 1 ? String(at + 1) : '';
      };
      if (v.row) {
        // Viewers Choice: the shared row, on stream and on phones
        return { cls: '', html: v.row.map((t, k) => cardHtml(t, { num: k + 1, opt: me?.answering ? cardOption(k) : null, chosen: me?.answering ? chosenMark(k) : null })).join('') };
      }
      if (me?.answering && me.hand) {
        return { cls: '', html: me.hand.map((t, k) => cardHtml(t, { num: k + 1, opt: cardOption(k), chosen: chosenMark(k) })).join('') };
      }
      // the stream (or the judge): one face-down card per answering player
      return { cls: 'answers', html: v.answerers.map((g) => `<div class="shit-card back ${v.ready[g] ? (freshReady.has(g) ? 'ready' : '') : 'waiting'}">${v.ready[g] ? 'S.H.I.T.' : '…'}</div>`).join('') };
    }
    // judge phase: the answers (face down until revealed)
    const answers = v.answers ?? [];
    const judgeTap = decision && (decision.kind === 'judge' && decision.step === 'list' || decision.kind === 'vote');
    const owners = winner?.owners;
    const html = answers.map((a, k) => {
      if (k >= revealed) return '<div class="shit-card back waiting">?</div>';
      const text = a.cards.map((c) => `<div class="ans">${esc(c)}</div>`).join('');
      const owner = owners ? `<div class="owner" style="--c:${esc(color(owners[k][0]))}">${owners[k].map((g) => esc(name(g))).join(' & ')}</div>` : '';
      const cls = `${k === revealed - 1 && revealed !== Infinity ? 'flip' : ''} ${winner ? (k === winner.index ? 'win' : 'lose') : ''}`;
      const tap = judgeTap && revealed === Infinity && mine();
      return `<div class="shit-card${tap ? ' tap' : ''} ${cls}"${tap ? ` data-opt="${k}"` : ''} style="font-size:${size(a.cards.join(' '), 2.2, 1.3)}">${text}<span class="num">${touch() ? k + 1 : `!${k + 1}`}</span>${owner}</div>`;
    }).join('');
    return { cls: 'answers', html, cols: Math.min(4, Math.max(2, Math.ceil(answers.length / 2))) };
  }

  function zoomHtml() {
    const v = view;
    if (!v?.prompt || v.phase === 'over') return null;
    // the winner
    if (winner?.zoom && v.last) {
      const a = v.last.answers[v.last.winner];
      return { cls: 'win', html: `<div class="big" style="font-size:${size(v.last.prompt.text + a.cards.join(''), 4.4, 2.6)}">
        <div class="head">🏆 Round ${v.last.round} goes to <b>${a.seats.map((g) => esc(name(g))).join(' & ')}</b></div>${filledHtml(v.last.prompt.text, a.cards)}</div>` };
    }
    // your own card, looked at before committing
    if (v.phase === 'answer' && v.me?.viewing != null && v.me.hand && decision?.step === 'inspect') {
      const card = v.me.hand[v.me.viewing];
      const chosen = (v.me.chosen ?? []).map((k) => v.me.hand[k]);
      const answers = chosen.length >= v.pick ? [card] : [...chosen, card];
      const btn = (i, label, go) => `<button class="btn${go ? ' go' : ''}" data-opt="${i}">${touch() ? '' : `<b>!${i + 1}</b>`}${esc(label)}</button>`;
      return { cls: '', html: `<div class="big" style="font-size:${size(v.prompt.text + card, 4.2, 2.4)}"><div class="head">Your card</div>${filledHtml(v.prompt.text, answers)}</div>
        <div class="btns">${btn(0, decision.options[0].label, false)}${btn(1, decision.options[1].label, true)}</div>` };
    }
    // the judge considers an answer (everyone sees it)
    if (v.phase === 'judge' && v.judgeViewing != null && v.answers?.[v.judgeViewing]) {
      const a = v.answers[v.judgeViewing];
      const judging = mine() && decision?.kind === 'judge' && decision.step === 'inspect';
      const btn = (i, label, go) => `<button class="btn${go ? ' go' : ''}" data-opt="${i}">${touch() ? '' : `<b>!${i + 1}</b>`}${esc(label)}</button>`;
      return { cls: '', html: `<div class="big" style="font-size:${size(v.prompt.text + a.cards.join(''), 4.4, 2.6)}"><div class="head">⚖️ ${esc(name(v.judge))} is looking at answer ${v.judgeViewing + 1}</div>${filledHtml(v.prompt.text, a.cards)}</div>
        ${judging ? `<div class="btns">${btn(0, decision.options[0].label, false)}${btn(1, decision.options[1].label, true)}</div>` : ''}` };
    }
    return null;
  }

  function noteHtml() {
    const v = view;
    const me = v.me;
    if (v.phase === 'over') return '';
    if (v.phase === 'answer') {
      if (me && v.judge === me.seat) return '⚖️ <b>You are the judge</b> this round — wait for the answers.';
      if (me?.answering) {
        const left = v.pick - (me.chosen?.length ?? 0);
        return left > 0 ? (v.pick > 1 ? `Pick <b>${v.pick} cards</b> — in blank order (${left} to go).` : 'Pick the card you want to play.') : '✓ Answer locked in — you can still change it until the time runs out.';
      }
      return v.row ? `Players: type the number of a card${v.pick > 1 ? ` — ${v.pick} cards, in blank order` : ''}.` : v.judge != null ? `⚖️ ${esc(name(v.judge))} judges this round. Players are picking their cards…` : 'Players are picking their cards…';
    }
    if (revealed !== Infinity) return 'The answers…';
    if (winner) return '';
    return v.judge != null ? `⚖️ <b>${esc(name(v.judge))}</b> picks the funniest answer.` : '<b>Chat</b>: vote for the funniest answer with its number!';
  }

  function render() {
    if (!view) return;
    const v = view;
    const isNew = v.prompt && v.prompt.text !== lastPrompt;
    lastPrompt = v.prompt?.text ?? null;
    const area = areaHtml();
    const zoom = zoomHtml();
    const credit = v.source === 'api' ? 'Cards: Cards Against Humanity (CC BY-NC-SA) via restagainsthumanity.com — not affiliated'
      : `Cards: Cards Against Humanity Family Edition (CC BY-NC-SA)${v.offline ? ' — card service not reachable, family pack used' : ''}`;
    root.innerHTML = `
      <div class="shit-top">
        <div class="shit-black${isNew ? ' new' : ''}" style="font-size:${size(v.prompt?.text ?? '', 3.3, 2.1)}">${v.prompt ? promptHtml(v.prompt.text) : ''}
          <div class="foot"><span>S.H.I.T.</span>${v.pick > 1 ? `<span class="pick">PICK ${v.pick}</span>` : ''}</div></div>
        <div class="shit-side">
          <div class="shit-round">Round ${v.round}<small>first to ${v.rules.target} points${v.adult ? ' · 🔞' : ''}</small></div>
          <div class="shit-scores">${scoresHtml()}</div>
          <div class="shit-note">${noteHtml()}</div>
        </div>
      </div>
      <div class="shit-area ${area.cls}" style="${area.cols ? `--cols:${area.cols}` : ''}">${area.html}</div>
      <div class="shit-credit">${esc(credit)}</div>
      <div class="shit-zoom${zoom ? ` show ${zoom.cls}` : ''}"><div class="box">${zoom?.html ?? ''}</div></div>`;
    freshReady = new Set();
  }

  return {
    async intro(game) {
      view = game.state;
      revealed = Infinity;
      render();
      await stage.wait(500);
    },

    async present(events, game) {
      for (const e of events) {
        if (e.type === 'ready' && e.ready) freshReady.add(e.seat);
        if (e.type === 'reveal') {
          // the answers flip over one after another
          view = game.state;
          decision = null;
          for (revealed = 0; revealed <= e.answers.length; revealed++) {
            render();
            if (revealed) stage.sfx?.play?.('clack');
            await stage.wait(revealed === 0 ? 900 : REVEAL_MS);
          }
          revealed = Infinity;
        }
        if (e.type === 'winner') {
          const next = game.state;
          winner = { index: e.index, owners: e.owners, zoom: true };
          bump = new Set(e.seats);
          decision = null;
          // show the round that just ended (the view has already moved on to the next prompt)
          view = { ...next, phase: 'judge', judge: e.judge, scores: e.scores, prompt: next.last.prompt, answers: next.last.answers.map((a) => ({ cards: a.cards })), judgeViewing: null, pick: next.last.prompt.pick, round: next.last.round, last: next.last };
          render();
          stage.sfx?.play?.('win');
          await stage.wait(WINNER_MS);
          // then everyone's names under their answers
          winner.zoom = false;
          render();
          await stage.wait(2600);
          winner = null;
          bump = new Set();
          view = next;
        }
        if (e.type === 'round') stage.sfx?.play?.('whoosh');
      }
      view = game.state;
      render();
    },

    showDecision(d, game) {
      decision = d;
      view = game.state;
      render();
    },

    dispose() {
      root.remove();
    },
  };
}
