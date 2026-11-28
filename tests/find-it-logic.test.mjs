import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRoom,
  mulberry32,
  pickSpots,
  createRound,
  formatTime,
  isClick,
  shortestAngle,
} from '../find-it/logic.js';

const SPOTS = [
  { id: 'a1', furniture: 'a' },
  { id: 'a2', furniture: 'a' },
  { id: 'a3', furniture: 'a' },
  { id: 'b1', furniture: 'b' },
  { id: 'c1', furniture: 'c' },
];

test('parseRoom falls back to bedroom', () => {
  assert.equal(parseRoom('?room=bathroom'), 'bathroom');
  assert.equal(parseRoom('?room=kitchen'), 'bedroom');
  assert.equal(parseRoom(''), 'bedroom');
});

test('mulberry32 is deterministic and in [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 100; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test('pickSpots picks distinct spots in different furniture', () => {
  for (let seed = 0; seed < 200; seed++) {
    const got = pickSpots(SPOTS, 2, mulberry32(seed));
    assert.equal(got.length, 2);
    assert.notEqual(got[0].furniture, got[1].furniture, `seed ${seed}`);
  }
});

test('pickSpots allows same furniture when there is only one', () => {
  const only = SPOTS.filter((s) => s.furniture === 'a');
  const got = pickSpots(only, 2, mulberry32(1));
  assert.equal(new Set(got.map((s) => s.id)).size, 2);
});

test('pickSpots varies with seed and covers every spot', () => {
  const seen = new Set();
  for (let seed = 0; seed < 300; seed++) for (const s of pickSpots(SPOTS, 2, mulberry32(seed))) seen.add(s.id);
  assert.deepEqual([...seen].sort(), SPOTS.map((s) => s.id).sort());
});

test('pickSpots throws when there are not enough spots', () => {
  assert.throws(() => pickSpots(SPOTS.slice(0, 1), 2, mulberry32(1)));
});

test('createRound tracks found pencils and hints the next one', () => {
  const r = createRound(SPOTS, mulberry32(7));
  const [p, q] = r.hidden;
  assert.equal(r.nextHint(), p.furniture);
  assert.deepEqual(r.find('nope'), { added: false, done: false });
  assert.deepEqual(r.find(p.id), { added: true, done: false });
  assert.deepEqual(r.find(p.id), { added: false, done: false });
  assert.equal(r.nextHint(), q.furniture);
  assert.deepEqual(r.find(q.id), { added: true, done: true });
  assert.equal(r.nextHint(), null);
});

test('formatTime', () => {
  assert.equal(formatTime(4200), '4 秒');
  assert.equal(formatTime(65000), '1 分 5 秒');
  assert.equal(formatTime(-5), '0 秒');
});

test('isClick tolerates small finger movement', () => {
  assert.ok(isClick(3, 4));
  assert.ok(!isClick(10, 0));
});

test('shortestAngle picks the near side', () => {
  assert.ok(Math.abs(shortestAngle(0, Math.PI / 2) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(shortestAngle(3, -3) - (2 * Math.PI - 6)) < 1e-9);
  assert.ok(Math.abs(shortestAngle(-3, 3) + (2 * Math.PI - 6)) < 1e-9);
});
