import test from 'node:test';
import assert from 'node:assert/strict';
import { normRect, partsInRect, findPins, checkPack, packChip, packMessage, defaultPins } from '../lib/pack.js';
import { expand, settleCircuit, tickCircuit } from '../lib/chips.js';
import { addWire, setParam, cloneCircuit } from '../lib/circuit.js';
import { createDamage } from '../lib/damage.js';
import { createRelays } from '../lib/relay.js';
import { createCaps } from '../lib/caps.js';
import { togglePreset } from '../lib/tasks/toggle-preset.js';
import { makeDef, makeCircuit, chipsOf, assertSameSolve, byMap } from './chip-helpers.js';

const META = { id: 'kN', n: 1, icon: 0, color: 0 };
const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const pinsOf = (c, rect) => findPins(c, partsInRect(c, rect), rect).map(p => ({ part: p.part, term: p.term, side: p.side }));

// 电池 + 两个电阻串联；两个电阻在框 [17,7]–[33,13] 里。
const series = () => makeCircuit({
  parts: [['p1', 'battery', 10, 20], ['p2', 'resistor', 20, 10], ['p3', 'resistor', 30, 10, 0, { ohms: 470 }]],
  wires: [['p1.p', 'p2.a', [[18, 20]]], ['p2.b', 'p3.a'], ['p3.b', 'p1.n', [[32, 12], [34, 12], [34, 24], [12, 24]]]],
});

test('pins: several wires on one terminal make one pin', () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 20], ['p2', 'resistor', 20, 10], ['p3', 'resistor', 30, 10], ['p4', 'resistor', 20, 30]],
    wires: [['p1.p', 'p2.a', [[18, 20]]], ['p4.a', 'p2.a', [[18, 30]]], ['p2.b', 'p3.a'], ['p3.b', 'p1.n', [[34, 10], [34, 24], [12, 24]]]],
  });
  const pins = pinsOf(c, box(17, 7, 33, 13));
  assert.equal(pins.length, 2);
  assert.deepEqual(pins.map(p => `${p.part}.${p.term}`).sort(), ['p2.a', 'p3.b']);
});

const sides = () => makeCircuit({
  parts: [
    ['p2', 'resistor', 20, 8], ['p3', 'resistor', 20, 12],
    ['p5', 'battery', 8, 10], ['p6', 'resistor', 22, 2],
  ],
  wires: [
    ['p2.b', 'p6.a', [[22, 4]]],
    ['p2.a', 'p5.p', [[12, 8]]],
    ['p3.a', 'p5.n', [[14, 12], [14, 10]]],
  ],
});

test('pins: side and order are deterministic', () => {
  const c = sides();
  const rect = box(16, 6, 28, 16);
  const want = [
    { part: 'p2', term: 'a', side: 'l' }, { part: 'p3', term: 'a', side: 'l' }, { part: 'p2', term: 'b', side: 't' },
  ];
  assert.deepEqual(pinsOf(c, rect), want);
  const shuffled = { ...c, wires: [c.wires[2], c.wires[0], c.wires[1]] };
  assert.deepEqual(pinsOf(shuffled, rect), want);
  const at = findPins(c, partsInRect(c, rect), rect).map(p => p.at);
  assert.deepEqual(at, [[16, 8], [16, 12], [22, 6]]);
});

test('pins: route leaving twice uses the first exit', () => {
  const c = makeCircuit({
    parts: [['p2', 'resistor', 20, 10], ['p7', 'resistor', 22, 0]],
    wires: [['p2.b', 'p7.a', [[26, 10], [26, 8], [20, 8], [20, 2]]]],
  });
  assert.deepEqual(pinsOf(c, box(16, 6, 24, 14)), [{ part: 'p2', term: 'b', side: 'r' }]);
});

test('pins: corner exit prefers left', () => {
  const c = makeCircuit({
    parts: [['p2', 'resistor', 18, 6], ['p7', 'resistor', 4, 6]],
    wires: [['p2.a', 'p7.b', [[10, 6]]]],
  });
  const rect = box(16, 6, 24, 14);
  const [pin] = findPins(c, partsInRect(c, rect), rect);
  assert.deepEqual(pin.at, [16, 6]);
  assert.equal(pin.side, 'l');
});

test('pins: equal coordinates sort by part id then term', () => {
  const c = makeCircuit({
    parts: [['p2', 'resistor', 20, 10], ['p3', 'resistor', 20, 13], ['p7', 'battery', 6, 10]],
    wires: [['p3.a', 'p7.n', [[18, 10]]], ['p2.a', 'p7.p']],
  });
  // 两根都在 (16, 10) 从左边出框。
  const rect = box(16, 6, 24, 16);
  const pins = findPins(c, partsInRect(c, rect), rect);
  assert.deepEqual(pins.map(p => [p.part, p.side, ...p.at]), [['p2', 'l', 16, 10], ['p3', 'l', 16, 10]]);
});

const narrow = (rot, wireA, wireB) => makeCircuit({
  parts: [['p2', 'resistor', 10, 10, rot], ['p1', 'battery', ...(rot ? [10, 20, 1] : [20, 10, 0])]],
  wires: [wireB, wireA],
});

test('pins: terminal outside a narrow box still gets a side', async () => {
  const rect = box(9, 9, 11, 11);
  // rot 0：b 端 (12,10) 向右连电池，整条导线在框外。
  const c0 = narrow(0, ['p2.a', 'p1.n', [[8, 14], [22, 14]]], ['p2.b', 'p1.p']);
  const pins0 = findPins(c0, partsInRect(c0, rect), rect);
  const b0 = pins0.find(p => p.term === 'b');
  assert.equal(b0.side, 'r');
  assert.deepEqual(b0.at, [11, 10]);
  const k0 = packChip(c0, rect, META);
  assert.ok(!k0.error, JSON.stringify(k0.error));
  await assertSameSolve(c0, k0.circuit, byMap(k0.idMap));
  // rot 1：b 端 (10,12) 向下连。
  const c1 = narrow(1, ['p2.a', 'p1.n', [[14, 8], [14, 22]]], ['p2.b', 'p1.p']);
  const b1 = findPins(c1, partsInRect(c1, rect), rect).find(p => p.term === 'b');
  assert.equal(b1.side, 'b');
  assert.deepEqual(b1.at, [10, 11]);
  const k1 = packChip(c1, rect, META);
  assert.ok(!k1.error, JSON.stringify(k1.error));
  await assertSameSolve(c1, k1.circuit, byMap(k1.idMap));
  // 框里是芯片实例，引脚在框外。
  const inner = makeDef({
    id: 'kR', pins: [['p2', 'a', 'l'], ['p2', 'b', 'r']], parts: [['p2', 'resistor', 0, 0]],
  });
  const c2 = makeCircuit({
    parts: [['p4', 'chip', 10, 10, 0, { ref: 'kR' }], ['p1', 'battery', 20, 10]],
    wires: [['p4.2', 'p1.p'], ['p4.1', 'p1.n', [[8, 14], [22, 14]]]],
    chips: chipsOf(inner),
  });
  const pins2 = findPins(c2, partsInRect(c2, rect), rect);
  assert.deepEqual(pins2.map(p => [p.term, p.side]), [['1', 'l'], ['2', 'r']]);
  const k2 = packChip(c2, rect, META);
  assert.ok(!k2.error, JSON.stringify(k2.error));
  await assertSameSolve(c2, k2.circuit, byMap(k2.idMap));
});

test('pins: multiple wires on one terminal use the earliest wire', () => {
  const c = makeCircuit({
    parts: [['p2', 'resistor', 20, 10], ['p7', 'resistor', 30, 10], ['p8', 'resistor', 10, 12]],
    wires: [['p2.b', 'p7.a'], ['p2.b', 'p8.b', [[22, 12]]]],
  });
  assert.deepEqual(pinsOf(c, box(16, 6, 24, 14)), [{ part: 'p2', term: 'b', side: 'r' }]);
});

test('pack rejects empty, forbidden and pinless boxes', () => {
  const c = series();
  assert.equal(checkPack(c, box(60, 40, 70, 50)).reason, 'empty');
  const sw = makeCircuit({
    parts: [['p1', 'battery', 10, 20], ['p2', 'resistor', 20, 10], ['p3', 'switch', 30, 10]],
    wires: [['p1.p', 'p2.a', [[18, 20]]], ['p2.b', 'p3.a'], ['p3.b', 'p1.n', [[34, 10], [34, 24], [12, 24]]]],
  });
  const f = checkPack(sw, box(17, 7, 33, 13));
  assert.equal(f.reason, 'forbidden');
  assert.equal(packMessage(sw, f), '把开关移到框外');
  const alone = makeCircuit({ parts: [['p1', 'resistor', 20, 10]] });
  assert.equal(checkPack(alone, box(17, 7, 23, 13)).reason, 'noPins');
  assert.equal(packMessage(alone, { reason: 'noPins' }), '模块还没有引脚：用导线连到框外，或者点框里的接线点');
  assert.equal(packMessage(alone, { reason: 'empty' }), '框里没有零件');
  assert.ok(packChip(alone, box(17, 7, 23, 13), META).error);
});

test('pack rejects terminals touching across the box', () => {
  // p1.n 与 p2.a 都在 (18,10)，没有导线。
  const c = makeCircuit({
    parts: [['p1', 'battery', 16, 10], ['p2', 'resistor', 20, 10]],
    wires: [['p2.b', 'p1.p', [[22, 14], [14, 14]]]],
  });
  const f = checkPack(c, box(19, 9, 21, 11));
  assert.equal(f.reason, 'junction');
  assert.equal(packMessage(c, f), '电阻和电池的接线点叠在一起，先拉开再用导线连');
  const r = packChip(c, box(19, 9, 21, 11), META);
  assert.equal(r.error.reason, 'junction');
});

test('pack rejects a pin landing on an outer terminal', () => {
  // 竖放电阻两端都从左边出框，引脚落在 (18,10)、(18,11)；p5.b 正好在 (18,10)。
  const c = makeCircuit({
    parts: [['p2', 'resistor', 20, 10, 1], ['p1', 'battery', 10, 8], ['p5', 'resistor', 16, 10]],
    wires: [['p2.a', 'p1.n', [[14, 8]]], ['p2.b', 'p1.p', [[14, 12], [14, 14], [8, 14]]]],
  });
  const f = checkPack(c, box(19, 7, 21, 13));
  assert.equal(f.reason, 'pinClash');
  assert.equal(packMessage(c, f), '模块的引脚会碰到别的接线点，先挪开一点');
});

test('pack keeps behaviour: resistors', async () => {
  const c = series();
  const r = packChip(c, box(17, 7, 33, 13), META);
  assert.ok(!r.error, JSON.stringify(r.error));
  assert.equal(r.inst, 'p7');
  assert.deepEqual(r.idMap, [['p2', 'p7/p2'], ['p3', 'p7/p3']]);
  const k = r.circuit;
  assert.equal(k.parts.filter(p => p.type === 'chip').length, 1);
  assert.equal(k.nextId, c.nextId + 1);
  assert.equal(k.rev, c.rev + 1);
  assert.equal(k.topoRev, c.topoRev + 1);
  assert.deepEqual(k.parts.at(-1), { id: 'p7', type: 'chip', x: 25, y: 10, rot: 0, params: { ref: 'kN' } });
  assert.equal(k.chips.kN, r.def);
  assert.deepEqual(r.def.circuit.parts.map(p => [p.id, p.x, p.y]), [['p2', -5, 0], ['p3', 5, 0]]);
  assert.equal(r.def.circuit.wires.length, 1);
  await assertSameSolve(c, k, byMap(r.idMap));
});

// 跑到稳定：tickCircuit 若干步。
const run = (ws, steps = 60, dt = 0.02) => {
  for (let i = 0; i < steps; i++) ws = tickCircuit(ws, dt);
  return ws;
};

const latch = () => {
  let c = togglePreset();
  const relays = c.parts.filter(p => p.type === 'relay').map(p => p.id); // PQ Q PM M
  const [pq, q, pm] = relays;
  c = addWire(c, { part: q, term: 'no' }, { part: pq, term: 'nc' }).circuit;
  c = addWire(c, { part: q, term: 'nc' }, { part: pm, term: 'nc' }).circuit;
  return c;
};

test('pack keeps behaviour: relay latch from level 40', () => {
  const c = latch();
  const rect = box(19, 10, 33, 12);
  const relays = c.parts.filter(p => p.type === 'relay').map(p => p.id);
  assert.deepEqual([...partsInRect(c, rect)].sort(), [...relays].sort());
  const r = packChip(c, rect, META);
  assert.ok(!r.error, JSON.stringify(r.error));
  const map = byMap(r.idMap);
  const button = c.parts.find(p => p.type === 'button').id;
  const display = c.parts.find(p => p.type === 'display').id;
  const press = (ws, v) => run(settleCircuit(setParam(ws.circuit, button, 'pressed', v), ws.damage, ws.relays, ws.caps));
  let a = run(settleCircuit(c, createDamage(), createRelays(), createCaps()));
  let b = run(settleCircuit(r.circuit, createDamage(), createRelays(), createCaps()));
  const same = () => {
    assert.deepEqual(Object.keys(a.relays.on).map(map).sort(), Object.keys(b.relays.on).sort());
    assert.equal(a.result.parts[display].value, b.result.parts[display].value);
  };
  same();
  const seen = [a.result.parts[display].value];
  for (const v of [true, false, true, false]) {
    a = press(a, v);
    b = press(b, v);
    same();
    seen.push(a.result.parts[display].value);
  }
  assert.ok(new Set(seen).size > 1, `display changes: ${seen}`);
});

test('pack keeps behaviour: capacitor', () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 20], ['p2', 'switch', 10, 10, 0, { closed: true }], ['p3', 'resistor', 22, 10, 0, { ohms: 10 }], ['p4', 'capacitor', 30, 10]],
    wires: [['p1.p', 'p2.a', [[6, 20], [6, 10]]], ['p2.b', 'p3.a'], ['p3.b', 'p4.a'], ['p4.b', 'p1.n', [[34, 10], [34, 24], [12, 24]]]],
  });
  const r = packChip(c, box(17, 7, 33, 13), META);
  assert.ok(!r.error, JSON.stringify(r.error));
  const a = run(settleCircuit(c, createDamage(), createRelays(), createCaps()), 30, 0.05);
  const b = run(settleCircuit(r.circuit, createDamage(), createRelays(), createCaps()), 30, 0.05);
  assert.ok(a.caps.v.p4 > 0.1);
  assert.ok(Math.abs(a.caps.v.p4 - b.caps.v[byMap(r.idMap)('p4')]) < 1e-9);
});

test('pack nests an existing chip', async () => {
  const inner = makeDef({
    id: 'kR', pins: [['p2', 'a', 'l'], ['p2', 'b', 'r']], parts: [['p2', 'resistor', 0, 0]],
  });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 20], ['p4', 'chip', 20, 10, 0, { ref: 'kR' }], ['p3', 'resistor', 30, 10]],
    wires: [['p1.p', 'p4.1', [[18, 20]]], ['p4.2', 'p3.a'], ['p3.b', 'p1.n', [[34, 10], [34, 24], [12, 24]]]],
    chips: chipsOf(inner),
  });
  const r = packChip(c, box(17, 7, 33, 13), META);
  assert.ok(!r.error, JSON.stringify(r.error));
  assert.ok(r.def.circuit.parts.some(p => p.type === 'chip' && p.params.ref === 'kR'));
  assert.deepEqual(Object.keys(r.circuit.chips).sort(), ['kN', 'kR']);
  assert.ok(r.idMap.some(([a, b]) => a === 'p4' && b === `${r.inst}/p4`));
  await assertSameSolve(c, r.circuit, byMap(r.idMap));
  assert.ok(expand(r.circuit).parts.some(p => p.id === `${r.inst}/p4/p2`));
});

test('pack removes via points inside the box and rect may be dragged backwards', () => {
  assert.deepEqual(normRect({ x0: 20, y0: 20, x1: 10, y1: 10 }), { x0: 10, y0: 10, x1: 20, y1: 20 });
  const c = series();
  const r = packChip(c, box(33, 13, 17, 7), META);
  assert.ok(!r.error);
  const w = r.circuit.wires.find(x => x.id === 'w6');
  assert.deepEqual(w.via, [[34, 12], [34, 24], [12, 24]]);
  assert.deepEqual(w.a, { part: r.inst, term: '1' });
  const k = cloneCircuit(c);
  assert.deepEqual(k, c, 'input unchanged');
});

test('pack rejects a pin landing on an outer terminal it is already wired to', () => {
  // 电池 n 在 (10,10)、电阻 a 在 (8,10)，导线 n→a、p→b；框 [9,9]–[15,11] 只框住电阻，芯片中心 (12,10)，引脚 1 落在电池 n 上。
  const c = makeCircuit({
    parts: [['p1', 'battery', 8, 10], ['p2', 'resistor', 10, 10, 0, { ohms: 10 }]],
    wires: [['p1.n', 'p2.a'], ['p1.p', 'p2.b']],
  });
  const f = checkPack(c, box(9, 9, 15, 11));
  assert.equal(f.ok, false, JSON.stringify(f));
  assert.equal(packChip(c, box(9, 9, 15, 11), META).error?.ok, false);
});

// ---------- 打包时点选的引脚（extra） ----------
const pinKeys = pins => pins.map(p => `${p.part}.${p.term}:${p.side}`);

test('extra pin: a terminal with no outside wire becomes a pin on the nearest side', () => {
  const c = series();
  const rect = box(17, 7, 33, 13);
  const pins = findPins(c, partsInRect(c, rect), rect, [{ part: 'p2', term: 'b' }]);
  // p2.b 在 (22,10)：离上边、下边都是 3，平手按 左 > 右 > 上 > 下 取上边。
  assert.deepEqual(pinKeys(pins), ['p3.b:r', 'p2.b:t', 'p2.a:b']);
  assert.deepEqual(pins.find(p => p.part === 'p2' && p.term === 'b').at, [22, 7]);
});

test('extra pin: duplicates of auto pins, outside parts and bad terminals are ignored', () => {
  const c = series();
  const rect = box(17, 7, 33, 13);
  const extra = [{ part: 'p2', term: 'a' }, { part: 'p1', term: 'p' }, { part: 'p3', term: 'zz' }, { part: 'p2', term: 'b' }, { part: 'p2', term: 'b' }];
  assert.deepEqual(pinKeys(findPins(c, partsInRect(c, rect), rect, extra)), ['p3.b:r', 'p2.b:t', 'p2.a:b']);
});

test('extra pin: a box with no crossing wire can be packed when a pin is picked', async () => {
  const c = makeCircuit({ parts: [['p1', 'resistor', 20, 10]], wires: [] });
  const rect = box(17, 7, 23, 13);
  assert.equal(checkPack(c, rect).reason, 'noPins');
  const k = packChip(c, rect, META, [{ part: 'p1', term: 'b' }]);
  assert.ok(!k.error, JSON.stringify(k.error));
  assert.deepEqual(k.def.pins, [{ part: 'p1', term: 'b', side: 'r' }]);
});

test('extra pin: packing with a picked pin keeps the circuit behaviour', async () => {
  const c = series();
  const rect = box(17, 7, 33, 13);
  const k = packChip(c, rect, META, [{ part: 'p2', term: 'b' }]);
  assert.ok(!k.error, JSON.stringify(k.error));
  assert.equal(k.def.pins.length, 3);
  await assertSameSolve(c, k.circuit, byMap(k.idMap));
});

// ---------- 默认引脚：框里没有连到框内别的零件的接线点 ----------
test('default pins: terminals wired only inside the box are not picked', () => {
  // series()：p2.b—p3.a 在框内连着；p2.a、p3.b 穿框（自动引脚）。
  assert.deepEqual(defaultPins(series(), box(17, 7, 33, 13)), []);
});

test('default pins: a terminal with no wire is picked', () => {
  const c = makeCircuit({ parts: [['p1', 'resistor', 20, 10], ['p2', 'resistor', 30, 10]], wires: [['p1.b', 'p2.a']] });
  const got = defaultPins(c, box(17, 7, 33, 13)).map(p => `${p.part}.${p.term}`);
  assert.deepEqual(got, ['p1.a', 'p2.b']);
});

test('default pins: terminals touching another inside terminal count as connected', () => {
  // p1.b 在 (22,10)，p2.a 也在 (22,10)：叠在一起就是连着。
  const c = makeCircuit({ parts: [['p1', 'resistor', 20, 10], ['p2', 'resistor', 24, 10]], wires: [] });
  const got = defaultPins(c, box(17, 7, 27, 13)).map(p => `${p.part}.${p.term}`);
  assert.deepEqual(got, ['p1.a', 'p2.b']);
});

// 电池 — 电阻 — 灯 — LED — 蜂鸣器 串一圈；框 [17,7]–[43,13] 框住灯、LED、蜂鸣器。
test('lamp, led and buzzer can go into a chip and solve the same', async () => {
  const c = makeCircuit({
    parts: [
      ['p1', 'battery', 10, 20, 0, { cells: 2 }], ['p2', 'resistor', 14, 10, 0, { ohms: 10 }],
      ['p3', 'lamp', 20, 10], ['p4', 'led', 30, 10, 0, { color: 'green' }], ['p5', 'buzzer', 40, 10],
    ],
    wires: [['p1.p', 'p2.a', [[12, 20]]], ['p2.b', 'p3.a'], ['p3.b', 'p4.a'], ['p4.k', 'p5.p'], ['p5.n', 'p1.n', [[46, 10], [46, 24], [12, 24]]]],
  });
  const rect = box(17, 7, 43, 13);
  assert.equal(checkPack(c, rect).reason, undefined);
  const k = packChip(c, rect, META);
  assert.ok(!k.error, k.error);
  await assertSameSolve(c, k.circuit, byMap(k.idMap));
});
