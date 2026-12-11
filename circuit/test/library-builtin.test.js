import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditor, reduce } from '../lib/editor.js';
import { LIBRARY_KEY, emptyLibrary, loadLibrary, saveLibrary, visibleChips, removeChip, addDefs, chipDefById } from '../lib/library.js';
import { BUILTIN_CHIPS } from '../lib/builtin-chips.js';
import { makeDef, chipsOf } from './chip-helpers.js';

const fake = () => {
  const store = new Map();
  return { store, getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
};
const play = (s, ...actions) => actions.reduce(reduce, s);
const placeToggle = () => reduce(createEditor(), { type: 'placeChip', ref: 'bToggle', x: 42, y: 27 });

test('placing a builtin from an empty library works and does not touch the library', () => {
  let s = createEditor();
  s = reduce(s, { type: 'placeChip', ref: 'bToggle', x: 42, y: 27 });
  const p = s.free.circuit.parts.at(-1);
  assert.equal(p.params.ref, 'bToggle');
  assert.equal(s.free.circuit.chips.bToggle, BUILTIN_CHIPS.bToggle);
  assert.deepEqual(s.library, emptyLibrary());
});

test('collect, rename and delete on a builtin leave library and circuit alone', () => {
  const s = placeToggle();
  const p = s.free.circuit.parts.at(-1);
  const collected = reduce(s, { type: 'collectChip', id: p.id });
  assert.deepEqual(collected.library, s.library);
  assert.equal(reduce(s, { type: 'renameChip', id: 'bToggle', name: '新名字' }), s);
  const deleted = reduce(s, { type: 'deleteLibraryChip', id: 'bToggle' });
  assert.equal(deleted.library, s.library);
  assert.equal(deleted.free.circuit, s.free.circuit);
});

const packedToggle = () => play(placeToggle(),
  { type: 'startBox' }, { type: 'boxDrawn', rect: { x0: 38, y0: 23, x1: 46, y1: 31 } }, { type: 'pack', id: 'kP', icon: 1, color: 2 });

test('packing a region with a builtin stores only the player def', () => {
  const s = packedToggle();
  assert.deepEqual(s.library.chips.map(d => d.id), ['kP']);
  assert.deepEqual(s.library.hidden, []);
  assert.equal(s.library.next, 2);
  assert.ok(s.library.chips[0].circuit.parts.some(q => q.type === 'chip' && q.params.ref === 'bToggle'));
});

test('library save/load drops b defs and keeps a player chip that uses a builtin', () => {
  const lib = packedToggle().library;
  const st = fake();
  // 就算库里混进了自带定义，也不写出去
  assert.ok(saveLibrary(st, { ...lib, chips: [...lib.chips, BUILTIN_CHIPS.bLatch], hidden: [...lib.hidden, 'bLatch'] }));
  const saved = JSON.parse(st.store.get(LIBRARY_KEY));
  assert.ok(saved.chips.every(d => d.id.startsWith('k')));
  assert.ok(saved.hidden.every(id => id.startsWith('k')));
  const back = loadLibrary(st);
  assert.deepEqual(visibleChips(back).map(d => d.id), ['kP']);
  let s = reduce(createEditor(), { type: 'setLibrary', library: back });
  s = reduce(s, { type: 'placeChip', ref: 'kP', x: 42, y: 27 });
  assert.equal(s.free.circuit.parts.at(-1).params.ref, 'kP');
  assert.deepEqual(Object.keys(s.free.circuit.chips).sort(), ['bToggle', 'kP']);
});

test('removing one player chip keeps hidden defs another visible chip reaches through a builtin', () => {
  const kH = makeDef({ id: 'kH', n: 3, pins: [['p1', 'a', 'l'], ['p1', 'b', 'r']], parts: [['p1', 'resistor', 0, 0]] });
  const kA = makeDef({ id: 'kA', n: 1, pins: [['p1', 'a', 'l'], ['p1', 'b', 'r']], parts: [['p1', 'resistor', 0, 0]] });
  const kB = makeDef({
    id: 'kB', n: 2, pins: [['p1', '1', 'l'], ['p2', '1', 'r']],
    parts: [['p1', 'chip', -5, 0, 0, { ref: 'bToggle' }], ['p2', 'chip', 5, 0, 0, { ref: 'kH' }]],
  });
  let lib = addDefs(emptyLibrary(), chipsOf(kA), 'kA');
  lib = addDefs(lib, { ...chipsOf(kB, kH), bToggle: BUILTIN_CHIPS.bToggle }, 'kB');
  assert.deepEqual(lib.chips.map(d => d.id).sort(), ['kA', 'kB', 'kH']);
  const out = removeChip(lib, 'kA');
  assert.deepEqual(out.chips.map(d => d.id).sort(), ['kB', 'kH']);
  assert.deepEqual(out.hidden, ['kH']);
});

test('chipDefById looks in the builtin table first, then the library', () => {
  const lib = packedToggle().library;
  assert.equal(chipDefById(lib, 'bCounter'), BUILTIN_CHIPS.bCounter);
  assert.equal(chipDefById(lib, 'kP').id, 'kP');
  assert.equal(chipDefById(lib, 'kNope'), undefined);
});
