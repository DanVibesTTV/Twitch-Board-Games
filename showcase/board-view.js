// The showcase board on a 2D canvas: draws a game adapter's board texture, dims everything that is
// not highlighted, makes highlights glow, and zooms smoothly to them. Used by the Rules showcase
// page (showcase.js) and by the in-game rules presenter (presenter.js).

export class BoardView {
  // canvas: the <canvas> to draw on. game: what an adapter's build() returned.
  // insets(): { top, bottom, left, right } in CSS px the board should keep clear of (e.g. a caption).
  constructor(canvas, game, { insets = () => ({ top: 0, bottom: 0 }), interactive = true } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.layer = document.createElement('canvas');
    this.lg = this.layer.getContext('2d');
    this.game = game;
    this.insets = insets;
    this.highlights = [];   // [{ key } | { group }, with .color]
    this.hover = null;
    this.spotlight = true;
    this.view = { zoom: 1, cx: 0.5, cy: 0.5 };
    this.target = { zoom: 1, cx: 0.5, cy: 0.5 };
    this.W = 0; this.H = 0; this.DPR = 1;
    this.dragging = false;
    this.running = true;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    if (interactive) this.#input();
    const loop = (t) => { if (!this.running) return; this.#frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  destroy() { this.running = false; this.ro.disconnect(); }

  setGame(game) { this.game = game; }

  resize() {
    this.DPR = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.W = Math.max(1, Math.round(r.width * this.DPR));
    this.H = Math.max(1, Math.round(r.height * this.DPR));
    this.canvas.width = this.layer.width = this.W;
    this.canvas.height = this.layer.height = this.H;
  }

  // Region keys a highlight covers.
  keysOf(h) { return h.group ? this.game.groups.get(h.group)?.keys ?? [] : [h.key]; }

  // The free area (device px) after insets, and its centre.
  #area() {
    const ins = this.insets();
    const top = (ins.top ?? 0) * this.DPR, bottom = (ins.bottom ?? 0) * this.DPR;
    const left = (ins.left ?? 0) * this.DPR, right = (ins.right ?? 0) * this.DPR;
    const h = Math.max(1, this.H - top - bottom), w = Math.max(1, this.W - left - right);
    return { w, h, cx: left + w / 2, cy: top + h / 2 };
  }
  #side(zoom = this.view.zoom) { const a = this.#area(); return Math.min(a.w, a.h) * 0.96 * zoom; }
  toScreen([u, v]) { const a = this.#area(); const s = this.#side(); return [a.cx + (u - this.view.cx) * s, a.cy + (v - this.view.cy) * s]; }
  toUV(x, y) { const a = this.#area(); const s = this.#side(); return [this.view.cx + (x - a.cx) / s, this.view.cy + (y - a.cy) / s]; }

  #path(ctx, poly) {
    ctx.beginPath();
    poly.forEach((p, n) => { const [x, y] = this.toScreen(p); if (n) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
  }

  // Zoom to these highlights ([] = the whole board). snap: no animation.
  fitTo(hs, { snap = false, maxZoom = 2, fill = 0.62 } = {}) {
    const pts = hs.flatMap((h) => this.keysOf(h)).map((k) => this.game.regions.get(k)).filter(Boolean).flatMap((r) => r.poly);
    if (!pts.length) this.target = { zoom: 1, cx: 0.5, cy: 0.5 };
    else {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const zoom = Math.max(1, Math.min(maxZoom, fill / Math.max(x1 - x0, y1 - y0)));
      // Pan only as far as the board's edges allow: never slide the board off its free area.
      const a = this.#area(), side = this.#side(zoom);
      const clamp = (c, half) => (half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, c)));
      this.target = { zoom, cx: clamp((x0 + x1) / 2, a.w / side / 2), cy: clamp((y0 + y1) / 2, a.h / side / 2) };
    }
    if (snap) this.view = { ...this.target };
  }

  // The highlight under a pointer event, as the adapter resolves it for a pick mode (or null).
  hit(e, pickMode) {
    const r = this.canvas.getBoundingClientRect();
    const p = this.toUV((e.clientX - r.left) * this.DPR, (e.clientY - r.top) * this.DPR);
    for (const reg of this.game.regions.values()) if (reg.clickable && inside(p, reg.poly)) return this.game.pick(reg.key, pickMode);
    return null;
  }

  #frame(t) {
    const { g, lg, W, H, DPR } = this;
    const v = this.view, tg = this.target, k = 0.14;
    v.zoom += (tg.zoom - v.zoom) * k; v.cx += (tg.cx - v.cx) * k; v.cy += (tg.cy - v.cy) * k;

    g.clearRect(0, 0, W, H);
    const s = this.#side();
    const [ox, oy] = this.toScreen([0, 0]);
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.game.texture, ox, oy, s, s);

    const lit = this.highlights.map((h) => ({ h, regions: this.keysOf(h).map((key) => this.game.regions.get(key)).filter(Boolean) }));
    if (lit.length && this.spotlight) {
      lg.clearRect(0, 0, W, H);
      lg.globalCompositeOperation = 'source-over';
      lg.fillStyle = 'rgba(6, 4, 14, 0.66)';
      lg.fillRect(0, 0, W, H);
      lg.globalCompositeOperation = 'destination-out';
      lg.fillStyle = '#000';
      for (const { regions } of lit) for (const r of regions) { this.#path(lg, r.poly); lg.fill(); }
      // only dim the board itself, not the (possibly transparent) surroundings
      lg.globalCompositeOperation = 'destination-in';
      lg.drawImage(this.game.texture, ox, oy, s, s);
      g.drawImage(this.layer, 0, 0);
    }

    const pulse = 0.5 + 0.5 * Math.sin(t / 380);
    g.lineJoin = 'round';
    for (const { h, regions } of lit) {
      for (const r of regions) {
        this.#path(g, r.poly);
        g.save();
        g.shadowColor = h.color;
        g.shadowBlur = (10 + 14 * pulse) * DPR;
        g.strokeStyle = h.color;
        g.lineWidth = (r.hidden ? 1.5 : 3 + pulse) * DPR;
        g.globalAlpha = r.hidden ? 0.5 : 1;
        g.stroke();
        g.globalAlpha = 0.12 + 0.08 * pulse;
        g.fillStyle = h.color;
        if (!r.hidden) g.fill();
        g.restore();
      }
    }

    if (this.hover && !this.dragging) {
      for (const key of this.keysOf(this.hover)) {
        const r = this.game.regions.get(key);
        if (!r || r.hidden) continue;
        this.#path(g, r.poly);
        g.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        g.lineWidth = 1.5 * DPR;
        g.stroke();
      }
    }
  }

  // Drag to pan, wheel to zoom, double-click for the whole board. onPick(highlight|null, event)
  // and onHover are set by the page.
  #input() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, cx: this.target.cx, cy: this.target.cy }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (!this.dragging && Math.hypot(dx, dy) > 5) { this.dragging = true; c.classList.add('dragging'); }
        if (this.dragging) {
          const s = this.#side() / this.DPR;
          this.target.cx = this.view.cx = down.cx - dx / s;
          this.target.cy = this.view.cy = down.cy - dy / s;
        }
        return;
      }
      this.hover = this.onHover ? this.onHover(e) : null;
    });
    c.addEventListener('pointerup', (e) => {
      if (down && !this.dragging) this.onPick?.(e);
      down = null; this.dragging = false; c.classList.remove('dragging');
    });
    c.addEventListener('pointerleave', () => { this.hover = null; });
    c.addEventListener('dblclick', () => this.fitTo([]));
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const mx = (e.clientX - r.left) * this.DPR, my = (e.clientY - r.top) * this.DPR;
      const before = this.toUV(mx, my);
      this.view.zoom = this.target.zoom = Math.max(0.6, Math.min(5, this.target.zoom * Math.exp(-e.deltaY * 0.0015)));
      const after = this.toUV(mx, my);
      this.target.cx = this.view.cx += before[0] - after[0];
      this.target.cy = this.view.cy += before[1] - after[1];
    }, { passive: false });
  }
}

function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

// Showcase adapters by game id (showcase/games/index.json lists the games that have one).
export async function loadAdapter(gameId) {
  if (!/^[a-z0-9-]+$/.test(gameId ?? '')) return null;
  try { return await import(`./games/${gameId}.js`); } catch { return null; }
}
