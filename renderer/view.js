// Connects the Session to the current game's renderer.
export function createView(stage) {
  let r = null;
  let game = null;
  return {
    // opts.look: the game's look on this screen (manifest "looks"), or null
    async mount(module, g, seats, { look = null } = {}) {
      game = g;
      r = module.createRenderer(stage, { seats, look });
      await r.intro(g);
    },
    async present(events, g) { await r?.present(events, g); },
    // Tap targets belong to one decision: cleared before the renderer shows the next one.
    // g: what the renderer may see now (hidden games: this screen's view, fresh every time).
    decision(d, _seat, g = game) { stage.setTapTargets?.([]); r?.showDecision(d, g); },
    // The look changed mid-game: renderers that have looks redraw (setLook), others ignore it.
    setLook(look) { r?.setLook?.(look); },
    unmount() { stage.setTapTargets?.([]); r?.dispose(); r = null; game = null; },
  };
}
