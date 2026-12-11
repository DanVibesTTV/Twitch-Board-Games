// The rulebook (games/megacity/rules.js) must keep up with the game: these fail when logic.js or
// the manifest gains a corner, card, council event or mode that the rulebook doesn't cover.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SQUARES, CORNERS, CARDS, COUNCIL, TYPES, DISTRICTS } from '../games/megacity/logic.js';
import { rulebook } from '../games/megacity/rules.js';

const manifest = JSON.parse(readFileSync(new URL('../games/megacity/manifest.json', import.meta.url)));
const books = [['default', rulebook()], ...manifest.modes.map((m) => [m.id, rulebook(m.rules)])];

test('every corner square has rule text', () => {
  for (const [mode, b] of books) {
    for (const c of Object.values(CORNERS)) assert.ok(b.corners[c.id]?.length, `${mode}: no text for corner "${c.id}"`);
  }
});

test('every square, district and type has details', () => {
  for (const [mode, b] of books) {
    for (const q of SQUARES) assert.ok(b.square(q.i)?.title, `${mode}: square ${q.i}`);
    DISTRICTS.forEach((_, d) => assert.ok(b.district(d)?.title, `${mode}: district ${d}`));
    for (const t of TYPES) assert.ok(b.type(t)?.title, `${mode}: type ${t}`);
  }
});

test('every card and council event is listed', () => {
  const b = rulebook({ glitch: true, council: true });
  const listed = new Set(Object.values(b.cards).flat());
  for (const [deck, cards] of Object.entries(CARDS)) {
    for (const [id, text] of Object.entries(cards)) {
      if (deck === 'bm' && id === 'permit') continue; // replaced by the voucher while permits are on
      assert.ok(listed.has(text), `card ${deck}.${id} missing from the rulebook`);
    }
  }
  for (const text of Object.values(COUNCIL)) assert.ok(listed.has(text.replace('{district}', 'a district')), `council event missing: ${text}`);
});

test('chapters have text and point at real squares', () => {
  for (const [mode, b] of books) {
    const ids = new Set();
    for (const c of b.chapters) {
      assert.ok(!ids.has(c.id), `${mode}: duplicate chapter id ${c.id}`);
      ids.add(c.id);
      assert.ok(c.text.length && c.text.every((t) => typeof t === 'string' && t.length), `${mode}: chapter ${c.id} has no text`);
      for (const i of c.focus?.squares ?? []) assert.ok(SQUARES[i], `${mode}: chapter ${c.id} focuses on square ${i}`);
      for (const d of c.focus?.districts ?? []) assert.ok(DISTRICTS[d], `${mode}: chapter ${c.id} focuses on district ${d}`);
      for (const t of c.focus?.types ?? []) assert.ok(TYPES.includes(t), `${mode}: chapter ${c.id} focuses on type ${t}`);
    }
  }
});

test('numbers follow the mode rules', () => {
  const quick = rulebook(manifest.modes.find((m) => m.id === 'quick').rules);
  assert.match(quick.chapters.find((c) => c.id === 'goal').text.join(' '), /8 rounds/);
  const classic = rulebook(manifest.modes.find((m) => m.id === 'classic').rules);
  assert.match(classic.chapters.find((c) => c.id === 'goal').text.join(' '), /Last player standing/);
  assert.match(rulebook({ payday: 250 }).corners.payday[0], /250/);
});

test('showcase games list matches the adapters', async () => {
  const { readdirSync, existsSync } = await import('node:fs');
  const list = JSON.parse(readFileSync(new URL('../showcase/games/index.json', import.meta.url)));
  const files = readdirSync(new URL('../showcase/games/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();
  assert.deepEqual(list.map((g) => g.id).sort(), files, 'showcase/games/index.json and the adapter files differ');
  for (const g of list) {
    assert.ok(g.name, `showcase game ${g.id} has no name`);
    assert.ok(existsSync(new URL(`../games/${g.id}/manifest.json`, import.meta.url)), `showcase game ${g.id} has no games/${g.id}/manifest.json`);
  }
});

test('the Stakes page appears only where stakes are on (Classic), with its numbers', () => {
  const page = (rules) => rulebook(rules).chapters.find((c) => c.id === 'stakes');
  assert.equal(page(manifest.modes.find((m) => m.id === 'quick').rules), undefined);
  const classic = page(manifest.modes.find((m) => m.id === 'classic').rules);
  assert.ok(classic);
  const text = classic.text.join(' ');
  assert.match(text, /600/);
  assert.match(text, /10% of every fee/);
  assert.match(text, /round 10/);
  assert.match(text, /300/);
});
