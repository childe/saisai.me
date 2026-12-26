import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from './helpers.js';
import { mechPose, boundWheel } from '../lib/pose.js';
import {
  createMech, pruneMech, reedOnSet, updateReeds, driverOf, wheelSpeed, anySpinning, advanceWheels, substeps,
} from '../lib/mech.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('mechPose of a bound magnet follows wheel angle; free parts use x, y, rot', () => {
  const c = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], G: ['magnet', { wheel: 'W', r: 2, ang: 90 }, { x: 10, y: 10, rot: 1 }] } });
  let p = mechPose(c, { angle: { W: 0 } }, c.parts[1]);
  assert.ok(near(p.x, 10) && near(p.y, 12));
  assert.equal(p.deg, 90);
  p = mechPose(c, { angle: { W: 90 } }, c.parts[1]);
  assert.ok(near(p.x, 8) && near(p.y, 10));
  assert.equal(p.deg, 180);
  assert.deepEqual(mechPose(c, null, c.parts[0]), { x: 10, y: 10, deg: 0 });
  assert.deepEqual(mechPose(c, { angle: { W: 30 } }, c.parts[0]), { x: 10, y: 10, deg: 30 });
  assert.equal(boundWheel(c, c.parts[1]), c.parts[0]);
  assert.equal(boundWheel(c, c.parts[0]), null);
});

test('mechPose falls back to free pose when the bound wheel is missing', () => {
  const c = build({ parts: { L: ['lamp'], G: ['magnet', { wheel: 'L', r: 2, ang: 0 }, { x: 4, y: 6, rot: 2 }] } });
  assert.deepEqual(mechPose(c, createMech(), c.parts[1]), { x: 4, y: 6, deg: 180 });
  const d = build({ parts: { G: ['magnet', { wheel: 'p99', r: 2, ang: 0 }, { x: 4, y: 6, rot: 0 }] } });
  assert.deepEqual(mechPose(d, createMech(), d.parts[0]), { x: 4, y: 6, deg: 0 });
  assert.equal(boundWheel(c, c.parts[1]), null);
});

test('reed closes at <= 1.5, holds to 2, opens beyond 2', () => {
  const at = (dx, dy) => build({ parts: { R: ['reed', {}, { x: 10, y: 10 }], G: ['magnet', {}, { x: 10 + dx, y: 10 + dy }] } });
  assert.equal(updateReeds(createMech(), at(1, 0)).reed.R, true);
  assert.equal(updateReeds(createMech(), at(2, 0)).reed.R, undefined);
  assert.equal(updateReeds({ angle: {}, reed: { R: true } }, at(2, 0)).reed.R, true);
  assert.equal(updateReeds({ angle: {}, reed: { R: true } }, at(2, 1)).reed.R, undefined);
  const m = createMech();
  assert.equal(updateReeds(m, at(5, 0)), m);
  const on = { angle: {}, reed: { R: true } };
  assert.equal(updateReeds(on, at(1, 0)), on);
  assert.deepEqual([...reedOnSet(on)], ['R']);
});

test('reed with no magnet at all stays open', () => {
  const c = build({ parts: { R: ['reed', {}, { x: 10, y: 10 }] } });
  assert.equal(updateReeds({ angle: {}, reed: { R: true } }, c).reed.R, undefined);
});

test('driverOf picks nearest fan within 3', () => {
  const c = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], M: ['motor', {}, { x: 10, y: 7 }] } });
  assert.equal(driverOf(c, c.parts[0]).id, 'M');
  const far = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], M: ['motor', {}, { x: 13, y: 11 }] } });
  assert.equal(driverOf(far, far.parts[0]), null);
  const two = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], A: ['motor', {}, { x: 10, y: 7 }], B: ['motor', {}, { x: 12, y: 10 }] } });
  assert.equal(driverOf(two, two.parts[0]).id, 'B');
});

test('driverOf breaks ties by numeric id', () => {
  const c = {
    rev: 1, topoRev: 1, nextId: 11, wires: [],
    parts: [
      { id: 'p1', type: 'wheel', x: 10, y: 10, rot: 0, params: {} },
      { id: 'p10', type: 'motor', x: 10, y: 7, rot: 0, params: {} },
      { id: 'p9', type: 'motor', x: 10, y: 13, rot: 0, params: {} },
    ],
  };
  assert.equal(driverOf(c, c.parts[0]).id, 'p9');
});

test('wheelSpeed = clamp(V/5, -1, 1)', () => {
  const c = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], M: ['motor', {}, { x: 10, y: 7 }] } });
  const W = c.parts[0];
  assert.equal(wheelSpeed(c, { ok: true, parts: { M: { v: 2.5 } } }, W), 0.5);
  assert.equal(wheelSpeed(c, { ok: true, parts: { M: { v: -10 } } }, W), -1);
  assert.equal(wheelSpeed(c, { ok: false, parts: { M: { v: 2.5 } } }, W), 0);
  const tiny = { ok: true, parts: { M: { v: 3.75e-8 } } };
  assert.equal(wheelSpeed(c, tiny, W), 0);
  assert.equal(anySpinning(c, tiny), false);
  assert.equal(anySpinning(c, { ok: true, parts: { M: { v: 1 } } }), true);
  const alone = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }] } });
  assert.equal(wheelSpeed(alone, { ok: true, parts: {} }, alone.parts[0]), 0);
});

test('advanceWheels integrates and normalises angle', () => {
  const c = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], M: ['motor', {}, { x: 10, y: 7 }] } });
  const r = { ok: true, parts: { M: { v: 2.5 } } };
  let m = advanceWheels(createMech(), c, r, 1);
  assert.ok(near(m.angle.W, 180));
  m = advanceWheels(m, c, r, 1.5);
  assert.ok(near(m.angle.W, 90));
  const back = advanceWheels(createMech(), c, { ok: true, parts: { M: { v: -2.5 } } }, 0.5);
  assert.ok(near(back.angle.W, 270));
  const still = createMech();
  assert.equal(advanceWheels(still, c, { ok: true, parts: { M: { v: 0 } } }, 1), still);
});

test('substeps keeps each step under 10 degrees at the cap', () => {
  assert.equal(substeps(0.1), 4);
  assert.equal(substeps(1 / 60), 1);
  assert.equal(substeps(1 / 36), 1);
  assert.equal(substeps(0), 1);
});

test('pruneMech drops entries of removed wheels and reeds', () => {
  const c = build({ parts: { W: ['wheel'], R: ['reed'] } });
  const keep = { angle: { W: 10 }, reed: { R: true } };
  assert.equal(pruneMech(keep, c), keep);
  const dirty = { angle: { W: 10, X: 5 }, reed: { R: true, Y: true } };
  assert.deepEqual(pruneMech(dirty, c), keep);
  const none = build({ parts: { L: ['lamp'] } });
  assert.deepEqual(pruneMech(dirty, none), { angle: {}, reed: {} });
});

test('reed at the wheel hub with a radius-2 magnet stays closed through many turns (float tolerance)', () => {
  const c = build({
    parts: {
      W: ['wheel', {}, { x: 13, y: 20 }],
      R: ['reed', {}, { x: 13, y: 20 }],
      G: ['magnet', { wheel: 'W', r: 2, ang: 90 }, { x: 13, y: 20 }],
    },
  });
  let m = updateReeds({ angle: { W: 0 }, reed: { R: true } }, c);
  assert.equal(m.reed.R, true);
  let a = 0;
  for (let k = 0; k < 3000; k++) {
    a = (a + 360 * 0.3 * (1 / 60 / 4)) % 360;
    m = updateReeds({ ...m, angle: { W: a } }, c);
    assert.equal(m.reed.R, true, `angle ${a}`);
  }
});
