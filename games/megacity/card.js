// Megacity Tycoon info cards: an HTML card over the middle of the board with a property's (or a
// type's, or a district's) numbers, shown when a player can buy or take over a square, and
// "stamped" (PURCHASED, APARTMENT 2 BUILT, TIER 1 UNLOCKED …) when something happens to it.
// The card fades out a few seconds after a stamp, or when the decision passes without one.

import * as THREE from 'three';
import { SQUARES, DISTRICTS, TYPES, TYPE_NAMES, TIER_NAMES, COM_NAMES, TYPE_SQUARES, DISTRICT_SQUARES, DEFAULT_RULES, CARDS, COUNCIL } from './logic.js';
import { DISTRICT_COLORS, TYPE_COLORS, drawTypeIcon, drawCornerIcon } from './board.js';

const CSS = `
.mc-card { position: fixed; z-index: 6; width: clamp(300px, 21vw, 430px); transform: translate(-50%, -50%) scale(.92); opacity: 0;
  transition: opacity .25s, transform .3s cubic-bezier(.2, 1.3, .4, 1); pointer-events: none; color: #f4f1ea;
  font: 500 clamp(13px, .95vw, 18px)/1.35 "Inter", "Segoe UI", system-ui, sans-serif; }
.mc-card.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.mc-card .box { position: relative; overflow: hidden; border-radius: 18px; background: rgba(15, 12, 26, .97); border: 2px solid var(--d);
  box-shadow: 0 0 46px color-mix(in srgb, var(--d) 45%, transparent), 0 18px 40px rgba(0, 0, 0, .55); }
.mc-card header { display: flex; align-items: center; gap: .7em; padding: .7em .9em; background: linear-gradient(90deg, color-mix(in srgb, var(--d) 70%, #000), color-mix(in srgb, var(--d) 25%, #000)); }
.mc-card header .num { font-size: 2.2em; font-weight: 900; line-height: 1; min-width: 1.4em; text-align: center; }
.mc-card header .name { font-size: 1.25em; font-weight: 900; line-height: 1.1; }
.mc-card header .sub { font-size: .85em; opacity: .85; }
.mc-card header img { width: 2.4em; height: 2.4em; margin-left: auto; }
.mc-card .price { display: flex; justify-content: space-between; align-items: baseline; padding: .6em .95em .2em; font-weight: 800; font-size: 1.15em; }
.mc-card .price small { font-weight: 600; opacity: .7; font-size: .7em; }
.mc-card table { width: 100%; border-collapse: collapse; margin: .2em 0 .3em; font-variant-numeric: tabular-nums; }
.mc-card td { padding: .2em .95em; }
.mc-card td:last-child { text-align: right; font-weight: 800; white-space: nowrap; }
.mc-card tr.hl td { color: var(--p); }
.mc-card .you { margin: .3em .7em .8em; padding: .5em .7em; border-radius: 10px; background: rgba(255, 255, 255, .06); border-left: 3px solid var(--p); font-size: .92em; }
.mc-card .you b { color: var(--p); }
.mc-card .effect { padding: .8em 1em .4em; }
.mc-card .effect .title { font-size: 1.55em; font-weight: 900; line-height: 1.1; color: var(--d); }
.mc-card .effect .what { margin-top: .3em; font-size: 1.08em; }
.mc-card .effect .who { margin: .7em 0 .5em; font-size: .88em; opacity: .85; }
.mc-card .effect .who b { color: var(--p); }
.mc-card .stamp { position: absolute; left: 50%; top: 52%; padding: .15em .5em; border: .18em solid var(--s); border-radius: .25em; color: var(--s);
  font-size: 2.1em; font-weight: 900; letter-spacing: .04em; white-space: nowrap; text-transform: uppercase; background: rgba(15, 12, 26, .55);
  text-shadow: 0 0 .4em color-mix(in srgb, var(--s) 60%, transparent); box-shadow: 0 0 .6em color-mix(in srgb, var(--s) 45%, transparent);
  transform: translate(-50%, -50%) rotate(-13deg); animation: mc-stamp .38s cubic-bezier(.3, 1.6, .5, 1) both; }
@keyframes mc-stamp { from { opacity: 0; transform: translate(-50%, -50%) rotate(-13deg) scale(2.4); } to { opacity: .95; transform: translate(-50%, -50%) rotate(-13deg) scale(1); } }
`;

const SPECIAL = {
  food: 'Supply Monopoly: rivals pay you 10 per Food property when they pass Payday Uplink.',
  cyber: 'Enhancement Standard: once per round, reroll your dice before moving.',
  data: 'Finance Optimization: Payday Uplink pays you double, Gold rush included.',
  transit: 'Transit Grid: landing on your Transit square, jump to another one you own.',
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US');

const iconCache = new Map();
function typeIcon(type) {
  if (!iconCache.has(type)) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    drawTypeIcon(cv.getContext('2d'), type, 48, 48, 70);
    iconCache.set(type, cv.toDataURL());
  }
  return iconCache.get(type);
}

// Corner icons (Black Market, Corp Directive, Glitch) and a ballot for the City Council.
function cornerIcon(id, color) {
  const key = `${id}:${color}`;
  if (!iconCache.has(key)) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    const g = cv.getContext('2d');
    if (id === 'council') {
      g.strokeStyle = g.fillStyle = color;
      g.lineWidth = 7;
      g.lineJoin = 'round';
      g.strokeRect(18, 44, 60, 38);
      g.fillRect(36, 40, 24, 6);
      g.strokeRect(34, 12, 28, 30);
      g.beginPath(); g.moveTo(40, 26); g.lineTo(46, 33); g.lineTo(57, 19); g.stroke();
    } else {
      g.textAlign = 'center'; // the board's icon text expects centred text
      g.textBaseline = 'middle';
      drawCornerIcon(g, id, 48, 48, 72, color);
    }
    iconCache.set(key, cv.toDataURL());
  }
  return iconCache.get(key);
}

const DECKS = {
  bm: { name: 'Black Market', icon: 'blackmarket', color: '#f59e0b' },
  corp: { name: 'Corp Directive', icon: 'directive', color: '#60a5fa' },
  glitch: { name: 'Glitch', icon: 'glitch', color: '#e879f9' },
  council: { name: 'City Council', icon: 'council', color: '#22d3ee' },
};

// closable (Megacity Tycoon Standalone's mobile version): the card gets an ✕ that closes it.
export function createCards(stage, { colors, names, closable = false }) {
  if (!document.getElementById('mc-card-css')) {
    const st = document.createElement('style');
    st.id = 'mc-card-css';
    st.textContent = CSS;
    document.head.append(st);
  }
  const el = document.createElement('div');
  el.className = 'mc-card';
  document.body.append(el);
  let hideTimer = null;
  let settle = null; // resolves the promise of the card that is fading out (or was replaced)
  let open = null; // { kind: 'decision', sq } while a buy/takeover decision shows it

  // Centre the card over the middle of the board, wherever the camera puts it.
  function place() {
    const p = new THREE.Vector3(0, 0.4, 0.6).project(stage.camera);
    const r = stage.renderer.domElement.getBoundingClientRect();
    el.style.left = `${r.left + ((p.x + 1) / 2) * r.width}px`;
    el.style.top = `${r.top + ((1 - p.y) / 2) * r.height}px`;
  }

  function finish() { const s = settle; settle = null; s?.(); }

  function show(html, { accent, player, decision = null }) {
    clearTimeout(hideTimer);
    finish();
    el.innerHTML = `<div class="box">${closable ? '<button class="x" aria-label="Close">✕</button>' : ''}${html}</div>`;
    if (closable) el.querySelector('.x').onclick = () => hide();
    el.style.setProperty('--d', accent);
    el.style.setProperty('--p', player ?? '#ffd36b');
    place();
    el.classList.add('show');
    open = decision;
  }

  // Resolves once the card has faded out, so the renderer can hold the game until then.
  function hide(after = 0) {
    clearTimeout(hideTimer);
    finish();
    return new Promise((resolve) => {
      settle = resolve;
      hideTimer = setTimeout(() => {
        el.classList.remove('show');
        open = null;
        hideTimer = setTimeout(finish, 280); // the fade-out transition
      }, after);
    });
  }

  function stamp(text, color, after = 2600) {
    const box = el.querySelector('.box');
    if (!box) return Promise.resolve();
    box.querySelector('.stamp')?.remove();
    const s = document.createElement('div');
    s.className = 'stamp';
    s.textContent = text;
    s.style.setProperty('--s', color);
    box.append(s);
    open = null;
    return hide(after);
  }

  // ── card contents ──

  const R = (rules) => ({ ...DEFAULT_RULES, ...rules });
  const baseFee = (rules, i) => Math.round(SQUARES[i].price * R(rules).baseFee);
  const owns = (state, g, i) => state.owner[i] === g;

  function tierFor(state, rules, g, t, extra = 0) {
    const r = R(rules);
    const c = TYPE_SQUARES[t].filter((i) => owns(state, g, i)).length + extra;
    let k = state.bought?.[g]?.[TYPES.indexOf(t)] ?? 0;
    while (k > 0 && c < r.tierCounts[k - 1]) k--;
    return { k, count: c };
  }

  // A property: who can do what with it, and what it charges at every level.
  function property({ sq, g, state, rules, mode, price }) {
    const r = R(rules);
    const q = SQUARES[sq];
    const d = DISTRICTS[q.district];
    const b = baseFee(rules, sq);
    const owner = state.owner[sq];
    const lines = [];
    if (mode === 'buy') lines.push(`<div class="price"><span>Price ${fmt(price ?? q.price)}</span><small>base fee ${b}</small></div>`);
    else if (mode === 'takeover') lines.push(`<div class="price"><span>Takeover ${fmt(price)}</span><small>owned by ${esc(names[owner])}</small></div>`);
    else lines.push(`<div class="price"><span>${owner >= 0 ? `Owner: ${esc(names[owner])}` : 'Unowned'}</span><small>price ${fmt(q.price)}</small></div>`);
    const apts = state.apts[sq];
    const rows = [
      ['Fee', b, owner >= 0 && apts === 0],
      ['District + permit', b * r.fullDistrictMult, false],
      ['Apartments 1–4', r.aptMult.map((m, n) => (apts === n + 1 ? `<u>${b * m}</u>` : b * m)).join(' / '), apts > 0],
      [`Tier 1–3 bonus`, r.tierBonus.map((x) => `+${b * x}`).join(' / '), false],
    ];
    const com = r.commercial ? state.com?.[sq] ?? 0 : 0;
    if (com) rows.push([`${COM_NAMES[q.type][com - 1]}`, `tier bonus ×${r.comMult[com - 1]}`, owner >= 0 && comWorks(state, rules, owner, sq) > 0]);
    lines.push(`<table>${rows.map(([k, v, hl]) => `<tr class="${hl ? 'hl' : ''}"><td>${k}</td><td>${v}</td></tr>`).join('')}</table>`);
    // What it means for the player deciding (or the new owner).
    if (g != null && g >= 0) {
      const gets = mode === 'buy' || mode === 'takeover';
      const inD = DISTRICT_SQUARES[q.district].filter((i) => owns(state, g, i) || (gets && i === sq)).length;
      const permit = !r.permits || state.permits?.[g]?.[q.district];
      const { k, count } = tierFor(state, rules, g, q.type, gets && !owns(state, g, sq) ? 1 : 0);
      const next = k < 3 ? r.tierCounts[k] : null;
      const full = inD === 4 && permit;
      const mult = full ? (apts ? r.aptMult[apts - 1] : r.fullDistrictMult) : 1;
      const cl = com && state.comPermits?.[g]?.[TYPES.indexOf(q.type)] ? (k >= 3 ? com : k === 2 ? 1 : 0) : 0;
      const fee = b * mult + b * (k ? r.tierBonus[k - 1] : 0) * (cl ? r.comMult[cl - 1] : 1);
      const who = gets ? `${esc(names[g])} would own` : `${esc(names[g])} owns`;
      lines.push(`<div class="you">${who} <b>${inD}/4</b> of ${esc(d.name)}${permit ? ' · permit ✓' : ' · no permit'}<br>
        ${esc(TYPE_NAMES[q.type])}: <b>${count}</b>${k ? ` · tier ${k}` : ''}${next ? ` · tier ${k + 1} at ${next}` : ''}<br>
        ${com ? `${esc(COM_NAMES[q.type][com - 1])}: <b>${cl ? 'working' : 'idle'}</b>${cl ? '' : state.comPermits?.[g]?.[TYPES.indexOf(q.type)] ? ` (needs tier ${com >= 2 && k === 2 ? 3 : 2})` : ' (needs the commercial permit)'}<br>` : ''}
        Fee here ${gets ? 'after buying' : 'now'}: <b>${fee}</b></div>`);
    }
    return `<header><div class="num">${sq}</div><div><div class="name">${esc(q.name)}</div><div class="sub">${esc(d.name)} · ${esc(TYPE_NAMES[q.type])}</div></div><img src="${typeIcon(q.type)}" alt=""></header>${lines.join('')}`;
  }

  // Level of the commercial building on sq that works for owner g (0 = idle).
  function comWorks(state, rules, g, sq) {
    const com = state.com?.[sq] ?? 0;
    const t = SQUARES[sq].type;
    if (!com || !state.comPermits?.[g]?.[TYPES.indexOf(t)]) return 0;
    const { k } = tierFor(state, rules, g, t);
    return k >= 3 ? com : k === 2 ? 1 : 0;
  }

  function tierCard({ g, type, tier, state, rules }) {
    const r = R(rules);
    const mine = TYPE_SQUARES[type].filter((i) => owns(state, g, i));
    const rows = mine.map((i) => `<tr><td>${i} · ${esc(SQUARES[i].name)}</td><td>+${baseFee(rules, i) * r.tierBonus[tier - 1]}</td></tr>`).join('');
    return `<header><div class="num">T${tier}</div><div><div class="name">${esc(TIER_NAMES[type][tier - 1])}</div><div class="sub">${esc(TYPE_NAMES[type])} · ${esc(names[g])}</div></div><img src="${typeIcon(type)}" alt=""></header>
      <div class="price"><span>+${r.tierBonus[tier - 1]}× base fee</span><small>on every ${esc(TYPE_NAMES[type])} property</small></div>
      <table>${rows}</table>${tier === 3 ? `<div class="you">${esc(SPECIAL[type])}</div>` : ''}`;
  }

  function permitCard({ g, district, state, cost }) {
    const sq = DISTRICT_SQUARES[district];
    const n = sq.filter((i) => owns(state, g, i)).length;
    return `<header><div class="num">P</div><div><div class="name">${esc(DISTRICTS[district].name)} permit</div><div class="sub">District permit · ${esc(names[g])}</div></div></header>
      <div class="price"><span>Paid ${fmt(cost)}</span><small>${n}/4 owned</small></div>
      <div class="you">With all 4 properties of ${esc(DISTRICTS[district].name)}: <b>fees ×2</b> and <b>apartments</b> can be built.</div>`;
  }

  function stakeCard({ g, target, cost, switched, rules }) {
    const share = Math.round((rules.stakeShare ?? 0.1) * 100);
    return `<header><div class="num">%</div><div><div class="name">Stake in ${esc(names[target])}</div><div class="sub">${switched ? 'Switched' : 'Bought'} by ${esc(names[g])}</div></div></header>
      <div class="price"><span>Paid ${fmt(cost)}</span><small>${share}% of fees</small></div>
      <div class="you">Every fee <b>${esc(names[target])}</b> collects, <b>${esc(names[g])}</b> takes ${share}% of it.</div>`;
  }

  // A card or vote result: "Smuggled crate: collect 100" → title + what it does.
  function effectCard(deck, text, who) {
    const d = DECKS[deck];
    const [title, ...rest] = String(text).split(':');
    return `<header><div><div class="name">${esc(d.name)}</div><div class="sub">${deck === 'glitch' ? 'chat picked' : deck === 'council' ? 'chat voted' : 'card drawn'}</div></div><img src="${cornerIcon(d.icon, d.color)}" alt=""></header>
      <div class="effect"><div class="title">${esc(title.trim())}</div>${rest.length ? `<div class="what">${esc(rest.join(':').trim())}</div>` : ''}<div class="who">${who}</div></div>`;
  }
  const EVERYONE = new Set(['stimulus', 'audit', 'zoning', 'merger', 'boom']);

  return {
    // The card of property sq as it is now (Megacity Tycoon Standalone's square card).
    html: (sq, game) => property({ sq, g: game.state.owner[sq], state: game.state, rules: game.rules, mode: 'info' }),
    // A buy or takeover decision opens the card for that square.
    decision(d, game) {
      const state = game.state;
      if ((d?.kind === 'buy' || d?.kind === 'takeover') && state.pending?.sq != null) {
        const sq = state.pending.sq;
        const price = d.kind === 'buy' ? state.pending.price : Number(String(d.options[0]?.label ?? '').replace(/\D/g, '')) || SQUARES[sq].price * 2;
        if (open?.sq === sq && open.kind === d.kind) return;
        show(property({ sq, g: state.current, state, rules: game.rules, mode: d.kind, price }), { accent: DISTRICT_COLORS[SQUARES[sq].district], player: colors[state.current], decision: { kind: d.kind, sq } });
      } else if (open) hide(); // the decision moved on without a purchase: fade, don't wait
    },
    // Events of a move: stamps for what happened. Returns a promise that resolves when the
    // stamped card has faded out (immediately for other events).
    event(e, game) {
      const state = game.state;
      const rules = game.rules;
      switch (e.type) {
        case 'buy':
          if (open?.sq !== e.sq) show(property({ sq: e.sq, g: e.seat, state, rules, mode: 'info' }), { accent: DISTRICT_COLORS[SQUARES[e.sq].district], player: colors[e.seat] });
          return stamp('Purchased', colors[e.seat]);
        case 'takeover':
          if (open?.sq !== e.sq) show(property({ sq: e.sq, g: e.seat, state, rules, mode: 'info' }), { accent: DISTRICT_COLORS[SQUARES[e.sq].district], player: colors[e.seat] });
          return stamp('Taken over', '#ff2d55');
        case 'build':
          show(property({ sq: e.sq, g: e.seat, state, rules, mode: 'info' }), { accent: DISTRICT_COLORS[SQUARES[e.sq].district], player: colors[e.seat] });
          return stamp(e.apts === 4 ? 'Tower complete' : `Apartment ${e.apts} built`, colors[e.seat], 1800);
        case 'tier':
          show(tierCard({ g: e.seat, type: e.typeId, tier: e.tier, state, rules }), { accent: TYPE_COLORS[e.typeId], player: colors[e.seat] });
          return stamp(`Tier ${e.tier} unlocked`, colors[e.seat]);
        case 'commercial':
          show(property({ sq: e.sq, g: e.seat, state, rules, mode: 'info' }), { accent: TYPE_COLORS[e.typeId], player: colors[e.seat] });
          return stamp(COM_NAMES[e.typeId][e.level - 1], colors[e.seat], 1800);
        case 'comPermit':
          return stamp(`${TYPE_NAMES[e.typeId]} permit`, colors[e.seat], 1400);
        case 'permit':
          show(permitCard({ g: e.seat, district: e.district, state, cost: e.cost }), { accent: DISTRICT_COLORS[e.district], player: colors[e.seat] });
          return stamp('Permit granted', colors[e.seat]);
        case 'stake':
          show(stakeCard({ g: e.seat, target: e.target, cost: e.cost, switched: e.switched, rules }), { accent: colors[e.target], player: colors[e.seat] });
          return stamp(e.switched ? 'Stake switched' : 'Stake acquired', colors[e.seat]);
        case 'card': {
          const deck = DECKS[e.deck] ? e.deck : 'bm';
          const who = e.deck === 'corp' && EVERYONE.has(e.card) ? `Drawn by <b>${esc(names[e.seat])}</b> · affects everyone` : `For <b>${esc(names[e.seat])}</b>`;
          show(effectCard(deck, CARDS[e.deck]?.[e.card] ?? e.card, who), { accent: DECKS[deck].color, player: colors[e.seat] });
          return hide(2400);
        }
        case 'glitch':
          show(effectCard('glitch', CARDS.glitch[e.card] ?? e.card, `For <b>${esc(names[e.seat])}</b>`), { accent: DECKS.glitch.color, player: colors[e.seat] });
          return hide(2400);
        case 'council': {
          const text = (COUNCIL[e.event?.kind] ?? '').replace('{district}', DISTRICTS[e.event?.district]?.name ?? '');
          show(effectCard('council', text, `For all of Megacity · round ${game.state.round}`), { accent: DECKS.council.color, player: DECKS.council.color });
          return hide(2400);
        }
        default: return Promise.resolve();
      }
    },
    hide,
    dispose() { clearTimeout(hideTimer); finish(); el.remove(); },
  };
}
