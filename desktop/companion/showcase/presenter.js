// In-game rules presenter: the showcase board plus a caption, one rule chapter per page. The
// overlay shows it on stream (!bg rules, then !next / !previous / !close from the streamer or
// the dock); the phone app opens it with the "?" next to the game name. Page state lives with
// whoever drives it (the Session, or the HUD for a local-only view); this only draws.

import { BoardView, esc, md, loadAdapter } from './board-view.js';

const CSS = `
.rp { position: absolute; inset: 0; z-index: 40; display: flex; flex-direction: column; pointer-events: auto;
  background: radial-gradient(circle at 50% 42%, rgba(26, 20, 48, 0.97), rgba(7, 5, 13, 0.97) 72%); font-family: "Inter", "Segoe UI", system-ui, sans-serif; color: #f4f1ea; }
.rp canvas { flex: 1; width: 100%; min-height: 0; display: block; }
.rp-cap { position: absolute; left: 50%; bottom: 3.5%; transform: translateX(-50%); width: min(820px, 92%); box-sizing: border-box;
  background: rgba(16, 12, 28, 0.9); border: 1px solid rgba(34, 211, 238, 0.45); border-radius: 14px; padding: 14px 20px 12px;
  box-shadow: 0 0 30px rgba(34, 211, 238, 0.15); font-size: clamp(14px, 1.15vw, 22px); }
.rp-step { font-size: .7em; text-transform: uppercase; letter-spacing: .14em; color: #22d3ee; display: flex; justify-content: space-between; gap: 12px; }
.rp-step span:last-child { color: rgba(244, 241, 234, 0.5); letter-spacing: .04em; text-transform: none; }
.rp-cap h3 { margin: 2px 0 6px; font-size: 1.45em; }
.rp-cap p { margin: 0 0 4px; line-height: 1.42; }
.rp-cap b { color: #fff; }
.rp-dots { display: flex; gap: 5px; margin-top: 8px; }
.rp-dots i { flex: 1; height: 3px; border-radius: 2px; background: rgba(255, 255, 255, 0.14); }
.rp-dots i.on { background: #22d3ee; box-shadow: 0 0 6px #22d3ee; }
.rp-nav { display: flex; gap: 8px; margin-top: 10px; }
.rp .rp-nav button { flex: 1; font: inherit; font-weight: 700; font-size: .9em; color: inherit; background: #2a2440; border: 1px solid rgba(190, 170, 255, 0.25); border-radius: 10px; padding: 10px; cursor: pointer; }
.rp .rp-nav button:disabled { opacity: .35; cursor: default; }
.rp .rp-nav button.close { flex: 0 0 auto; background: linear-gradient(90deg, #7c3aed, #db2777); border: none; padding: 10px 16px; }
.rp-title { position: absolute; top: 3%; left: 50%; transform: translateX(-50%); font-weight: 800; font-size: clamp(14px, 1.2vw, 22px);
  padding: 6px 16px; border-radius: 99px; background: rgba(16, 12, 28, 0.8); border: 1px solid rgba(232, 121, 249, 0.45); white-space: nowrap; }
/* wide screens (stream, phone in landscape): caption beside the board */
.rp.wide .rp-cap { left: auto; right: 3.5%; top: 50%; bottom: auto; transform: translateY(-50%); width: min(600px, 38%); max-height: 88%; overflow: auto; }
.rp.wide .rp-title { left: 3.5%; transform: none; }
`;

export async function createPresenter(root, { gameId, rules = {}, gameName = '', controls = false, hint = '', onAction = () => {} }) {
  const adapter = await loadAdapter(gameId);
  if (!adapter) return null;
  if (!document.getElementById('rp-css')) {
    const st = document.createElement('style');
    st.id = 'rp-css';
    st.textContent = CSS;
    document.head.append(st);
  }
  const game = adapter.build(rules);
  const chapters = game.rulebook.chapters;
  const box = document.createElement('div');
  box.className = 'rp';
  box.innerHTML = `<canvas></canvas><div class="rp-title">${esc(gameName || adapter.name)} · Rules</div>
    <div class="rp-cap"><div class="rp-step"><span></span><span>${esc(hint)}</span></div><h3></h3><div class="rp-text"></div>
    <div class="rp-dots">${chapters.map(() => '<i></i>').join('')}</div>
    ${controls ? '<div class="rp-nav"><button data-a="prev">◀ Previous</button><button data-a="next">Next ▶</button><button data-a="close" class="close">✕ Close</button></div>' : ''}</div>`;
  root.append(box);
  const cap = box.querySelector('.rp-cap');
  box.addEventListener('click', (e) => {
    const a = e.target.closest('button[data-a]')?.dataset.a;
    if (a) { e.stopPropagation(); onAction(a); }
  });
  const board = new BoardView(box.querySelector('canvas'), game, {
    interactive: false,
    insets: () => (wide() ? { top: 20, bottom: 20, left: 10, right: cap.offsetWidth + box.clientWidth * 0.05 } : { top: 50, bottom: cap.offsetHeight + 30 }),
  });
  function wide() { return box.clientWidth > box.clientHeight * 1.25; }
  const layout = () => box.classList.toggle('wide', wide());
  const ro = new ResizeObserver(() => { layout(); if (page >= 0) refit(); });
  ro.observe(box);
  layout();
  function refit() {
    const ch = chapters[page];
    requestAnimationFrame(() => board.fitTo(ch.focus?.all ? [] : board.highlights, { fill: 0.6, maxZoom: adapter.view?.maxZoom ?? 2 }));
  }
  let page = -1;

  function show(n) {
    page = Math.max(0, Math.min(chapters.length - 1, n));
    const ch = chapters[page];
    box.querySelector('.rp-step span').textContent = `${page + 1} / ${chapters.length}`;
    box.querySelector('h3').textContent = ch.title;
    box.querySelector('.rp-text').innerHTML = ch.text.map((t) => `<p>${md(t)}</p>`).join('');
    box.querySelectorAll('.rp-dots i').forEach((d, k) => d.classList.toggle('on', k <= page));
    if (controls) {
      box.querySelector('[data-a=prev]').disabled = page === 0;
      box.querySelector('[data-a=next]').disabled = page === chapters.length - 1;
    }
    const focus = game.focus(ch.focus);
    board.highlights = focus.map((h) => ({ ...h, color: h.color ?? (h.group ? game.groups.get(h.group)?.color : '#22d3ee') }));
    refit(); // after the caption has its new size
  }

  return {
    pages: chapters.length,
    get page() { return page; },
    show,
    destroy() { ro.disconnect(); board.destroy(); box.remove(); },
  };
}
