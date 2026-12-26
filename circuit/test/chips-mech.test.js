// 机械元件（磁铁、干簧管、转轮、小风扇）装进模块：展开、封装、拆开、撤销、分享。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { FORBIDDEN_IN_CHIP, expand, settleCircuit, tickCircuit } from '../lib/chips.js';
import { packCircuit, unpackCircuit } from '../lib/share.js';
import { emptyLibrary, addDefs, saveLibrary, loadLibrary } from '../lib/library.js';
import { tachometerPreset } from '../lib/tachometer.js';
import { driverOf } from '../lib/mech.js';
import { mechPose } from '../lib/pose.js';
import { createDamage } from '../lib/damage.js';
import { makeDef, makeCircuit, chipsOf, chipPart } from './chip-helpers.js';

const play = (s, ...as) => as.reduce(reduce, s);
const free = s => activeSpace(s);
const load = c => reduce(createEditor(), { type: 'loadShared', circuit: c });
const pack = (s, rect, id) => {
  const out = play(s, { type: 'startBox' }, { type: 'boxDrawn', rect }, { type: 'pack', id, icon: 1, color: 2 });
  assert.ok(Object.hasOwn(free(out).circuit.chips ?? {}, id), out.notice?.text ?? 'not packed');
  return out;
};
const instOf = s => free(s).circuit.parts.filter(p => p.type === 'chip').at(-1).id;
const only = (c, type) => {
  const ps = expand(c).parts.filter(p => p.type === type);
  assert.equal(ps.length, 1, type);
  return ps[0];
};
const settle = c => settleCircuit(c, createDamage());
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} vs ${b}`);
const norm = d => ((Math.round(d * 1e6) / 1e6) % 360 + 360) % 360;
// 每块磁铁的实际姿态（按展开后的电路和当前转角）。
const poses = sp => {
  const c = expand(sp.circuit);
  return c.parts.filter(p => p.type === 'magnet').map(p => mechPose(c, sp.mech, p));
};
const samePoses = (a, b) => {
  assert.equal(a.length, b.length);
  a.forEach((p, i) => { near(p.x, b[i].x, 'x'); near(p.y, b[i].y, 'y'); near(norm(p.deg), norm(b[i].deg), 'deg'); });
};

// 电池 → 风扇，风扇带动转轮，轮上一块磁铁，旁边一个干簧管串着灯。
const machine = () => makeCircuit({
  parts: [
    ['p1', 'battery', 20, 14, 0, { cells: 5 }], ['p2', 'motor', 20, 17], ['p3', 'wheel', 20, 20],
    ['p4', 'magnet', 20, 20, 1, { wheel: 'p3', r: 2, ang: 90 }], ['p5', 'reed', 23, 20],
    ['p6', 'battery', 40, 14], ['p7', 'lamp', 40, 20],
  ],
  wires: [['p1.p', 'p2.a'], ['p2.b', 'p1.n'], ['p6.p', 'p5.a'], ['p5.b', 'p7.a'], ['p7.b', 'p6.n']],
});
const BOX = { x0: 16, y0: 11, x1: 27, y1: 24 };

test('the four mechanical parts are allowed in a chip, hand-operated and reading parts are not', () => {
  for (const t of ['motor', 'magnet', 'reed', 'wheel']) assert.ok(!FORBIDDEN_IN_CHIP.has(t), t);
  assert.deepEqual([...FORBIDDEN_IN_CHIP].sort(),
    ['ammeter', 'button', 'display', 'dpdt', 'rheostat', 'spdt', 'switch', 'voltmeter']);
});

test('packing, undoing and unpacking mid-turn keep magnet poses, reed state and history of the machine', () => {
  let s = load(machine());
  // 转到干簧管刚接通
  let guard = 0;
  while (!free(s).mech.reed.p5) { s = reduce(s, { type: 'tick', dt: 1 / 60 }); assert.ok(++guard < 200); }
  const before = poses(free(s)), angle = free(s).mech.angle.p3;
  assert.ok(angle > 0);
  assert.ok(free(s).result.parts.p7.i > 0);

  const packed = pack(s, BOX, 'kT');
  const id = instOf(packed);
  samePoses(poses(free(packed)), before);
  assert.deepEqual(free(packed).mech, { angle: { [`${id}/p3`]: angle }, reed: { [`${id}/p5`]: true } });

  const undone = reduce(packed, { type: 'undo' });
  assert.deepEqual(free(undone).mech, free(s).mech);

  // 封装后接着转，转角继续往前走，再拆开
  let on = packed;
  for (let k = 0; k < 7; k++) on = reduce(on, { type: 'tick', dt: 1 / 60 });
  const open = reduce(on, { type: 'unpack', id });
  assert.ok(!free(open).circuit.parts.some(p => p.type === 'chip'), open.notice?.text);
  samePoses(poses(free(open)), poses(free(on)));
  assert.equal(free(open).mech.angle.p3, free(on).mech.angle[`${id}/p3`]);
  assert.notEqual(free(open).mech.angle.p3, angle);
});

test('a packed tachometer counts exactly like the loose one', () => {
  const run = s => {
    const sp0 = free(s);
    const display = sp0.circuit.parts.find(p => p.type === 'display').id;
    const wheel = only(sp0.circuit, 'wheel').id;
    const seq = [sp0.result.parts[display].value];
    let ws = sp0;
    for (let k = 0; k < 60 * 10.5; k++) {
      ws = tickCircuit(ws, 1 / 60);
      const v = ws.result.parts[display].value;
      if (v !== seq.at(-1)) seq.push(v);
    }
    return { seq, angle: ws.mech.angle[wheel] };
  };
  const loose = load(tachometerPreset());
  // 风扇、电池、转轮、磁铁、干簧管都在右上角；框里碰到的计数器零件一起封装也不影响结果
  const c = free(loose).circuit;
  const names = new Set(['wheel', 'magnet', 'reed', 'motor']);
  const mech = c.parts.filter(p => names.has(p.type));
  const packed = pack(loose, {
    x0: 69.5, y0: 4.5, x1: Math.max(...mech.map(p => p.x)) + 0.5, y1: 8.5,
  }, 'kT');
  assert.ok(!free(packed).circuit.parts.some(p => names.has(p.type)), 'all mechanical parts are inside');
  const a = run(loose), b = run(packed);
  assert.deepEqual(a.seq, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
  assert.deepEqual(b.seq, a.seq);
  near(b.angle, a.angle, 'angle');
});

// 模块：转轮在 (1, 0)，磁铁粘在 ang 30°、朝向 1。
const wheelDef = () => makeDef({
  id: 'kW', pins: [['p9', 'a', 'l']],
  parts: [['p1', 'wheel', 1, 0], ['p2', 'magnet', 1, 0, 1, { wheel: 'p1', r: 2, ang: 330 }], ['p9', 'resistor', 0, 5]],
});
const nestDef = () => makeDef({ id: 'kN', pins: [['p1', '1', 'l']], parts: [['p1', 'chip', 4, 1, 1, { ref: 'kW' }]] });

const turn = ([x, y], k) => { for (let i = 0; i < k; i++) [x, y] = [-y, x]; return [x, y]; };
const rad = d => d * Math.PI / 180;

test('a rotated chip carries the bound magnet around with it, also when nested, and unpacking keeps it', () => {
  const local = [1 + 2 * Math.cos(rad(330)), 2 * Math.sin(rad(330))];
  for (let rot = 0; rot < 4; rot++) {
    const c = makeCircuit({ parts: [['p5', 'chip', 40, 25, rot, { ref: 'kW' }]], chips: chipsOf(wheelDef()) });
    const ws = settle(c);
    const [p] = poses(ws);
    const [dx, dy] = turn(local, rot);
    near(p.x, 40 + dx, `rot ${rot} x`);
    near(p.y, 25 + dy, `rot ${rot} y`);
    near(norm(p.deg), norm(90 + 90 * rot), `rot ${rot} deg`);
    const s = load(c);
    const open = reduce(s, { type: 'unpack', id: 'p5' });
    assert.ok(!free(open).circuit.parts.some(q => q.type === 'chip'), open.notice?.text);
    samePoses(poses(free(open)), [p]);
    const m = free(open).circuit.parts.find(q => q.type === 'magnet');
    assert.ok(m.params.ang >= 0 && m.params.ang < 360);

    const n = settle(makeCircuit({ parts: [['p5', 'chip', 40, 25, rot, { ref: 'kN' }]], chips: chipsOf(wheelDef(), nestDef()) }));
    const [q] = poses(n);
    const [lx, ly] = turn(local, 1);
    const [nx, ny] = turn([4 + lx, 1 + ly], rot);
    near(q.x, 40 + nx, `nested ${rot} x`);
    near(q.y, 25 + ny, `nested ${rot} y`);
    near(norm(q.deg), norm(180 + 90 * rot), `nested ${rot} deg`);
  }
});

test('expanding does not modify the definition', () => {
  const c = makeCircuit({ parts: [['p5', 'chip', 40, 25, 1, { ref: 'kW' }]], chips: chipsOf(wheelDef()) });
  const copy = structuredClone(c);
  expand(c);
  assert.deepEqual(c, copy);
});

test('unpacking next to parts that use the same ids rebinds the magnet to the renamed wheel', () => {
  const c = makeCircuit({
    parts: [['p1', 'wheel', 10, 40], ['p2', 'lamp', 10, 48], ['p5', 'chip', 40, 25, 0, { ref: 'kW' }]], chips: chipsOf(wheelDef()),
  });
  const s = load(c);
  const open = reduce(s, { type: 'unpack', id: 'p5' });
  const parts = free(open).circuit.parts;
  const m = parts.find(p => p.type === 'magnet');
  assert.notEqual(m.params.wheel, 'p1');
  assert.equal(parts.find(p => p.id === m.params.wheel).type, 'wheel');
  samePoses(poses(free(open)), poses(free(s)));
});

test('two copies of a chip keep their own wheels and magnets', () => {
  const c = makeCircuit({
    parts: [['p5', 'chip', 20, 20, 0, { ref: 'kW' }], ['p6', 'chip', 60, 20, 0, { ref: 'kW' }], ['p7', 'motor', 21, 17], ['p8', 'battery', 21, 10, 0, { cells: 5 }]],
    wires: [['p8.p', 'p7.a'], ['p7.b', 'p8.n']], chips: chipsOf(wheelDef()),
  });
  let ws = settle(c);
  for (let k = 0; k < 6; k++) ws = tickCircuit(ws, 1 / 60);
  assert.ok(ws.mech.angle['p5/p1'] > 0, 'outside fan drives the wheel inside');
  assert.equal(ws.mech.angle['p6/p1'], undefined);
  const [a, b] = poses(ws);
  near(b.x, 61 + 2 * Math.cos(rad(330)));
  assert.ok(Math.abs((a.y - 20) - 2 * Math.sin(rad(330))) > 0.1);
});

test('inside and outside act on each other by real position', () => {
  // 外面的磁铁 → 里面的干簧管
  const reedDef = makeDef({ id: 'kR', pins: [['p1', 'a', 'l'], ['p1', 'b', 'r']], parts: [['p1', 'reed', 0, 0]] });
  const at = x => settle(makeCircuit({ parts: [['p5', 'chip', 30, 20, 0, { ref: 'kR' }], ['p6', 'magnet', x, 20]], chips: chipsOf(reedDef) }));
  assert.deepEqual(at(31).mech.reed, { 'p5/p1': true });
  assert.deepEqual(at(33).mech.reed, {});
  // 里面的磁铁 → 外面的干簧管；里面的风扇 → 外面的转轮
  const def = makeDef({
    id: 'kM', pins: [['p1', 'a', 'l']],
    parts: [['p1', 'motor', 0, 0], ['p2', 'battery', 0, 6, 0, { cells: 5 }], ['p3', 'magnet', 0, -5]], wires: [['p2.p', 'p1.a'], ['p1.b', 'p2.n']],
  });
  let ws = settle(makeCircuit({ parts: [['p5', 'chip', 30, 20, 0, { ref: 'kM' }], ['p6', 'wheel', 33, 20], ['p7', 'reed', 30, 14]], chips: chipsOf(def) }));
  assert.deepEqual(ws.mech.reed, { p7: true });
  ws = tickCircuit(ws, 0.05);
  assert.ok(ws.mech.angle.p6 > 0);
});

test('equally near fans: the same one drives the wheel before and after packing', () => {
  const c = makeCircuit({
    parts: [['p10', 'motor', 20, 17], ['p9', 'motor', 20, 23], ['p3', 'wheel', 20, 20], ['p8', 'resistor', 24, 20]],
  });
  assert.equal(driverOf(c, c.parts[2]).id, 'p9');
  const s = pack(load(c), { x0: 16, y0: 15, x1: 26, y1: 25 }, 'kT');
  const e = expand(free(s).circuit);
  assert.equal(driverOf(e, e.parts.find(p => p.type === 'wheel')).id, `${instOf(s)}/p9`);
  // 最后一段也相同：和零件顺序无关
  const W = { id: 'p1', type: 'wheel', x: 20, y: 20 };
  const A = { id: 'p5/p2', type: 'motor', x: 20, y: 17 }, B = { id: 'p6/p2', type: 'motor', x: 20, y: 23 };
  assert.equal(driverOf({ parts: [W, A, B] }, W).id, 'p5/p2');
  assert.equal(driverOf({ parts: [W, B, A] }, W).id, 'p5/p2');
});

test('chips with mechanical parts survive share links and the library; bad bindings are rejected', () => {
  const c = makeCircuit({ parts: [chipPart('p5', 'kN', 40, 25)].map(p => [p.id, p.type, p.x, p.y, p.rot, p.params]), chips: chipsOf(wheelDef(), nestDef()) });
  const back = unpackCircuit(JSON.parse(JSON.stringify(packCircuit(c))));
  assert.ok(back);
  samePoses(poses(settle(back)), poses(settle(c)));

  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const lib = addDefs(emptyLibrary(), chipsOf(wheelDef()), 'kW');
  saveLibrary(storage, lib);
  assert.deepEqual(loadLibrary(storage), lib);

  for (const wheel of ['p9', 'p2', 'p7']) { // 电阻、自己、不存在
    const obj = JSON.parse(JSON.stringify(packCircuit(c)));
    const row = obj.k.find(d => d[0] === 'kW')[6].find(r => r[1] === 'magnet');
    row[5].wheel = wheel;
    assert.equal(unpackCircuit(obj), null, wheel);
  }
});
