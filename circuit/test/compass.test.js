import test from 'node:test';
import assert from 'node:assert/strict';
import { compassTarget, smoothAngle, NEEDLE_TAU } from '../lib/compass.js';
import { splitWire, removePart } from '../lib/circuit.js';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { wirePoints } from '../lib/geometry.js';
import { build } from './helpers.js';

// 竖导线：两个连接点 (5,5)、(5,25)，导线从 A 连到 B（沿画面向下）；指南针放在 (kx, ky)。
const vertical = (kx = 6, ky = 15) => build({
  parts: { A: ['node', {}, { x: 5, y: 5 }], B: ['node', {}, { x: 5, y: 25 }], K: ['compass', {}, { x: kx, y: ky }] },
  wires: [['A.o', 'B.o']],
});
// 横导线：(5,5) → (25,5)，指南针在 (15, 6)。
const horizontal = () => build({
  parts: { A: ['node', {}, { x: 5, y: 5 }], B: ['node', {}, { x: 25, y: 5 }], K: ['compass', {}, { x: 15, y: 6 }] },
  wires: [['A.o', 'B.o']],
});
const kOf = c => c.parts.find(p => p.type === 'compass');
const res = i => ({ ok: true, wires: { w1: { i } } });
const target = (c, r, mech = null) => compassTarget(c, r, mech, kOf(c));

test('no current points north', () => {
  const c = vertical();
  assert.equal(target(c, { ok: true, wires: {} }), 0);
  assert.equal(target(c, res(0)), 0);
});

test('north-south wire: 0.1A ≈ 30°, 1A ≈ 80°, current up deflects left on either side', () => {
  // 导线方向 A(上)→B(下)；电流为负表示沿画面向上流。
  for (const kx of [6, 4]) {
    const c = vertical(kx);
    const small = target(c, res(-0.1)), big = target(c, res(-1));
    assert.ok(small < 0 && big < 0, `${kx}: ${small} ${big}`);
    assert.ok(Math.abs(small) >= 27 && Math.abs(small) <= 33, `${small}`);
    assert.ok(Math.abs(big) >= 77 && Math.abs(big) <= 83, `${big}`);
    assert.ok(Math.abs(target(c, res(0.1)) + small) < 1e-9);
    assert.ok(Math.abs(target(c, res(1)) + big) < 1e-9);
  }
});

test('east-west wire: same direction as earth does nothing, opposite flips only when strong', () => {
  const c = horizontal();
  assert.ok(Math.abs(target(c, res(1))) < 1);
  assert.ok(Math.abs(target(c, res(-0.1))) < 1);
  assert.ok(Math.abs(target(c, res(-1))) > 179);
});

test('splitting a wire next to the compass and merging it back keeps the target', () => {
  const c = vertical(6, 15);
  const before = target(c, res(-0.3));
  const s = splitWire(c, 'w1', [5, 15]);
  assert.ok(s);
  const halves = s.circuit.wires.map(w => w.id);
  assert.equal(halves.length, 2);
  const r2 = { ok: true, wires: Object.fromEntries(halves.map(id => [id, { i: -0.3 }])) };
  assert.ok(Math.abs(target(s.circuit, r2) - before) < 1e-9);
  const merged = removePart(s.circuit, s.node);
  assert.equal(merged.wires.length, 1);
  const r3 = { ok: true, wires: { [merged.wires[0].id]: { i: -0.3 } } };
  assert.ok(Math.abs(target(merged, r3) - before) < 1e-9);
});

test('compass sitting on a wire gives a finite angle', () => {
  const c = vertical(5, 15);
  const t = target(c, res(1));
  assert.ok(Number.isFinite(t));
  assert.ok(Math.abs(t) > 1);
});

test('zero-length wire segment is skipped', () => {
  const play = (s, ...as) => as.reduce(reduce, s);
  let s = play(createEditor(), { type: 'place', partType: 'battery', x: 10, y: 10 }, { type: 'place', partType: 'motor', x: 20, y: 10 });
  const [B, M] = activeSpace(s).circuit.parts.map(p => p.id);
  s = play(s,
    { type: 'connect', from: { part: B, term: 'n' }, to: { part: M, term: 'a' } },
    { type: 'connect', from: { part: B, term: 'p' }, to: { part: M, term: 'b' } },
    { type: 'move', id: M, x: 14, y: 10 });
  const sp = activeSpace(s);
  const zero = sp.circuit.wires.find(w => w.a.part === B && w.a.term === 'n');
  const pts = wirePoints(sp.circuit, zero);
  assert.deepEqual(pts[0], pts[pts.length - 1]);
  assert.ok(sp.result.ok);
  assert.notEqual(sp.result.wires[zero.id].i, 0);
  // 再加一根有电流的竖导线和一个指南针
  const extra = {
    ...sp.circuit,
    parts: [...sp.circuit.parts, { id: 'pA', type: 'node', x: 30, y: 5, rot: 0, params: {} },
      { id: 'pB', type: 'node', x: 30, y: 25, rot: 0, params: {} }, { id: 'pK', type: 'compass', x: 31, y: 12, rot: 0, params: {} }],
    wires: [...sp.circuit.wires, { id: 'wV', a: { part: 'pA', term: 'o' }, b: { part: 'pB', term: 'o' } }],
  };
  const r = { ...sp.result, wires: { ...sp.result.wires, wV: { i: 0.2 } } };
  const k = extra.parts.find(p => p.id === 'pK');
  const t1 = compassTarget(extra, r, null, k);
  assert.ok(Number.isFinite(t1));
  const without = { ...extra, wires: extra.wires.filter(w => w.id !== zero.id) };
  assert.ok(Math.abs(compassTarget(without, r, null, k) - t1) < 1e-9);
});

test('magnet within 4 dominates the earth field; beyond 4 it does nothing', () => {
  const at = (dx, rot) => build({
    parts: { K: ['compass', {}, { x: 10, y: 10 }], G: ['magnet', {}, { x: 10 + dx, y: 10, rot }] },
  });
  assert.ok(target(at(1, 2), { ok: true, wires: {} }) < -60);
  assert.ok(target(at(1, 0), { ok: true, wires: {} }) > 60);
  assert.equal(target(at(5, 2), { ok: true, wires: {} }), 0);
});

test('compass ignores wires when result is not ok', () => {
  const c = vertical();
  assert.equal(target(c, { ok: false, wires: { w1: { i: 1 } } }), 0);
  const withMagnet = build({
    parts: { A: ['node', {}, { x: 5, y: 5 }], B: ['node', {}, { x: 5, y: 25 }], K: ['compass', {}, { x: 6, y: 15 }], G: ['magnet', {}, { x: 7, y: 15, rot: 0 }] },
    wires: [['A.o', 'B.o']],
  });
  const t = target(withMagnet, { ok: false, wires: { w1: { i: 1 } } });
  assert.ok(Number.isFinite(t));
  assert.ok(Math.abs(t - target(withMagnet, { ok: true, wires: {} })) < 1e-9);
});

test('smoothAngle takes the short way round and converges', () => {
  const a = smoothAngle(170, -170, 0.05);
  assert.ok((a > 170 && a <= 180) || (a > -180 && a < -170), `${a}`);
  assert.equal(smoothAngle(30, 60, 0), 30);
  let x = 0;
  for (let k = 0; k < 100; k++) x = smoothAngle(x, 120, 0.05);
  assert.ok(Math.abs(x - 120) < 0.01);
  assert.ok(NEEDLE_TAU > 0);
});
