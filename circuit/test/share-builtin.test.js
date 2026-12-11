import test from 'node:test';
import assert from 'node:assert/strict';
import { packCircuit, unpackCircuit, unpackDefs, packDef, encodeCircuit, decodeCircuit } from '../lib/share.js';
import { BUILTIN_CHIPS, builtinDefs } from '../lib/builtin-chips.js';
import { makeDef, makeCircuit } from './chip-helpers.js';
import { benchCircuit, loadBench, tap, lit } from './builtin-helpers.js';

const roundTrip = c => unpackCircuit(JSON.parse(JSON.stringify(packCircuit(c))));
const viaLink = async c => decodeCircuit(await encodeCircuit(c));

// kW：内部只有一个 bToggle 实例，四个引脚依次引出 bToggle 的 + 按 出 −。
const kW = () => makeDef({
  id: 'kW', n: 1,
  pins: [['p1', '1', 'l'], ['p1', '2', 'l'], ['p1', '3', 'r'], ['p1', '4', 'b']],
  parts: [['p1', 'chip', 0, 0, 0, { ref: 'bToggle' }]],
});

test('top level only builtins: no k, reads back the same', () => {
  const c = makeCircuit({ parts: [['p1', 'chip', 42, 27, 0, { ref: 'bToggle' }]], chips: builtinDefs(['bToggle']) });
  const packed = packCircuit(c);
  assert.equal(packed.k, undefined);
  assert.deepEqual(packed.p[0][5], { ref: 'bToggle' });
  const back = roundTrip(c);
  assert.ok(back);
  assert.equal(back.chips.bToggle, BUILTIN_CHIPS.bToggle);
});

test('builtin only inside a player chip: k has only the player def', () => {
  const c = makeCircuit({ parts: [['p1', 'chip', 42, 27, 0, { ref: 'kW' }]], chips: { kW: kW(), ...builtinDefs(['bToggle']) } });
  const packed = packCircuit(c);
  assert.deepEqual(packed.k.map(r => r[0]), ['kW']);
  const back = roundTrip(c);
  assert.ok(back);
  assert.deepEqual(Object.keys(back.chips).sort(), ['bToggle', 'kW']);
  assert.equal(back.chips.bToggle, BUILTIN_CHIPS.bToggle);
});

test('builtin both at top level and inside a player chip', () => {
  const c = makeCircuit({
    parts: [['p1', 'chip', 20, 27, 0, { ref: 'bLatch' }], ['p2', 'chip', 60, 27, 0, { ref: 'kW' }]],
    chips: { kW: kW(), ...builtinDefs(['bToggle', 'bLatch']) },
  });
  const packed = packCircuit(c);
  assert.deepEqual(packed.k.map(r => r[0]), ['kW']);
  const back = roundTrip(c);
  assert.ok(back);
  assert.deepEqual(Object.keys(back.chips).sort(), ['bLatch', 'bToggle', 'kW']);
});

test('top level builtin still toggles after a share link round trip', async () => {
  const back = await viaLink(benchCircuit('bToggle', { buttons: ['按'], lamps: ['出'] }));
  assert.ok(back);
  let s = loadBench(back);
  assert.equal(lit(s, '出'), false);
  s = tap(s, '按');
  assert.equal(lit(s, '出'), true);
  s = tap(s, '按');
  assert.equal(lit(s, '出'), false);
});

test('builtin nested in a player chip still toggles after a share link round trip', async () => {
  const c = benchCircuit('kW', { chips: { kW: kW(), ...builtinDefs(['bToggle']) }, plus: '1', minus: '4', buttons: ['2'], lamps: ['3'] });
  assert.deepEqual(packCircuit(c).k.map(r => r[0]), ['kW']);
  const back = await viaLink(c);
  assert.ok(back);
  let s = loadBench(back);
  assert.equal(lit(s, '3'), false);
  s = tap(s, '2');
  assert.equal(lit(s, '3'), true);
  s = tap(s, '2');
  assert.equal(lit(s, '3'), false);
});

test('unknown b id is rejected', () => {
  const top = packCircuit(makeCircuit({ parts: [['p1', 'chip', 42, 27, 0, { ref: 'bToggle' }]], chips: builtinDefs(['bToggle']) }));
  top.p[0][5] = { ref: 'bNope' };
  assert.equal(unpackCircuit(JSON.parse(JSON.stringify(top))), null);

  const bad = makeDef({ id: 'kX', n: 1, pins: [['p1', '1', 'l']], parts: [['p1', 'chip', 0, 0, 0, { ref: 'bNope' }]] });
  assert.equal(unpackDefs([packDef(bad)]), null);
  const c = { v: 2, n: 2, p: [['p1', 'chip', 42, 27, 0, { ref: 'kX' }]], w: [], k: [packDef(bad)] };
  assert.equal(unpackCircuit(c), null);
});

test('a k row named like a builtin is rejected', () => {
  const fake = { ...BUILTIN_CHIPS.bToggle, n: 1 };
  const c = { v: 2, n: 2, p: [['p1', 'chip', 42, 27, 0, { ref: 'bToggle' }]], w: [], k: [packDef(fake)] };
  assert.equal(unpackCircuit(JSON.parse(JSON.stringify(c))), null);
});
