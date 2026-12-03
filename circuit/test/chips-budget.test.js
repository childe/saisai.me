import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIP_LIMITS, hasCycle, chipBudget, collectDefs, usedDefs } from '../lib/chips.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

const leaf = id => makeDef({ id, pins: [['p1', 'a', 'l']], parts: [['p1', 'resistor', 0, 0]] });
const holder = (id, ref, count = 1) => makeDef({
  id, pins: [],
  parts: Array.from({ length: count }, (_, i) => [`p${i + 1}`, 'chip', 0, 0, 0, { ref }]),
});
const top = (ref, chips, count = 1) => makeCircuit({
  parts: Array.from({ length: count }, (_, i) => [`p${i + 1}`, 'chip', 10, 10, 0, { ref }]),
  chips,
});

// n 层链式嵌套：k1 是叶子，kj 里放一个 k(j-1)。
const chain = n => {
  const defs = [leaf('k1')];
  for (let j = 2; j <= n; j++) defs.push(holder(`k${j}`, `k${j - 1}`));
  return chipsOf(...defs);
};

test('limits are constants', () => {
  assert.deepEqual({ ...CHIP_LIMITS }, { depth: 8, parts: 2000, wires: 4000 });
  assert.ok(Object.isFrozen(CHIP_LIMITS));
});

test('budget accepts a small nested chip', () => {
  assert.deepEqual(chipBudget(top('k2', chain(2))), { ok: true });
  assert.deepEqual(chipBudget(makeCircuit({ parts: [['p1', 'battery', 5, 5]] })), { ok: true });
});

test('budget rejects depth over 8', () => {
  assert.deepEqual(chipBudget(top('k9', chain(9))), { ok: false, reason: 'depth' });
  assert.deepEqual(chipBudget(top('k8', chain(8))), { ok: true });
});

test('budget rejects huge fan-out before expanding', () => {
  const t0 = Date.now();
  const defs = [leaf('k1')];
  for (let j = 2; j <= 7; j++) defs.push(holder(`k${j}`, `k${j - 1}`, 10));
  assert.deepEqual(chipBudget(top('k7', chipsOf(...defs), 10)), { ok: false, reason: 'parts' });
  assert.ok(Date.now() - t0 < 1000);
});

test('budget rejects too many wires', () => {
  const d = makeDef({
    id: 'kW', pins: [['p1', 'a', 'l']], parts: [['p1', 'resistor', 0, 0]],
    wires: Array.from({ length: 50 }, () => ['p1.a', 'p1.b']),
  });
  const c = top('kW', chipsOf(d), 100);
  assert.deepEqual(chipBudget(c), { ok: false, reason: 'wires' });
  assert.deepEqual(chipBudget(top('kW', chipsOf(d), 70)), { ok: true });
});

test('budget rejects cycles and missing refs', () => {
  const a = holder('kA', 'kB'), b = holder('kB', 'kA');
  assert.equal(hasCycle(chipsOf(a, b)), true);
  assert.equal(hasCycle(chain(3)), false);
  assert.deepEqual(chipBudget(top('kA', chipsOf(a, b))), { ok: false, reason: 'cycle' });
  assert.deepEqual(chipBudget(top('kZ', chain(2))), { ok: false, reason: 'missing' });
  assert.deepEqual(chipBudget(top('kX', chipsOf(holder('kX', 'kNope')))), { ok: false, reason: 'missing' });
});

test('collectDefs returns the closure', () => {
  const chips = { ...chipsOf(holder('kA', 'kB'), holder('kB', 'kC'), leaf('kC')), kD: leaf('kD') };
  assert.deepEqual(Object.keys(collectDefs(chips, 'kA')).sort(), ['kA', 'kB', 'kC']);
  assert.equal(collectDefs(chips, 'kQ'), null);
  assert.equal(collectDefs({ kA: holder('kA', 'kB') }, 'kA'), null);
  const used = usedDefs(top('kB', chips));
  assert.deepEqual(Object.keys(used).sort(), ['kB', 'kC']);
  assert.deepEqual(usedDefs(makeCircuit({ parts: [['p1', 'battery', 5, 5]] })), {});
});
