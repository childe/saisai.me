import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { BUILTIN_CHIPS, BUILTIN_ORDER, builtinDefs, isBuiltinId } from '../lib/builtin-chips.js';
import { lampLit } from '../lib/task-kit.js';
import { brokenSet } from '../lib/damage.js';
import { makeCircuit } from './chip-helpers.js';
import { unpackChip } from '../lib/pack.js';
import { createEditor, reduce } from '../lib/editor.js';
import { bench, tap, press, release, toggle, ticks, lit, shown, structureChecks, wireTapIssues } from './builtin-helpers.js';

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

test('count3 & counter: structure, budget, layout', () => {
  for (const id of ['bCount3', 'bCounter']) structureChecks(BUILTIN_CHIPS[id]);
  assert.deepEqual(BUILTIN_CHIPS.bCount3.labels, ['+', '按', '出1', '出2', '出3', '−']);
  assert.deepEqual(BUILTIN_CHIPS.bCounter.labels, ['+', '按', '1', '2', '4', '8', '−']);
  assert.equal(BUILTIN_CHIPS.bCounter.note, '接 4 节电池。别和灯共用电池，灯会烧');
  assert.equal(BUILTIN_CHIPS.bCounter.circuit.parts.filter(p => p.type === 'relay').length, 29);
  // 「现 / 下 / 按」三组 tag 都在
  for (const t of ['现1', '现2', '现4', '现8', '下1', '下2', '下4', '下8', '按']) {
    assert.ok(BUILTIN_CHIPS.bCounter.circuit.parts.some(p => p.tag === t), t);
  }
});

const outs3 = s => ['出1', '出2', '出3'].map(l => lit(s, l));

test('count3: starts on 出1, each tap moves on and wraps, exactly one lit', () => {
  let s = bench('bCount3', { buttons: ['按'], lamps: ['出1', '出2', '出3'] });
  assert.deepEqual(outs3(s), [true, false, false]);
  const got = [];
  for (let i = 0; i < 6; i++) { s = tap(s, '按'); got.push(outs3(s)); }
  assert.deepEqual(got, [
    [false, true, false], [false, false, true], [true, false, false],
    [false, true, false], [false, false, true], [true, false, false],
  ]);
});

test('count3: holding moves only one step', () => {
  let s = bench('bCount3', { buttons: ['按'], lamps: ['出1', '出2', '出3'] });
  s = ticks(press(s, '按'), 40);
  s = ticks(release(s, '按'), 10);
  assert.deepEqual(outs3(s), [false, true, false]);
});

test('counter: 10 taps read 1..9 then 0 on 4 cells', () => {
  let s = bench('bCounter', { cells: 4, buttons: ['按'], display: true });
  assert.equal(shown(s), 0);
  const got = [];
  for (let i = 0; i < 10; i++) { s = tap(s, '按'); got.push(shown(s)); }
  assert.deepEqual(got, [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
});

test('counter: holding adds only 1', () => {
  let s = bench('bCounter', { cells: 4, buttons: ['按'], display: true });
  s = ticks(press(s, '按'), 40);
  assert.equal(shown(s), 1);
  s = ticks(release(s, '按'), 10);
  assert.equal(shown(s), 1);
});

test('flasher & delay: structure, budget, layout; table complete', () => {
  for (const id of ['bFlasher', 'bDelay']) structureChecks(BUILTIN_CHIPS[id]);
  assert.deepEqual(BUILTIN_ORDER, ['bLatch', 'bToggle', 'bCount3', 'bCounter', 'bFlasher', 'bDelay']);
  assert.deepEqual(Object.keys(BUILTIN_CHIPS).sort(), [...BUILTIN_ORDER].sort());
  assert.deepEqual(BUILTIN_CHIPS.bFlasher.labels, ['+', '出', '−']);
  assert.deepEqual(BUILTIN_CHIPS.bDelay.labels, ['+', '入', '出', '−']);
});

test('flasher: 出 flips on its own at least 4 times in 30 s', () => {
  let s = bench('bFlasher', { lamps: ['出'] });
  let flips = 0, prev = lit(s, '出');
  for (let k = 0; k < 600; k++) {          // 30 s，dt 0.05
    s = ticks(s, 1);
    const now = lit(s, '出');
    if (now !== prev) flips++;
    prev = now;
  }
  assert.ok(flips >= 4, `flips ${flips}`);
});

test('delay: 出 follows 入, stays on > 1 s after 入 opens, off within 15 s', () => {
  let s = bench('bDelay', { switches: ['入'], lamps: ['出'] });
  assert.equal(lit(s, '出'), false);
  s = ticks(toggle(s, '入'), 40);           // 合上，充 2 s
  assert.equal(lit(s, '出'), true);
  s = ticks(toggle(s, '入'), 20);           // 断开后 1 s
  assert.equal(lit(s, '出'), true);
  s = ticks(s, 280);                        // 再 14 s
  assert.equal(lit(s, '出'), false);
});

test('two builtins share one battery', () => {
  // 一节 2 节电池同时接 bLatch（p2）和 bToggle（p3）。按钮：p4 设、p5 复（锁存器），p6 按（翻转开关）；灯：p7 锁存器出，p8 翻转开关出。
  const c = makeCircuit({
    parts: [
      ['p1', 'battery', 20, 50, 0, { cells: 2 }],
      ['p2', 'chip', 28, 27, 0, { ref: 'bLatch' }],
      ['p3', 'chip', 56, 27, 0, { ref: 'bToggle' }],
      ['p4', 'button', 8, 10], ['p5', 'button', 8, 16], ['p6', 'button', 8, 22],
      ['p7', 'lamp', 76, 10], ['p8', 'lamp', 76, 20],
    ],
    wires: [
      ['p1.p', 'p2.1'], ['p1.n', 'p2.5'], ['p1.p', 'p3.1'], ['p1.n', 'p3.4'],
      ['p4.a', 'p1.p'], ['p4.b', 'p2.2'], ['p5.a', 'p1.p'], ['p5.b', 'p2.3'], ['p6.a', 'p1.p'], ['p6.b', 'p3.2'],
      ['p7.a', 'p2.4'], ['p7.b', 'p1.n'], ['p8.a', 'p3.3'], ['p8.b', 'p1.n'],
    ],
    chips: builtinDefs(['bLatch', 'bToggle']),
  });
  let s = ticks(reduce(createEditor(), { type: 'loadShared', circuit: c }), 10);
  const hit = (st, id) => ticks(reduce(ticks(reduce(st, { type: 'press', id }), 20), { type: 'release', id }), 20);
  const on = (st, id) => lampLit(st.free.result, brokenSet(st.free.damage), id);
  const both = st => [on(st, 'p7'), on(st, 'p8')];
  assert.deepEqual(both(s), [false, false]);
  s = hit(s, 'p6');
  assert.deepEqual(both(s), [false, true]);
  s = hit(s, 'p4');
  assert.deepEqual(both(s), [true, true]);
  s = hit(s, 'p6');
  assert.deepEqual(both(s), [true, false]);
  s = hit(s, 'p5');
  assert.deepEqual(both(s), [false, false]);
  s = hit(s, 'p6');
  assert.deepEqual(both(s), [false, true]);
  s = hit(s, 'p4');
  assert.deepEqual(both(s), [true, true]);
});

test('unpacked builtins: every inner wire can be tapped on its own, different nets never share a stretch', () => {
  // 空白画布中心放一块，四个方向各拆一次。
  for (const ref of BUILTIN_ORDER) for (let rot = 0; rot < 4; rot++) {
    const c = { rev: 1, topoRev: 1, nextId: 2, parts: [{ id: 'p1', type: 'chip', x: 42, y: 27, rot, params: { ref } }], wires: [], chips: builtinDefs([ref]) };
    const r = unpackChip(c, 'p1');
    assert.ok(!r.error, `${ref} rot ${rot}`);
    assert.deepEqual(wireTapIssues(r.circuit), { untappable: [], overlaps: [] }, `${ref} rot ${rot}`);
  }
});

// 自带电路上线后不改。改电路就换新编号（例如 bToggle2），旧编号连同这里的指纹一起保留。
const FINGERPRINTS = {
  bLatch: '0f883268a8f01683262cccf318d8de1e668bf13cbb0bf6f33ceaabd4a7bfa3ff',
  bToggle: '5fe47781e5c769127e02d22ad2c139646ab2762e3192839c0fce2702919a91cf',
  bCount3: 'ff6be8ee3d4ef04c66391d672b5ea6b814a824b8488e1733928b8d61cbbf909d',
  bCounter: 'bfc0061019c669dd5bc9025d1f4e25c60347f7b11b5fdce1a0fbb56bd7045642',
  bFlasher: 'e515a09fdd83d1eb46eaf2bdc67855d82a55fea13c5853ef4ac672759a217549',
  bDelay: '0fab5c28d6c8fbd7b8c7a46545d398c15591b3e76baad8c282d4510732bceed8',
};
const fp = d => createHash('sha256').update(JSON.stringify({ pins: d.pins, circuit: d.circuit })).digest('hex');

test('builtin circuits never change under the same id', () => {
  // 以冻结的指纹表为准逐个检查：零件栏以后去掉旧编号也照样查，旧链接靠它们读回。
  const changed = [];
  for (const [id, want] of Object.entries(FINGERPRINTS)) {
    assert.ok(Object.hasOwn(BUILTIN_CHIPS, id), `${id} 不能从自带表删掉：旧链接还在用`);
    if (fp(BUILTIN_CHIPS[id]) !== want) changed.push(id);
  }
  assert.deepEqual(changed, [], '这些自带电路变了：请换新编号，旧编号保留');
});

test('every builtin has a frozen fingerprint', () => {
  for (const id of Object.keys(BUILTIN_CHIPS)) assert.ok(Object.hasOwn(FINGERPRINTS, id), `${id} 缺指纹`);
});
