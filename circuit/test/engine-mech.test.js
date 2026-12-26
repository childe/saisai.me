import test from 'node:test';
import assert from 'node:assert/strict';
import { createDamage } from '../lib/damage.js';
import { createRelays } from '../lib/relay.js';
import { createCaps } from '../lib/caps.js';
import { createMech } from '../lib/mech.js';
import { settle, tick } from '../lib/engine.js';
import { solve } from '../lib/solve.js';
import { settleCircuit } from '../lib/chips.js';
import { movePart, removePart, removeWire } from '../lib/circuit.js';
import { PHYS } from '../lib/parts.js';
import { build } from './helpers.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

const fresh = c => settle(c, createDamage(), createRelays(), createCaps(), createMech());
const run = (ws, dt, n) => {
  for (let k = 0; k < n; k++) ws = tick(ws, dt);
  return ws;
};

// 电池 → 干簧管 → 灯；磁铁放在 (mx, my)，干簧管中心在 (20, 10)。
const reedLamp = (mx, my) => build({
  parts: {
    B: ['battery', {}, { x: 10, y: 10 }],
    R: ['reed', {}, { x: 20, y: 10 }],
    L: ['lamp', {}, { x: 30, y: 10 }],
    G: ['magnet', {}, { x: mx, y: my }],
  },
  wires: [['B.p', 'R.a'], ['R.b', 'L.a'], ['L.b', 'B.n']],
});

const lit = ws => ws.result.parts.L.p >= PHYS.LAMP_LIT_P;

test('magnet near a reed lights the lamp after settle, far magnet does not', () => {
  const near = fresh(reedLamp(21, 10));
  assert.equal(near.mech.reed.R, true);
  assert.ok(lit(near));
  const far = fresh(reedLamp(20, 14));
  assert.equal(far.mech.reed.R, undefined);
  assert.equal(lit(far), false);
});

test('solve treats reed as open unless listed in reeds; reedKey reported', () => {
  const c = reedLamp(20, 30);
  const r = solve(c, new Set(), { reeds: new Set(['R']) });
  assert.ok(r.parts.L.p > 0.2);
  assert.equal(r.reedKey, 'R');
  assert.equal(r.relayKey, '');
  const off = solve(c);
  assert.ok(off.parts.L.p < 1e-6);
  assert.equal(off.reedKey, '');
  assert.deepEqual(off.parts.G, { v: 0, i: 0, p: 0 });
});

// 电池（cells 节）直接接风扇；转轮在风扇中心正下方 3 格。
const fanWheel = (cells, wy = 13) => build({
  parts: {
    B: ['battery', { cells }, { x: 10, y: 10 }],
    M: ['motor', {}, { x: 20, y: 10 }],
    W: ['wheel', {}, { x: 20, y: wy }],
  },
  wires: [['B.p', 'M.a'], ['M.b', 'B.n']],
});

test('wheel driven by a 2-cell fan turns 360*V/5 degrees per second', () => {
  const ws = run(fresh(fanWheel(2)), 1 / 60, 60);
  const want = (360 * ws.result.parts.M.v / 5) % 360;
  assert.ok(Math.abs(ws.mech.angle.W - want) < 0.5, `${ws.mech.angle.W} vs ${want}`);
});

test('wheel farther than 3 from every fan stays still', () => {
  const ws0 = fresh(fanWheel(2, 14));
  const ws = run(ws0, 1 / 60, 30);
  assert.equal(ws.mech.angle.W ?? 0, 0);
});

test('100-cell fan still spins at most 1 rev/s', () => {
  const ws = tick(fresh(fanWheel(100)), 0.1);
  assert.ok(Math.abs(ws.mech.angle.W - 36) < 1e-6, `${ws.mech.angle.W}`);
});

// 5 节电池 → 风扇 → 干簧管 → 电池；转轮 (20,20)，干簧管 (23,20)，磁铁 r=2 ang=0（实际 (22,20)，离干簧管 1 格）。
const selfStop = () => build({
  parts: {
    B: ['battery', { cells: 5 }, { x: 10, y: 10 }],
    M: ['motor', {}, { x: 20, y: 17 }],
    R: ['reed', {}, { x: 23, y: 20 }],
    W: ['wheel', {}, { x: 20, y: 20 }],
    G: ['magnet', { wheel: 'W', r: 2, ang: 0 }, { x: 20, y: 20 }],
  },
  wires: [['B.p', 'M.a'], ['M.b', 'R.a'], ['R.b', 'B.n']],
});

test('dt 0.1 is split into 4 substeps when a wheel spins', () => {
  let ws = fresh(selfStop());
  assert.equal(ws.mech.reed.R, true);
  ws = run(ws, 0.1, 10);
  const off = Math.acos(9 / 12) * 180 / Math.PI; // 41.4°
  const a = ws.mech.angle.W;
  assert.ok(a > off && a <= off + 10, `${a}`);
  assert.equal(ws.mech.reed.R, undefined);
});

test('wheels freeze while result is not ok', () => {
  const ws0 = fresh(fanWheel(5));
  const bad = { ...ws0, result: { ...ws0.result, ok: false } };
  const out = tick(bad, 0.1);
  assert.equal(out.mech, bad.mech);
  assert.equal(out.mech.angle.W ?? 0, 0);
});

test('reed next to a chip still closes by a top-level magnet', () => {
  const resDef = makeDef({
    id: 'kR',
    pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
    parts: [['p2', 'resistor', -3, 0], ['p3', 'resistor', 3, 0]],
    wires: [['p2.b', 'p3.a']],
  });
  const c = makeCircuit({
    parts: [
      ['p1', 'battery', 10, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kR' }],
      ['p20', 'battery', 10, 30], ['p21', 'reed', 20, 30], ['p22', 'lamp', 30, 30], ['p23', 'magnet', 20, 31],
    ],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p'], ['p20.p', 'p21.a'], ['p21.b', 'p22.a'], ['p22.b', 'p20.n']],
    chips: chipsOf(resDef),
  });
  const ws = settleCircuit(c, createDamage(), createRelays(), createCaps(), createMech());
  assert.equal(ws.circuit, c);
  assert.equal(ws.mech.reed.p21, true);
  assert.ok(ws.result.parts.p22.p >= PHYS.LAMP_LIT_P);
});

test('settle prunes mech entries for deleted wheels', () => {
  const ws = run(fresh(fanWheel(5)), 0.1, 2);
  assert.ok(ws.mech.angle.W > 0);
  const c2 = removePart(ws.circuit, 'W');
  const out = settle(c2, ws.damage, ws.relays, ws.caps, ws.mech);
  assert.deepEqual(out.mech.angle, {});
});

test('fan with one lead removed leaves the wheel still and tick returns the same ws', () => {
  const base = fanWheel(5);
  for (const wid of ['w1', 'w2']) {
    let ws = fresh(removeWire(base, wid));
    const a0 = ws.mech.angle.W ?? 0;
    let prev = null;
    for (let k = 0; k < 20; k++) {
      prev = ws;
      ws = tick(ws, 0.1);
    }
    assert.equal(ws.mech.angle.W ?? 0, a0, wid);
    assert.equal(tick(ws, 0.1), ws, wid);
    assert.equal(ws, prev, wid);
  }
});

test('capacitor charges through a reed closed by a magnet and stops when the magnet leaves', () => {
  const c = build({
    parts: {
      B: ['battery', {}, { x: 10, y: 10 }],
      R: ['reed', {}, { x: 20, y: 10 }],
      X: ['resistor', { ohms: 100 }, { x: 30, y: 10 }],
      C: ['capacitor', { farads: 1 }, { x: 40, y: 10 }],
      G: ['magnet', {}, { x: 21, y: 10 }],
    },
    wires: [['B.p', 'R.a'], ['R.b', 'X.a'], ['X.b', 'C.a'], ['C.b', 'B.n']],
  });
  let ws = fresh(c);
  let last = 0;
  for (let k = 0; k < 10; k++) {
    ws = tick(ws, 0.1);
    const v = ws.caps.v.C;
    assert.ok(v > last, `${k}: ${v}`);
    last = v;
  }
  const moved = movePart(ws.circuit, 'G', 21, 20);
  ws = settle(moved, ws.damage, ws.relays, ws.caps, ws.mech);
  assert.equal(ws.mech.reed.R, undefined);
  const held = ws.caps.v.C;
  ws = run(ws, 0.1, 10);
  assert.ok((ws.caps.v.C ?? held) <= held + 1e-9, `${ws.caps.v.C} vs ${held}`);
});

test('open switch: solver residual voltage does not creep the wheel; tick returns the same workspace', () => {
  const c = build({
    parts: {
      B: ['battery', { cells: 100 }, { x: 10, y: 10 }],
      M: ['motor', {}, { x: 20, y: 10 }],
      S: ['switch', { closed: false }, { x: 30, y: 10 }],
      W: ['wheel', {}, { x: 20, y: 13 }],
    },
    wires: [['B.p', 'M.a'], ['M.b', 'S.a'], ['S.b', 'B.n']],
  });
  const ws0 = fresh(c);
  const ws = run(ws0, 1 / 60, 60);
  assert.equal(ws.mech.angle.W ?? 0, 0);
  assert.equal(tick(ws, 1 / 60), ws);
});

test('fan in series with a charged capacitor: wheel stops once caps are at rest', () => {
  const c = build({
    parts: {
      B: ['battery', {}, { x: 10, y: 10 }],
      M: ['motor', {}, { x: 20, y: 10 }],
      C: ['capacitor', {}, { x: 30, y: 10 }],
      W: ['wheel', {}, { x: 20, y: 13 }],
    },
    wires: [['B.p', 'M.a'], ['M.b', 'C.a'], ['C.b', 'B.n']],
  });
  let ws = run(fresh(c), 0.1, 400);
  const a = ws.mech.angle.W;
  ws = run(ws, 0.1, 100);
  assert.equal(ws.mech.angle.W, a);
  assert.equal(tick(ws, 0.1), ws);
});
