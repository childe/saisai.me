import test from 'node:test';
import assert from 'node:assert/strict';
import { expand, junctionPairs } from '../lib/chips.js';
import { solve } from '../lib/solve.js';
import { rotatePoint } from '../lib/geometry.js';
import { setParam } from '../lib/circuit.js';
import { makeDef, makeCircuit, chipsOf, assertSameSolve } from './chip-helpers.js';

// 电池 + 两个电阻串联（平铺）。
const flat = () => makeCircuit({
  parts: [['p1', 'battery', 10, 10], ['p2', 'resistor', 20, 10], ['p3', 'resistor', 30, 10, 0, { ohms: 470 }]],
  wires: [['p1.n', 'p2.a'], ['p2.b', 'p3.a'], ['p3.b', 'p1.p']],
});

const resDef = (id = 'kR') => makeDef({
  id,
  pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
  parts: [['p2', 'resistor', -3, 0], ['p3', 'resistor', 3, 0, 0, { ohms: 470 }]],
  wires: [['p2.b', 'p3.a']],
});

const chipped = (rot = 0) => makeCircuit({
  parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 23, 10, rot, { ref: 'kR' }]],
  wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
  chips: chipsOf(resDef()),
});

const inChip = pre => id => (id === 'p1' ? id : `${pre}${id}`);

test('expand leaves chip-free circuits untouched', () => {
  const c = flat();
  assert.equal(expand(c), c);
});

test('resistor chip solves like the flat circuit', async () => {
  const c = chipped();
  const e = expand(c);
  assert.equal(e.junctionsExplicit, true);
  assert.equal(e.chips, undefined);
  assert.ok(e.parts.some(p => p.id === 'p9/p2'));
  await assertSameSolve(flat(), c, inChip('p9/'));
  const r = solve(e);
  assert.ok(Math.abs(r.parts['p9/p2'].i) > 1e-3);
});

test('rotated chip solves the same at 90/180/270', async () => {
  for (const rot of [1, 2, 3]) {
    const c = chipped(rot);
    await assertSameSolve(chipped(0), c);
    const e = expand(c);
    const q = e.parts.find(p => p.id === 'p9/p2');
    const [dx, dy] = rotatePoint([-3, 0], rot);
    assert.deepEqual([q.x, q.y, q.rot], [23 + dx, 10 + dy, rot]);
  }
});

test('two-level nesting resolves pins through both levels', async () => {
  const outer = makeDef({
    id: 'kO',
    pins: [['p1', '1', 'l'], ['p1', '2', 'r']],
    parts: [['p1', 'chip', 0, 0, 0, { ref: 'kR' }]],
  });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kO' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
    chips: chipsOf(resDef(), outer),
  });
  const e = expand(c);
  const w = e.wires.find(x => x.id === 'w10');
  assert.deepEqual(w.b, { part: 'p9/p1/p2', term: 'a' });
  await assertSameSolve(flat(), c, inChip('p9/p1/'));
});

test('inner coincident terminals stay connected', async () => {
  const def = makeDef({
    id: 'kR',
    pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
    parts: [['p2', 'resistor', -2, 0], ['p3', 'resistor', 2, 0, 0, { ohms: 470 }]],
  });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
    chips: chipsOf(def),
  });
  await assertSameSolve(flat(), c, inChip('p9/'));
});

test('chip pin touching an outer terminal stays connected', async () => {
  // 电池 n 端在 (21,10)，正好是芯片引脚 1。
  const c = makeCircuit({
    parts: [['p1', 'battery', 19, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p9.2', 'p1.p']],
    chips: chipsOf(resDef()),
  });
  assert.deepEqual(junctionPairs(c), [{ a: { part: 'p1', term: 'n' }, b: { part: 'p9', term: '1' } }]);
  const r = solve(expand(c));
  assert.ok(Math.abs(r.parts['p9/p2'].i) > 1e-3);
  await assertSameSolve(flat(), c, inChip('p9/'));
});

test('inner parts never junction with outer parts', () => {
  // p5.b 在 (18,10)，恰好是展开后 p9/p2.a 的位置；二者之间没有导线。
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p5', 'resistor', 16, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p'], ['p5.a', 'p1.p']],
    chips: chipsOf(resDef()),
  });
  const e = expand(c);
  const q = e.parts.find(p => p.id === 'p9/p2');
  assert.deepEqual([q.x - 2, q.y], [18, 10]);
  const r = solve(e);
  assert.ok(Math.abs(r.parts.p5.i) < 1e-6);
  assert.ok(Math.abs(r.parts['p9/p2'].i) > 1e-3);
});

test('expand is cached by circuit identity', () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p5', 'resistor', 16, 20], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p5.a'], ['p5.b', 'p1.p']],
    chips: chipsOf(resDef()),
  });
  assert.equal(expand(c), expand(c));
  const i0 = solve(expand(c)).parts['p9/p2'].i;
  const c2 = setParam(c, 'p5', 'ohms', 1000);
  assert.notEqual(expand(c2), expand(c));
  assert.equal(expand(c2).parts.find(p => p.id === 'p5').params.ohms, 1000);
  const i1 = solve(expand(c2)).parts['p9/p2'].i;
  assert.ok(Math.abs(i1) < Math.abs(i0));
});
