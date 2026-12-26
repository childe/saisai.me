import test from 'node:test';
import assert from 'node:assert/strict';
import { PART_TYPES, PARTS, PHYS, defaultParams, isValidParam } from '../lib/parts.js';
import { FORBIDDEN_IN_CHIP } from '../lib/chips.js';

test('mechanical parts are appended to the palette in order', () => {
  assert.deepEqual(PART_TYPES.slice(-3), ['magnet', 'reed', 'wheel']);
  assert.equal(PARTS.compass, undefined);
  for (const t of ['magnet', 'wheel']) {
    assert.deepEqual(PARTS[t].terms, []);
    assert.deepEqual(PARTS[t].groups, []);
    assert.equal(PARTS[t].mech, true);
  }
  assert.deepEqual(PARTS.reed.terms, ['a', 'b']);
});

test('magnet params validate wheel / r / ang', () => {
  assert.ok(isValidParam('magnet', 'wheel', ''));
  assert.ok(isValidParam('magnet', 'wheel', 'p12'));
  for (const v of ['x', 'p', 'w3', 3, null]) assert.equal(isValidParam('magnet', 'wheel', v), false);
  assert.ok(isValidParam('magnet', 'r', 1));
  assert.equal(isValidParam('magnet', 'r', 3), false);
  assert.ok(isValidParam('magnet', 'ang', 359));
  for (const v of [360, -1, 1.5]) assert.equal(isValidParam('magnet', 'ang', v), false);
  assert.deepEqual(defaultParams('magnet'), { wheel: '', r: 2, ang: 0 });
});

test('mechanical parts cannot go into a chip', () => {
  for (const t of ['magnet', 'reed', 'wheel']) assert.ok(FORBIDDEN_IN_CHIP.has(t));
});

test('mechanical constants', () => {
  assert.equal(PHYS.REED_ON_D, 1.5);
  assert.equal(PHYS.REED_OFF_D, 2);
  assert.equal(PHYS.WHEEL_DRIVE_D, 3);
  assert.equal(PHYS.MAGNET_STICK_D, 2);
  assert.equal(PHYS.WHEEL_V_PER_REV, 5);
  assert.equal(PHYS.WHEEL_MAX_REV, 1);
  assert.equal(PHYS.WHEEL_STEP_DEG, 10);
  assert.equal(PHYS.WHEEL_V_EPS, 1e-4);
  assert.ok(PHYS.WHEEL_V_EPS > 10 * PHYS.CAP_REST_A * PHYS.MOTOR_R);
});
