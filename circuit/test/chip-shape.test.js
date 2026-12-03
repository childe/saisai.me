import test from 'node:test';
import assert from 'node:assert/strict';
import { chipShape, partInfo, CHIP_ICONS, CHIP_COLORS } from '../lib/chip-shape.js';
import { terminalPoint, hitTest } from '../lib/geometry.js';
import { addWire } from '../lib/circuit.js';
import { makeDef, chipPart, makeCircuit, chipsOf } from './chip-helpers.js';

const twoPin = () => makeDef({
  id: 'kA',
  pins: [['p1', 'a', 'l'], ['p1', 'b', 'r']],
  parts: [['p1', 'resistor', 0, 0]],
});

test('icon and color tables', () => {
  assert.equal(CHIP_ICONS.length, 12);
  assert.equal(CHIP_COLORS.length, 8);
});

test('shape of a 2-pin chip is at least 3x3', () => {
  const s = chipShape(twoPin());
  assert.deepEqual(s.terms, ['1', '2']);
  assert.deepEqual(s.termPos['1'], [-2, 0]);
  assert.deepEqual(s.termPos['2'], [2, 0]);
  assert.ok(s.body.x1 - s.body.x0 >= 3);
  assert.ok(s.body.y1 - s.body.y0 >= 3);
});

test('pins spread one grid apart on the busiest side', () => {
  const def = makeDef({
    id: 'kB',
    pins: [['p1', 'a', 'l'], ['p2', 'a', 'l'], ['p3', 'a', 'l'], ['p4', 'a', 'l'], ['p1', 'b', 't']],
    parts: [['p1', 'resistor', 0, -1], ['p2', 'resistor', 0, 0], ['p3', 'resistor', 0, 1], ['p4', 'resistor', 0, 2]],
  });
  const s = chipShape(def);
  assert.equal(s.half, 3);
  assert.deepEqual(['1', '2', '3', '4'].map(t => s.termPos[t]), [[-3, -1], [-3, 0], [-3, 1], [-3, 2]]);
  assert.deepEqual(s.termPos['5'], [0, -3]);
  for (const t of s.terms) for (const v of s.termPos[t]) assert.ok(Number.isInteger(v));
  assert.equal(chipShape(def), s, 'memoized by def');
});

test('terminalPoint rotates chip pins', () => {
  const def = twoPin();
  const p = chipPart('p9', 'kA', 10, 10, 1);
  assert.deepEqual(terminalPoint(p, '1', chipsOf(def)), [10, 8]);
});

test('hitTest finds chip terminals and body', () => {
  const c = makeCircuit({ parts: [], chips: chipsOf(twoPin()) });
  c.parts.push(chipPart('p9', 'kA', 10, 10));
  c.nextId = 10;
  assert.deepEqual(hitTest(c, [8, 10]), { kind: 'terminal', part: 'p9', term: '1' });
  assert.deepEqual(hitTest(c, [10, 10]), { kind: 'part', id: 'p9' });
});

test('addWire accepts chip pins and rejects unknown pins', () => {
  const c = makeCircuit({ parts: [['p1', 'battery', 3, 10]], chips: chipsOf(twoPin()) });
  c.parts.push(chipPart('p9', 'kA', 10, 10));
  c.nextId = 10;
  assert.ok(addWire(c, { part: 'p9', term: '1' }, { part: 'p1', term: 'p' }));
  assert.equal(addWire(c, { part: 'p9', term: '9' }, { part: 'p1', term: 'p' }), null);
});

test('chip with missing def has no terminals', () => {
  const p = chipPart('p9', 'kZ', 10, 10);
  const info = partInfo(p, {});
  assert.deepEqual(info.terms, []);
  assert.equal(partInfo(p, undefined).terms.length, 0);
  const c = { rev: 0, topoRev: 0, nextId: 10, parts: [p], wires: [] };
  assert.doesNotThrow(() => hitTest(c, [10, 10]));
});
