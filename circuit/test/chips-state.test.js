import test from 'node:test';
import assert from 'node:assert/strict';
import { remapState, settleCircuit, tickCircuit } from '../lib/chips.js';
import { createDamage } from '../lib/damage.js';
import { createRelays } from '../lib/relay.js';
import { createCaps } from '../lib/caps.js';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

const resDef = () => makeDef({
  id: 'kR',
  pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
  parts: [['p2', 'resistor', -3, 0], ['p3', 'resistor', 3, 0]],
  wires: [['p2.b', 'p3.a']],
});

test('remapState renames by prefix', () => {
  const st = {
    damage: { broken: { p4: true }, hold: {}, alarm: {} },
    relays: { on: { 'p2/x': true }, hold: {}, flips: 3 },
    caps: { v: { p4: 1.2, p7: 0.3 } },
  };
  const out = remapState(st, [['p4', 'p9/p4'], ['p2', 'p9/p2']]);
  assert.deepEqual(out.caps.v, { 'p9/p4': 1.2, p7: 0.3 });
  assert.deepEqual(out.relays.on, { 'p9/p2/x': true });
  assert.equal(out.relays.flips, 3);
  assert.deepEqual(out.damage.broken, { 'p9/p4': true });
  assert.equal(remapState(st, []), st);
  assert.equal(remapState(st, null), st);
  assert.equal(remapState(st), st);
  // p40 不是 p4 的前缀匹配
  assert.deepEqual(remapState({ ...st, caps: { v: { p40: 1 } } }, [['p4', 'x']]).caps.v, { p40: 1 });
});

test('settleCircuit keeps the editor circuit', () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
    chips: chipsOf(resDef()),
  });
  const ws = settleCircuit(c, createDamage());
  assert.equal(ws.circuit, c);
  assert.ok(ws.result.parts['p9/p2']);
  assert.ok(Math.abs(ws.result.parts['p9/p2'].i) > 1e-3);
});

test('tickCircuit charges a capacitor inside a chip', () => {
  const def = makeDef({
    id: 'kC',
    pins: [['p2', 'a', 'l']],
    parts: [['p1', 'battery', -6, 0], ['p2', 'resistor', 0, -3, 0, { ohms: 10 }], ['p3', 'capacitor', 0, 3]],
    wires: [['p1.p', 'p2.a'], ['p2.b', 'p3.a'], ['p3.b', 'p1.n']],
  });
  const c = makeCircuit({ parts: [['p9', 'chip', 20, 20, 0, { ref: 'kC' }]], chips: chipsOf(def) });
  let ws = settleCircuit(c, createDamage(), createRelays(), createCaps());
  for (let i = 0; i < 50; i++) ws = tickCircuit(ws, 0.05);
  assert.ok(ws.caps.v['p9/p3'] > 0);
  assert.equal(ws.circuit, c);
});

const withChip = () => makeCircuit({
  parts: [
    ['p1', 'battery', 10, 10], ['p5', 'switch', 10, 20], ['p6', 'resistor', 10, 30],
    ['p9', 'chip', 30, 10, 0, { ref: 'kR' }],
  ],
  wires: [['p1.n', 'p5.a'], ['p5.b', 'p6.a'], ['p6.b', 'p9.1'], ['p9.2', 'p1.p']],
  chips: chipsOf(resDef()),
});

test('toggling an outer switch re-solves a chip circuit', () => {
  let s = reduce(createEditor(), { type: 'loadShared', circuit: withChip() });
  assert.ok(Math.abs(activeSpace(s).result.parts['p9/p2'].i) < 1e-6);
  s = reduce(s, { type: 'toggle', id: 'p5' });
  const i1 = Math.abs(activeSpace(s).result.parts['p9/p2'].i);
  assert.ok(i1 > 1e-3);
  s = reduce(s, { type: 'setParam', id: 'p6', key: 'ohms', value: 1000 });
  const i2 = Math.abs(activeSpace(s).result.parts['p9/p2'].i);
  assert.ok(i2 > 1e-4 && i2 < i1);
  assert.ok(activeSpace(s).circuit.chips.kR);
});

test('undo entries carry idMap', () => {
  let s = reduce(createEditor(), { type: 'loadShared', circuit: withChip() });
  const before = activeSpace(s).circuit;
  s = reduce(s, { type: 'move', id: 'p6', x: 12, y: 30 });
  assert.deepEqual(activeSpace(s).history.at(-1), { circuit: before, idMap: null });
});
