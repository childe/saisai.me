import test from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY_KEY, loadLibrary, saveLibrary, emptyLibrary, addDefs } from '../lib/library.js';
import { makeDef, chipsOf } from './chip-helpers.js';

const fake = (value, { throwGet = false, throwSet = false } = {}) => {
  const store = new Map(value === undefined ? [] : [[LIBRARY_KEY, value]]);
  return {
    store,
    getItem(k) { if (throwGet) throw new Error('denied'); return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { if (throwSet) throw new Error('quota'); store.set(k, String(v)); },
  };
};

const sampleLib = () => {
  const inner = makeDef({ id: 'kR', n: 1, pins: [['p2', 'a', 'l'], ['p2', 'b', 'r']], parts: [['p2', 'resistor', 0, 0]] });
  const outer = makeDef({
    id: 'kO', n: 2, icon: 4, color: 5, pins: [['p1', '1', 'l'], ['p1', '2', 'r']],
    parts: [['p1', 'chip', 0, 0, 0, { ref: 'kR' }]],
  });
  return addDefs(emptyLibrary(), chipsOf(inner, outer), 'kO');
};

test('library key', () => {
  assert.equal(LIBRARY_KEY, 'circuit.chips.v1');
});

test('load returns empty on missing, broken or throwing storage', () => {
  for (const s of [fake(undefined), fake('{'), fake('{"next":"x"}'), fake('[]'), fake('null'), fake('x', { throwGet: true }), null, undefined]) {
    assert.deepEqual(loadLibrary(s), emptyLibrary());
  }
});

test('load rejects a library containing a bad def', () => {
  const lib = sampleLib();
  lib.chips[0].circuit.parts.push({ id: 'p3', type: 'lamp', x: 0, y: 2, rot: 0, params: {} });
  assert.deepEqual(loadLibrary(fake(JSON.stringify(lib))), emptyLibrary());
});

test('save then load round trips', () => {
  const s = fake(undefined);
  const lib = sampleLib();
  assert.equal(saveLibrary(s, lib), true);
  assert.deepEqual(loadLibrary(s), lib);
  // hidden 里不存在的 id 丢掉
  s.store.set(LIBRARY_KEY, JSON.stringify({ ...lib, hidden: [...lib.hidden, 'kGone'] }));
  assert.deepEqual(loadLibrary(s), lib);
});

test('save swallows quota errors', () => {
  assert.equal(saveLibrary(fake(undefined, { throwSet: true }), sampleLib()), false);
  assert.equal(saveLibrary(null, sampleLib()), false);
});
