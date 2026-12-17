// ⚙️ Setup on the game select screen (touch mode: phone app, web app, desktop app, itch.io demo).
//
// Desktop app (window.boardgamesDesktop, desktop/preload.cjs): Streamer mode (the companion inside
// the app: OBS overlay, Dock, Twitch login, control panel), window mode, resolution, UI scale,
// sound, Check for updates, Quit. Saved in settings.json by the app (desktop/display.js).
// Everywhere else: sound only, saved in the browser.

const AUDIO_KEY = 'boardgames.audio';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get: () => { try { return JSON.parse(localStorage.getItem(AUDIO_KEY) ?? 'null'); } catch { return null; } },
  set: (v) => { try { localStorage.setItem(AUDIO_KEY, JSON.stringify(v)); } catch { /* ignore */ } },
};

const WINDOW_MODES = [['windowed', 'Windowed'], ['borderless', 'Borderless'], ['fullscreen', 'Fullscreen']];
const UI_SCALES = ['auto', 0.75, 0.9, 1, 1.25, 1.5, 1.75, 2];
const fmtMb = (b) => (b ? `${(b / 1048576).toFixed(0)} MB` : '');

export class Setup {
  // sfx: the stage's sound effects (renderer/audio.js). desktop: window.boardgamesDesktop or null.
  // note: extra HTML under the button (the itch.io demo's line about the full version).
  constructor({ sfx, desktop = null, note = '' }) {
    Object.assign(this, { sfx, desktop, note });
    this.state = null;   // desktop: { settings, screen, resolution, resolutions, zoom }
    this.update = null;  // desktop: updater state
    this.streamer = null; // desktop: Streamer mode state
    this.modal = document.createElement('div');
    this.modal.className = 'lan-modal setup-modal';
    document.body.append(this.modal);
    this.modal.addEventListener('click', (e) => this.#click(e));
    this.modal.addEventListener('change', (e) => this.#change(e));
    this.modal.addEventListener('input', (e) => this.#input(e));
    document.addEventListener('click', (e) => { if (e.target.closest?.('[data-setup-open]')) this.open(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.modal.classList.contains('show')) this.close(); });
    desktop?.onSettingsChanged?.((st) => { this.state = st; this.#render(); });
    desktop?.updates?.onChange?.((info) => { this.update = info; this.#render(); });
    desktop?.streamer?.onChange?.((st) => { this.streamer = st; this.#render(); });
  }

  // Loads the saved sound settings into sfx. Call once at start.
  async init() {
    if (this.desktop) {
      this.state = await this.desktop.getSettings();
      this.update = await this.desktop.updates.get();
      this.streamer = await this.desktop.streamer?.get();
      this.version = await this.desktop.version();
    }
    const a = this.#audio();
    this.sfx.setVolume(a.sfxVolume);
    this.sfx.muted = a.muted;
  }

  #audio() {
    const s = this.desktop ? this.state?.settings : store.get();
    return { sfxVolume: typeof s?.sfxVolume === 'number' ? s.sfxVolume : this.sfx.volume, muted: typeof s?.muted === 'boolean' ? s.muted : this.sfx.muted };
  }

  async #saveAudio(patch) {
    const a = { ...this.#audio(), ...patch };
    this.sfx.setVolume(a.sfxVolume);
    this.sfx.muted = a.muted;
    if (this.desktop) this.state = await this.desktop.setSettings({ ...this.state.settings, ...a });
    else store.set(a);
  }

  buttonHtml() {
    return `<div class="lan-box setup-row"><button class="lan-btn ghost" data-setup-open aria-label="Setup">⚙️ Setup</button>${this.note}</div>`;
  }

  open() { this.modal.classList.add('show'); this.#render(); }
  close() { this.modal.classList.remove('show'); this.modal.innerHTML = ''; }

  #render() {
    if (!this.modal.classList.contains('show')) return;
    const a = this.#audio();
    const sections = [];
    if (this.desktop?.streamer && this.streamer) sections.push(this.#streamerHtml());
    if (this.desktop && this.state) sections.push(this.#displayHtml());
    sections.push(`<section><h3>Sound</h3>
      <label class="setup-line"><span>Volume</span><input type="range" min="0" max="100" step="5" value="${Math.round(a.sfxVolume * 100)}" data-set="volume"><b>${Math.round(a.sfxVolume * 100)}%</b></label>
      <label class="setup-line check"><input type="checkbox" data-set="muted" ${a.muted ? 'checked' : ''}><span>Mute all sounds</span></label></section>`);
    if (this.desktop) sections.push(this.#updatesHtml());
    this.modal.innerHTML = `<div class="lan-card setup-card"><h2>Setup</h2>${sections.join('')}
      <div class="lan-row">${this.desktop ? '<button class="lan-btn ghost" data-act="quit">Quit</button>' : ''}<button class="lan-btn" data-act="close" data-enter>Done</button></div></div>`;
  }

  #streamerHtml() {
    const st = this.streamer;
    const copy = (label, url) => `<div class="setup-line"><span>${label}</span><input readonly value="${esc(url)}"><button class="lan-btn ghost" data-copy="${esc(url)}">Copy</button></div>`;
    let body = '';
    if (st.status === 'running') {
      body = `<p>Running (v${esc(st.version)}). Keep this app open while you stream.</p>
        ${copy('OBS overlay', st.urls.overlay)}${copy('OBS dock', st.urls.dock)}
        <div class="lan-row" style="justify-content:flex-start"><button class="lan-btn" data-act="panel">🎥 Open control panel</button>${this.desktop.streamer.openStreamerBotFolder ? '<button class="lan-btn ghost" data-act="sb-folder">📂 Streamer.bot files</button>' : ''}</div>
        <p class="muted small">Twitch login, bot account, Phone players and the overlay's options (Lumia and Streamer.bot alerts) are in the control panel. Streamer.bot files: the import (BoardGames.sb) and a read-me.</p>`;
    } else if (st.status === 'starting' || st.status === 'restarting') body = '<p>Starting…</p>';
    else if (st.status === 'error') body = `<p class="setup-error">${esc(st.error)}</p><button class="lan-btn ghost" data-act="streamer-retry">Try again</button>`;
    else body = '<p class="muted small">For streamers: runs the companion inside this app — the OBS overlay, the streamer dock, your Twitch login and the control panel. Same addresses and data as <b>StreamBoardGames.exe</b>, so OBS keeps working; close the exe first.</p>';
    return `<section><h3>Streamer mode</h3>
      <label class="setup-line check"><input type="checkbox" data-set="streamerMode" ${st.on ? 'checked' : ''}><span>Streamer mode</span></label>
      ${body}</section>`;
  }

  #displayHtml() {
    const { settings: s, resolution, resolutions, zoom } = this.state;
    const list = resolutions[s.windowMode] ?? [];
    const resLabel = (r) => `${r.width} × ${r.height}`;
    const res = s.windowMode === 'windowed'
      ? `<label class="setup-line"><span>Window size</span><select data-set="resolution">
          <option value="" ${s.resolution ? '' : 'selected'}>Automatic (${resLabel(resolution)})</option>
          ${list.map((r) => `<option value="${r.width}x${r.height}" ${s.resolution?.width === r.width && s.resolution?.height === r.height ? 'selected' : ''}>${resLabel(r)}</option>`).join('')}
        </select></label>`
      : `<div class="setup-line"><span>Resolution</span><b>${resLabel(resolution)} (your screen)</b></div>`;
    return `<section><h3>Display</h3>
      <label class="setup-line"><span>Window mode</span><select data-set="windowMode">${WINDOW_MODES.map(([id, name]) => `<option value="${id}" ${s.windowMode === id ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
      ${res}
      <label class="setup-line"><span>UI scale</span><select data-set="uiScale">${UI_SCALES.map((v) => `<option value="${v}" ${s.uiScale === v ? 'selected' : ''}>${v === 'auto' ? `Automatic (${Math.round(zoom * 100)}%)` : `${Math.round(v * 100)}%`}</option>`).join('')}</select></label>
    </section>`;
  }

  #updatesHtml() {
    const u = this.update ?? { status: 'idle' };
    const cur = esc(u.current ?? this.version ?? '');
    const why = { source: 'Running from source: updates are for installed copies.', portable: 'This copy wasn\'t installed with the setup, so it can\'t update itself. Download the new version from the releases page.', itch: 'Updated by the itch.io app.', steam: 'Updated by Steam.', build: 'Updates are off in this build.' };
    let body;
    switch (u.status) {
      case 'off': body = `<p class="muted">${esc(why[u.reason] ?? why.build)}</p>`; break;
      case 'checking': body = '<p>Checking…</p>'; break;
      case 'latest': body = '<p>You have the newest version.</p><button class="lan-btn ghost" data-act="check">Check again</button>'; break;
      case 'available': body = `<p><b>Version ${esc(u.latest)}</b> is out${u.size ? ` (${fmtMb(u.size)})` : ''}.</p>
        ${(u.notes ?? []).slice(0, 3).map((n) => `<details><summary>What's new in ${esc(n.version)}</summary><div class="setup-notes">${esc(String(n.note).replace(/<[^>]+>/g, ' ')).slice(0, 1500)}</div></details>`).join('')}
        <button class="lan-btn" data-act="download">Update now</button>`; break;
      case 'downloading': body = `<p>Downloading… ${u.percent ?? 0}%</p>`; break;
      case 'ready': body = '<p>The update is ready. The app closes, installs it and opens again.</p><button class="lan-btn" data-act="install">Restart and update</button>'; break;
      case 'error': body = `<p class="muted">Couldn't check: ${esc(u.error ?? '')}</p><button class="lan-btn ghost" data-act="check">Try again</button>`; break;
      default: body = '<button class="lan-btn ghost" data-act="check">Check for updates</button>';
    }
    return `<section><h3>Updates <small>version ${cur}</small></h3>${body}</section>`;
  }

  async #click(e) {
    if (e.target === this.modal) return this.close();
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'close') this.close();
    if (act === 'quit') this.desktop?.quit();
    if (act === 'panel') this.desktop.streamer.openPanel();
    if (act === 'sb-folder') this.desktop.streamer.openStreamerBotFolder();
    if (act === 'streamer-retry') { this.streamer = await this.desktop.streamer.retry(); this.#render(); }
    const copy = e.target.closest?.('[data-copy]')?.dataset.copy;
    if (copy) {
      const btn = e.target.closest('[data-copy]');
      navigator.clipboard.writeText(copy).then(() => { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); }, () => {});
    }
    if (act === 'check') { this.update = { ...this.update, status: 'checking' }; this.#render(); this.update = await this.desktop.updates.check(); this.#render(); }
    if (act === 'download') { this.update = await this.desktop.updates.download(); this.#render(); }
    if (act === 'install') this.desktop.updates.install();
  }

  async #change(e) {
    const t = e.target;
    const key = t.dataset?.set;
    if (!key) return;
    if (key === 'muted') return this.#saveAudio({ muted: t.checked });
    if (key === 'streamerMode') {
      this.streamer = { ...this.streamer, on: t.checked, status: t.checked ? 'starting' : 'off' };
      this.#render();
      this.streamer = await this.desktop.streamer.set(t.checked);
      this.state = await this.desktop.getSettings(); // setSettings above changed settings.json too
      return this.#render();
    }
    if (!this.desktop || !this.state) return;
    const s = { ...this.state.settings };
    if (key === 'windowMode') { s.windowMode = t.value; s.resolution = null; }
    if (key === 'resolution') { const [w, h] = t.value.split('x').map(Number); s.resolution = t.value ? { width: w, height: h } : null; }
    if (key === 'uiScale') s.uiScale = t.value === 'auto' ? 'auto' : Number(t.value);
    this.state = await this.desktop.setSettings(s);
    this.#render();
  }

  #input(e) {
    if (e.target.dataset?.set !== 'volume') return;
    const v = Number(e.target.value) / 100;
    e.target.nextElementSibling.textContent = `${Math.round(v * 100)}%`;
    clearTimeout(this.volTimer);
    this.sfx.setVolume(v);
    this.volTimer = setTimeout(() => { this.#saveAudio({ sfxVolume: v }); this.sfx.play?.('step'); }, 200);
  }
}
