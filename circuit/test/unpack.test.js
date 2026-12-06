import test from 'node:test';
import assert from 'node:assert/strict';
import { packChip, unpackChip, connectionEdges, packMessage } from '../lib/pack.js';
import { rotatePoint } from '../lib/geometry.js';
import { cloneCircuit } from '../lib/circuit.js';
import { makeDef, makeCircuit, chipsOf, assertSameSolve, byMap } from './chip-helpers.js';

const series = () => makeCircuit({
  parts: [['p1', 'battery', 10, 20], ['p2', 'resistor', 20, 10], ['p3', 'resistor', 30, 10, 0, { ohms: 470 }]],
  wires: [['p1.p', 'p2.a', [[18, 20]]], ['p2.b', 'p3.a'], ['p3.b', 'p1.n', [[32, 12], [34, 12], [34, 24], [12, 24]]]],
});

// 内部两个电阻，端点不落在引脚位置上。
const resDef = () => makeDef({
  id: 'kR',
  pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
  parts: [['p2', 'resistor', -3, 0], ['p3', 'resistor', 3, 0, 0, { ohms: 470 }]],
  wires: [['p2.b', 'p3.a']],
});

// 内部只有一个居中电阻：端点 [-2,0]/[2,0] 和引脚 1/2 重合。
const centered = () => makeDef({
  id: 'kS', pins: [['p2', 'a', 'l'], ['p2', 'b', 'r']], parts: [['p2', 'resistor', 0, 0]],
});

const sortEdges = es => es.map(e => `${e.ends.join('|')}|${e.r}`).sort();
const mappedEdges = (c, idMap) => {
  const m = byMap(idMap);
  return sortEdges(connectionEdges(c).map(e => ({
    ends: e.ends.map(k => { const d = k.lastIndexOf('.'); return m(k.slice(0, d)) + k.slice(d); }).sort(), r: e.r,
  })));
};
const sameEdges = (before, after, idMap) => assert.deepEqual(sortEdges(connectionEdges(after)), mappedEdges(before, idMap));

test('unpack restores the flat circuit', async () => {
  const c = series();
  const k = packChip(c, { x0: 17, y0: 7, x1: 33, y1: 13 }, { id: 'kN', n: 1, icon: 0, color: 0 });
  const u = unpackChip(k.circuit, k.inst);
  assert.ok(!u.error, JSON.stringify(u.error));
  assert.deepEqual(u.idMap, [[`${k.inst}/p2`, 'p2'], [`${k.inst}/p3`, 'p3']]);
  await assertSameSolve(c, u.circuit);
  const w4 = u.circuit.wires.find(w => w.id === 'w4');
  assert.deepEqual(w4.b, { part: 'p2', term: 'a' });
  const w6 = u.circuit.wires.find(w => w.id === 'w6');
  assert.deepEqual(w6.a, { part: 'p3', term: 'b' });
  assert.deepEqual(u.circuit.parts.map(p => p.id).sort(), ['p1', 'p2', 'p3']);
  assert.equal(u.circuit.rev, k.circuit.rev + 1);
  assert.equal(u.circuit.topoRev, k.circuit.topoRev + 1);
  assert.ok(u.circuit.chips.kN, 'chips table kept');
});

test('unpack follows rotation', async () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 30], ['p9', 'chip', 23, 10, 1, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
    chips: chipsOf(resDef()),
  });
  const u = unpackChip(c, 'p9');
  assert.ok(!u.error, JSON.stringify(u.error));
  const p2 = u.circuit.parts.find(p => p.id === 'p2');
  const [dx, dy] = rotatePoint([-3, 0], 1);
  assert.deepEqual([p2.x, p2.y, p2.rot], [23 + dx, 10 + dy, 1]);
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
});

test('unpack reassigns clashing ids and bumps nextId', async () => {
  const def = makeDef({
    id: 'kR', pins: [['p4', 'a', 'l'], ['p30', 'b', 'r']],
    parts: [['p4', 'resistor', -3, 0], ['p30', 'resistor', 3, 0]], wires: [['p4.b', 'p30.a']],
  });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 30], ['p4', 'resistor', 40, 30], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p4.a'], ['p4.b', 'p1.p']],
    chips: chipsOf(def),
  });
  const old = c.nextId;
  const u = unpackChip(c, 'p9');
  assert.ok(!u.error, JSON.stringify(u.error));
  assert.deepEqual(u.idMap, [['p9/p4', `p${old}`], ['p9/p30', 'p30']]);
  const nums = [...u.circuit.parts, ...u.circuit.wires].map(x => Number(x.id.slice(1)));
  assert.ok(u.circuit.nextId > Math.max(...nums));
  assert.equal(new Set(u.circuit.wires.map(w => w.id)).size, u.circuit.wires.length);
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
});

test('unpack refuses off-board and clashes', () => {
  const off = makeCircuit({
    parts: [['p1', 'battery', 10, 30], ['p9', 'chip', 1, 1, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
    chips: chipsOf(resDef()),
  });
  const snap = cloneCircuit(off);
  assert.equal(unpackChip(off, 'p9').error.reason, 'offBoard');
  assert.deepEqual(off, snap);
  assert.equal(packMessage(off, { reason: 'offBoard' }), '拆开后会超出画布，先把模块往中间挪');
  // 内部 p2 拆开后 a 端在 (18,10)；外部 p5.b 正好在那里，拆开前不连通。
  const clash = makeCircuit({
    parts: [['p1', 'battery', 10, 30], ['p5', 'resistor', 16, 10, 0], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p'], ['p5.a', 'p1.p', [[14, 20]]]],
    chips: chipsOf(resDef()),
  });
  const snap2 = cloneCircuit(clash);
  assert.equal(unpackChip(clash, 'p9').error.reason, 'clash');
  assert.deepEqual(clash, snap2);
  assert.equal(packMessage(clash, { reason: 'clash' }), '拆开的零件会碰到别的接线点，先挪开一点');
  assert.equal(unpackChip(clash, 'p1').error.reason, 'missing');
  assert.equal(unpackChip(clash, 'nope').error.reason, 'missing');
});

test('unpack keeps pin junctions as wires', async () => {
  // 电池 n 端在 (21,10) = 引脚 1，没有导线。
  const c = makeCircuit({
    parts: [['p1', 'battery', 19, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p9.2', 'p1.p', [[25, 14], [17, 14]]]],
    chips: chipsOf(resDef()),
  });
  const u = unpackChip(c, 'p9');
  assert.ok(!u.error, JSON.stringify(u.error));
  const added = u.circuit.wires.filter(w => [w.a, w.b].some(e => e.part === 'p1' && e.term === 'n'));
  assert.equal(added.length, 1);
  const [w] = added;
  assert.deepEqual([w.a, w.b].map(e => `${e.part}.${e.term}`).sort(), ['p1.n', 'p2.a']);
  assert.equal(w.r, undefined);
  assert.equal(w.via, undefined);
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
  sameEdges(c, u.circuit, u.idMap);
  // 两个引脚各靠重合连一个外部零件：补两根。
  const c2 = makeCircuit({
    parts: [['p1', 'battery', 19, 10], ['p5', 'resistor', 27, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }]],
    wires: [['p5.b', 'p1.p', [[29, 14], [17, 14]]]],
    chips: chipsOf(resDef()),
  });
  const u2 = unpackChip(c2, 'p9');
  assert.ok(!u2.error, JSON.stringify(u2.error));
  assert.equal(u2.circuit.wires.length, c2.wires.length + 1 + 2);
  await assertSameSolve(c2, u2.circuit, byMap(u2.idMap));
});

test('unpack does not double a junction when the inner terminal returns to the pin', async () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 19, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kS' }]],
    wires: [['p9.2', 'p1.p', [[25, 14], [17, 14]]]],
    chips: chipsOf(centered()),
  });
  const u = unpackChip(c, 'p9');
  assert.ok(!u.error, JSON.stringify(u.error));
  const link = u.circuit.wires.filter(w => {
    const ends = [w.a, w.b].map(e => `${e.part}.${e.term}`).sort().join();
    return ends === 'p1.n,p2.a';
  });
  assert.equal(link.length, 0);
  sameEdges(c, u.circuit, u.idMap);
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
  // 引脚是星形中心：芯片在前，电池 n 和外部电阻 p5.a 都叠在引脚 1 上。
  const star = makeCircuit({
    parts: [['p9', 'chip', 23, 10, 0, { ref: 'kS' }], ['p1', 'battery', 19, 10], ['p5', 'resistor', 21, 12, 1]],
    wires: [['p9.2', 'p1.p', [[25, 16], [17, 16]]], ['p5.b', 'p1.p', [[17, 14]]]],
    chips: chipsOf(centered()),
  });
  const us = unpackChip(star, 'p9');
  assert.ok(!us.error, JSON.stringify(us.error));
  sameEdges(star, us.circuit, us.idMap);
  await assertSameSolve(star, us.circuit, byMap(us.idMap));
});

test('unpack refuses a pin with two stacked terminals', () => {
  // 芯片在前，B（p5）、C（p6）各一端叠在引脚 1 (21,10) 上；内部电阻不居中。
  const c = makeCircuit({
    parts: [['p9', 'chip', 23, 10, 0, { ref: 'kR' }], ['p5', 'resistor', 21, 12, 1], ['p6', 'resistor', 21, 8, 3], ['p1', 'battery', 40, 30]],
    wires: [['p9.2', 'p1.p'], ['p5.b', 'p1.n'], ['p6.b', 'p1.n']],
    chips: chipsOf(resDef()),
  });
  const snap = cloneCircuit(c);
  const u = unpackChip(c, 'p9');
  assert.equal(u.error?.reason, 'pinStack');
  assert.deepEqual(c, snap);
  assert.equal(packMessage(c, u.error), '模块引脚上叠着别的接线点，拆开后连法会变，先拉开再用导线连');
});

test('unpack keeps a star when the pin is not the center', async () => {
  const c = makeCircuit({
    parts: [['p5', 'resistor', 21, 12, 1], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }], ['p6', 'resistor', 21, 8, 3], ['p1', 'battery', 40, 30]],
    wires: [['p9.2', 'p1.p'], ['p5.b', 'p1.n'], ['p6.b', 'p1.n']],
    chips: chipsOf(resDef()),
  });
  const u = unpackChip(c, 'p9');
  assert.ok(!u.error, JSON.stringify(u.error));
  sameEdges(c, u.circuit, u.idMap);
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
  // 只有 B 一个外部接线点、引脚是中心。
  const one = makeCircuit({
    parts: [['p9', 'chip', 23, 10, 0, { ref: 'kR' }], ['p5', 'resistor', 21, 12, 1], ['p1', 'battery', 40, 30]],
    wires: [['p9.2', 'p1.p'], ['p5.b', 'p1.n']],
    chips: chipsOf(resDef()),
  });
  const u1 = unpackChip(one, 'p9');
  assert.ok(!u1.error, JSON.stringify(u1.error));
  sameEdges(one, u1.circuit, u1.idMap);
  await assertSameSolve(one, u1.circuit, byMap(u1.idMap));
});

test('unpack one level of a nested chip', async () => {
  const outer = makeDef({
    id: 'kO', pins: [['p1', '1', 'l'], ['p1', '2', 'r']], parts: [['p1', 'chip', 0, 0, 0, { ref: 'kR' }]],
  });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 30], ['p9', 'chip', 23, 10, 0, { ref: 'kO' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p']],
    chips: chipsOf(resDef(), outer),
  });
  const u = unpackChip(c, 'p9');
  assert.ok(!u.error, JSON.stringify(u.error));
  const inner = u.circuit.parts.find(p => p.type === 'chip');
  assert.equal(inner.params.ref, 'kR');
  assert.ok(u.circuit.chips.kR);
  assert.deepEqual(u.idMap, [['p9/p1', inner.id]]);
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
});

test('unpack junction wire skips an inner wire id kept as-is', async () => {
  const { packCircuit, unpackCircuit } = await import('../lib/share.js');
  // 从库拖出的芯片：内部导线 w7 没被外层占用会原样保留；外层 nextId 正好是 7。
  const def = makeDef({
    id: 'kR',
    pins: [['p5', 'a', 'l'], ['p6', 'b', 'r']],
    parts: [['p5', 'resistor', -3, 0], ['p6', 'resistor', 3, 0, 0, { ohms: 470 }]],
    wires: [['p5.b', 'p6.a']],
  });
  assert.equal(def.circuit.wires[0].id, 'w7');
  const c = {
    rev: 1, topoRev: 1, nextId: 7,
    parts: [
      { id: 'p1', type: 'battery', x: 19, y: 10, rot: 0, params: makeCircuit({ parts: [['p1', 'battery', 0, 0]] }).parts[0].params },
      { id: 'p2', type: 'chip', x: 23, y: 10, rot: 0, params: { ref: 'kR' } },
    ],
    wires: [{ id: 'w3', a: { part: 'p2', term: '2' }, b: { part: 'p1', term: 'p' }, via: [[25, 14], [17, 14]] }],
    chips: chipsOf(def),
  };
  assert.ok(unpackCircuit(packCircuit(c)), 'input shares');
  const u = unpackChip(c, 'p2');
  assert.ok(!u.error, JSON.stringify(u.error));
  const ids = u.circuit.wires.map(w => w.id);
  assert.equal(new Set(ids).size, ids.length, `wire ids ${ids}`);
  assert.ok(unpackCircuit(packCircuit(u.circuit)), 'result shares');
  await assertSameSolve(c, u.circuit, byMap(u.idMap));
});
