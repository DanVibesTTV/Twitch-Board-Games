// Word list editor: the streamer's own themes for word games (Glyph Hunt, later Hexagram).
// One module, three places:
//   - companion panel → "Word lists" card → ui/wordlists/?bridge=node (saved in the app's data file)
//   - phone app → 📝 Word lists on the game select screen (openWordListsModal, saved on the phone)
//   - any browser → ui/wordlists/ (saved in that browser; export/import moves themes elsewhere)
// The data side is core/words/index.js (WordListStore); this file is only the screen.

import { WordListStore, checkWords, findInside, WORD_MIN, WORD_MAX } from '../../core/words/index.js';

const STYLE_ID = 'wl-style';
const MIN_PLAYABLE = 6;

const CSS = `
.wl { --bg: #14121f; --card: #1d1a2c; --line: rgba(255,255,255,.09); --muted: rgba(238,242,255,.6); --accent: #a970ff; --ok: #4ade80; --warn: #ffcf5a; --bad: #f87171;
  display: flex; flex-direction: column; gap: 12px; height: 100%; min-height: 0; color: #eef2ff; font: 14px/1.45 "Inter", "Segoe UI", system-ui, sans-serif; }
.wl * { box-sizing: border-box; }
.wl button, .wl input, .wl textarea { font: inherit; color: inherit; }
.wl button, body.touch .wl button { cursor: pointer; border: 1px solid var(--line); background: #2a2540; border-radius: 8px; padding: 7px 12px; }
.wl button:hover, body.touch .wl button:hover { background: #352e52; }
.wl button.primary, body.touch .wl button.primary { background: var(--accent); border-color: var(--accent); color: #0d0b16; font-weight: 700; }
.wl button.danger { color: var(--bad); }
.wl button:disabled { opacity: .45; cursor: default; }
.wl-top { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.wl-top h1 { font-size: 20px; margin: 0 auto 0 0; }
.wl-top .close { font-size: 18px; padding: 4px 12px; }
.wl-intro { margin: 0; color: var(--muted); font-size: 13px; }
.wl-main { display: grid; grid-template-columns: minmax(220px, 320px) 1fr; gap: 12px; flex: 1; min-height: 0; }
.wl-list { display: flex; flex-direction: column; gap: 6px; min-height: 0; overflow: auto; padding-right: 4px; }
.wl-list input[type=search] { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; position: sticky; top: 0; z-index: 1; }
.wl-group { font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin: 8px 0 2px; }
.wl-item { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 8px; background: var(--card); border: 1px solid transparent; cursor: pointer; }
.wl-item:hover { border-color: var(--line); }
.wl-item.sel { border-color: var(--accent); }
.wl-item.off { opacity: .5; }
.wl-item .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wl-item .ct { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.wl-item .low { color: var(--warn); }
.wl-detail { background: var(--card); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 10px; min-height: 0; overflow: auto; }
.wl-detail .empty { color: var(--muted); margin: auto; text-align: center; }
.wl-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.wl-detail input[type=text] { flex: 1; min-width: 180px; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font-size: 16px; font-weight: 700; }
.wl-detail textarea { width: 100%; min-height: 220px; flex: 1; resize: vertical; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 10px; line-height: 1.6; }
.wl-detail h2 { margin: 0; font-size: 18px; }
.wl-switch { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
.wl-check { font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
.wl-check .ok { color: var(--ok); }
.wl-check .warn { color: var(--warn); }
.wl-check .bad { color: var(--bad); }
.wl-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.wl-chips span { background: var(--bg); border: 1px solid var(--line); border-radius: 999px; padding: 3px 10px; font-size: 13px; }
.wl-status { min-height: 1.4em; font-size: 13px; color: var(--ok); }
.wl-status.err { color: var(--bad); }
.wl-dialog { position: fixed; inset: 0; z-index: 10001; background: rgba(5,4,12,.7); display: grid; place-items: center; padding: 16px; }
.wl-dialog > div { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; width: min(560px, 100%); display: flex; flex-direction: column; gap: 10px; }
.wl-dialog textarea { min-height: 180px; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 10px; width: 100%; }
.wl-modal { position: fixed; inset: 0; z-index: 10000; background: #0e0c18; padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)); }
@media (max-width: 700px), (max-height: 500px) {
  .wl-main { grid-template-columns: minmax(160px, 38%) 1fr; }
  .wl-detail textarea { min-height: 120px; }
  .wl-intro { display: none; }
}
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PROBLEM = { short: `under ${WORD_MIN} letters`, long: `over ${WORD_MAX} letters`, duplicate: 'twice', empty: 'no letters' };
const splitWords = (text) => String(text ?? '').split(/[\n,;]+/).map((w) => w.trim()).filter(Boolean);

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Mounts the editor into `container`. Returns { destroy }.
export function mountWordLists(container, { store = new WordListStore(), onClose = null, where = '' } = {}) {
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.append(st);
  }
  const root = document.createElement('div');
  root.className = 'wl';
  container.append(root);

  let selected = store.list().find((t) => t.custom)?.id ?? null;
  let filter = '';
  let dirty = false;      // unsaved edits in the selected custom theme
  let status = { text: '', err: false };

  const setStatus = (text, err = false) => { status = { text, err }; const el = root.querySelector('.wl-status'); if (el) { el.textContent = text; el.classList.toggle('err', err); } };
  const confirmLeave = () => !dirty || window.confirm('Your changes to this theme aren\'t saved yet. Throw them away?');

  function listHtml() {
    const q = filter.toLowerCase();
    const all = store.list().filter((t) => !q || t.theme.toLowerCase().includes(q));
    const item = (t) => {
      const usable = checkWords(t.words).words.length;
      return `<div class="wl-item${t.id === selected ? ' sel' : ''}${t.enabled ? '' : ' off'}" data-id="${esc(t.id)}">
        <span class="nm">${t.custom ? '⭐ ' : ''}${esc(t.theme)}</span>
        <span class="ct${usable < MIN_PLAYABLE ? ' low' : ''}">${usable}</span></div>`;
    };
    const own = all.filter((t) => t.custom);
    const cur = all.filter((t) => !t.custom);
    return `<input type="search" placeholder="Search themes…" value="${esc(filter)}" data-act="filter">
      <div class="wl-group">Your themes (${own.length})</div>
      ${own.length ? own.map(item).join('') : '<div class="wl-intro">None yet — press <b>New theme</b>.</div>'}
      <div class="wl-group">Built in (${cur.length})</div>
      ${cur.map(item).join('')}`;
  }

  // Live check of the textarea: what will be left out and which words hide inside others.
  function checkHtml(words) {
    const { words: ok, problems } = checkWords(words);
    const inside = findInside(ok);
    const lines = [];
    lines.push(ok.length >= MIN_PLAYABLE
      ? `<span class="ok">✓ ${ok.length} usable words</span>`
      : `<span class="warn">${ok.length} usable words — a theme needs at least ${MIN_PLAYABLE} to be played</span>`);
    for (const p of problems) lines.push(`<span class="bad">✗ “${esc(p.text)}” is left out: ${PROBLEM[p.problem] ?? p.problem}${p.problem === 'duplicate' ? ` (same as “${esc(p.other)}”)` : ''}</span>`);
    for (const p of inside) lines.push(`<span class="warn">⚠ “${esc(p.inner)}” hides inside “${esc(p.outer)}”${p.backwards ? ' (backwards)' : ''} — they're never used in the same grid</span>`);
    return lines.join('');
  }

  function detailHtml() {
    const t = selected ? store.get(selected) : null;
    if (!t) return '<div class="empty">Pick a theme on the left, or press <b>New theme</b>.<br><br>Words may be several words long ("Ice cream"); spaces and punctuation are ignored in the grid.</div>';
    const toggle = `<label class="wl-switch"><input type="checkbox" data-act="enabled" ${t.enabled ? 'checked' : ''}> Use in games</label>`;
    if (!t.custom) {
      return `<div class="wl-row"><h2>${esc(t.theme)}</h2></div>
        <div class="wl-row">${toggle}<button data-act="copy">Copy to my themes</button></div>
        <div class="wl-intro">Built-in themes can't be changed — copy one to make your own version.</div>
        <div class="wl-chips">${t.words.map((w) => `<span>${esc(w)}</span>`).join('')}</div>`;
    }
    return `<div class="wl-row"><input type="text" maxlength="60" value="${esc(t.theme)}" data-act="name" aria-label="Theme name"></div>
      <div class="wl-row">${toggle}<span style="flex:1"></span><button data-act="export">Export</button><button class="danger" data-act="delete">Delete</button></div>
      <textarea data-act="words" spellcheck="false" placeholder="One word per line (or separated by commas)">${esc(t.words.join('\n'))}</textarea>
      <div class="wl-check">${checkHtml(t.words)}</div>
      <div class="wl-row"><button class="primary" data-act="save" disabled>Save</button><span class="wl-status"></span></div>`;
  }

  function render() {
    root.innerHTML = `
      <div class="wl-top">
        <h1>📝 Word lists</h1>
        <button data-act="new">+ New theme</button>
        <button data-act="import">Import…</button>
        <button data-act="export-all"${store.list().some((t) => t.custom) ? '' : ' disabled'}>Export all mine</button>
        ${onClose ? '<button class="close" data-act="close" aria-label="Close">✕</button>' : ''}
      </div>
      <p class="wl-intro">Themes for Glyph Hunt (and later word games). Add your own — channel in-jokes, emote names, your mods — or switch built-in ones off.
        Words are 3–12 letters. ${esc(where)}</p>
      <div class="wl-main"><div class="wl-list">${listHtml()}</div><div class="wl-detail">${detailHtml()}</div></div>
      ${status.text ? '' : ''}`;
    dirty = false;
  }

  function select(id) {
    if (id === selected || !confirmLeave()) return;
    selected = id;
    status = { text: '', err: false };
    render();
  }

  function save() {
    const name = root.querySelector('[data-act="name"]')?.value ?? '';
    const words = splitWords(root.querySelector('[data-act="words"]')?.value);
    try {
      const { problems } = store.update(selected, { theme: name, words });
      render();
      setStatus(`Saved${problems.length ? ` — ${problems.length} word${problems.length === 1 ? '' : 's'} left out` : ''}.`);
    } catch (err) { setStatus(err.message, true); }
  }

  function importDialog() {
    const dlg = document.createElement('div');
    dlg.className = 'wl-dialog';
    dlg.innerHTML = `<div>
      <h2 style="margin:0">Import themes</h2>
      <p class="wl-intro" style="display:block">Pick a file exported from Stream Board Games (.json) or a text file: first line = theme name, then one word per line or separated by commas. Or paste it below.</p>
      <input type="file" accept=".json,.txt,application/json,text/plain">
      <textarea placeholder="# My theme&#10;First word&#10;Second word, Third word"></textarea>
      <div class="wl-row"><span style="flex:1"></span><button data-d="cancel">Cancel</button><button class="primary" data-d="ok">Import</button></div>
      <div class="wl-status"></div></div>`;
    document.body.append(dlg);
    const area = dlg.querySelector('textarea');
    dlg.querySelector('input[type=file]').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) area.value = await f.text();
    });
    dlg.addEventListener('click', (e) => {
      const d = e.target.closest('[data-d]')?.dataset.d;
      if (d === 'cancel' || e.target === dlg) dlg.remove();
      if (d === 'ok') {
        try {
          const added = store.import(area.value);
          dlg.remove();
          selected = added[0]?.theme.id ?? selected;
          render();
          const left = added.reduce((n, a) => n + a.problems.length, 0);
          setStatus(`Imported ${added.length} theme${added.length === 1 ? '' : 's'}${left ? ` (${left} word${left === 1 ? '' : 's'} left out)` : ''}.`);
        } catch (err) {
          const st = dlg.querySelector('.wl-status');
          st.textContent = err.message;
          st.classList.add('err');
        }
      }
    });
  }

  root.addEventListener('click', (e) => {
    const item = e.target.closest('.wl-item');
    if (item) return select(item.dataset.id);
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'close') { if (confirmLeave()) onClose?.(); return; }
    if (act === 'new') {
      if (!confirmLeave()) return;
      const name = window.prompt('Name of the new theme (e.g. "Our Mods", "Channel Emotes"):');
      if (!name?.trim()) return;
      selected = store.add(name.trim(), []).theme.id;
      render();
      root.querySelector('[data-act="words"]')?.focus();
    }
    if (act === 'copy') {
      const t = store.get(selected);
      selected = store.add(`${t.theme} (mine)`, t.words).theme.id;
      render();
      setStatus('Copied — edit it as you like.');
    }
    if (act === 'save') save();
    if (act === 'delete') {
      const t = store.get(selected);
      if (!window.confirm(`Delete "${t.theme}" with its ${t.words.length} words?`)) return;
      store.remove(selected);
      selected = null;
      render();
    }
    if (act === 'export') {
      const t = store.get(selected);
      download(`${t.theme.replace(/[^\w-]+/g, '-').toLowerCase()}.words.json`, JSON.stringify(store.export(selected), null, 2));
    }
    if (act === 'export-all') download('my-themes.words.json', JSON.stringify(store.export(), null, 2));
    if (act === 'import') { if (confirmLeave()) importDialog(); }
  });

  root.addEventListener('change', (e) => {
    if (e.target.dataset.act === 'enabled') {
      store.setEnabled(selected, e.target.checked);
      const keepDirty = dirty;
      root.querySelector('.wl-list').innerHTML = listHtml();
      dirty = keepDirty;
    }
  });

  root.addEventListener('input', (e) => {
    const act = e.target.dataset.act;
    if (act === 'filter') {
      filter = e.target.value;
      const pos = e.target.selectionStart;
      root.querySelector('.wl-list').innerHTML = listHtml();
      const box = root.querySelector('[data-act="filter"]');
      box.focus();
      box.setSelectionRange(pos, pos);
      return;
    }
    if (act === 'words' || act === 'name') {
      dirty = true;
      root.querySelector('[data-act="save"]').disabled = false;
      setStatus('');
      if (act === 'words') root.querySelector('.wl-check').innerHTML = checkHtml(splitWords(e.target.value));
    }
  });

  // Ctrl/⌘+S saves.
  const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && dirty) { e.preventDefault(); save(); } };
  window.addEventListener('keydown', onKey);

  render();
  return {
    get dirty() { return dirty; },
    destroy() { window.removeEventListener('keydown', onKey); root.remove(); },
  };
}

// Full-screen editor over the current page (phone app).
export function openWordListsModal(opts = {}) {
  const box = document.createElement('div');
  box.className = 'wl-modal';
  document.body.append(box);
  let ed = null;
  const close = () => { ed?.destroy(); box.remove(); opts.onClose?.(); };
  ed = mountWordLists(box, { ...opts, onClose: close });
  return { close };
}
