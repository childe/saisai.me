import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_CHIPS, builtinDefs, isBuiltinId } from '../lib/builtin-chips.js';
import { unpackChip } from '../lib/pack.js';
import { createEditor, reduce } from '../lib/editor.js';
import { bench, tap, press, release, ticks, lit, structureChecks } from './builtin-helpers.js';

test('latch & toggle: structure, budget, layout', () => {
  for (const id of ['bLatch', 'bToggle']) structureChecks(BUILTIN_CHIPS[id]);
  assert.deepEqual(BUILTIN_CHIPS.bLatch.labels, ['+', '设', '复', '出', '−']);
  assert.deepEqual(BUILTIN_CHIPS.bToggle.labels, ['+', '按', '出', '−']);
  assert.equal(BUILTIN_CHIPS.bLatch.name, '锁存器');
  assert.equal(BUILTIN_CHIPS.bToggle.note, '接 2 节电池');
  assert.ok(Object.isFrozen(BUILTIN_CHIPS.bToggle.circuit.parts[0]));
});

test('builtinDefs resolves known ids and rejects unknown', () => {
  assert.deepEqual(Object.keys(builtinDefs(['bToggle'])), ['bToggle']);
  assert.equal(builtinDefs(['bNope']), null);
  assert.equal(isBuiltinId('bToggle'), true);
  assert.equal(isBuiltinId('k3'), false);
});

test('latch: 设 sets, 出 stays on, 复 clears', () => {
  let s = bench('bLatch', { buttons: ['设', '复'], lamps: ['出'] });
  assert.equal(lit(s, '出'), false);
  s = tap(s, '设');
  assert.equal(lit(s, '出'), true);
  s = ticks(s, 20);
  assert.equal(lit(s, '出'), true);
  s = tap(s, '复');
  assert.equal(lit(s, '出'), false);
  s = tap(s, '设');
  assert.equal(lit(s, '出'), true);
});

test('toggle: each tap flips 出, holding flips once', () => {
  let s = bench('bToggle', { buttons: ['按'], lamps: ['出'] });
  const got = [];
  for (let i = 0; i < 4; i++) { s = tap(s, '按'); got.push(lit(s, '出')); }
  assert.deepEqual(got, [true, false, true, false]);
  s = ticks(press(s, '按'), 40);
  assert.equal(lit(s, '出'), true);
  s = ticks(release(s, '按'), 10);
  assert.equal(lit(s, '出'), true);
});

test('a builtin at the board edge refuses to unpack without throwing', () => {
  const ref = 'bToggle';
  const chips = builtinDefs([ref]);
  const c = { rev: 1, topoRev: 1, nextId: 2, parts: [{ id: 'p1', type: 'chip', x: 5, y: 5, rot: 0, params: { ref } }], wires: [], chips };
  assert.equal(unpackChip(c, 'p1').error?.reason, 'offBoard');
  const s = reduce(createEditor(), { type: 'loadShared', circuit: c });
  const t = reduce(s, { type: 'unpack', id: 'p1' });
  assert.equal(t.free.circuit, s.free.circuit);
  assert.ok(t.notice?.text);
});
