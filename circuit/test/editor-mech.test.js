import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { mechPose } from '../lib/pose.js';
import { tachometerPreset } from '../lib/tachometer.js';

const play = (s, ...as) => as.reduce(reduce, s);
const sp = s => activeSpace(s);
const part = (s, id) => sp(s).circuit.parts.find(p => p.id === id);
const lastId = s => sp(s).circuit.parts.at(-1).id;
const setAngle = (s, id, a) => ({ ...s, free: { ...s.free, mech: { ...s.free.mech, angle: { ...s.free.mech.angle, [id]: a } } } });
const placeWheel = (s, x, y) => {
  const out = play(s, { type: 'place', partType: 'wheel', x, y });
  return [out, lastId(out)];
};
const placeMagnet = (s, x, y) => {
  const out = play(s, { type: 'place', partType: 'magnet', x, y });
  return [out, lastId(out)];
};

test('magnet placed within 2 of a wheel sticks with r by distance; at centre or 2.24 it stays free', () => {
  const [s0, W] = placeWheel(createEditor(), 20, 20);
  const cases = [
    [21, 20, { wheel: W, r: 1, ang: 0 }],
    [22, 20, { wheel: W, r: 2, ang: 0 }],
    [20, 22, { wheel: W, r: 2, ang: 90 }],
    [21, 21, { wheel: W, r: 1, ang: 45 }],
    [20, 20, null],
    [22, 21, null],
  ];
  for (const [x, y, want] of cases) {
    const [s, G] = placeMagnet(s0, x, y);
    assert.equal(sp(s).history.length, sp(s0).history.length + 1, `${x},${y}`);
    const g = part(s, G);
    if (want) {
      assert.deepEqual({ wheel: g.params.wheel, r: g.params.r, ang: g.params.ang }, want, `${x},${y}`);
      assert.deepEqual([g.x, g.y], [20, 20]);
    } else {
      assert.equal(g.params.wheel, '', `${x},${y}`);
      assert.deepEqual([g.x, g.y], [x, y]);
    }
  }
});

test('binding angle subtracts the current wheel angle and rot becomes relative', () => {
  let [s, W] = placeWheel(createEditor(), 20, 20);
  s = setAngle(s, W, 90);
  const [s1, G] = placeMagnet(s, 22, 20);
  const g = part(s1, G);
  assert.equal(g.params.wheel, W);
  assert.equal(g.params.ang, 270);
  assert.equal(g.rot, 3);
  const pose = mechPose(sp(s1).circuit, sp(s1).mech, g);
  assert.ok(Math.abs(pose.x - 22) < 1e-9 && Math.abs(pose.y - 20) < 1e-9);
  assert.ok(Math.abs(pose.deg - 360) < 1e-9);
});

test('dragging a bound magnet unbinds on first move and rebinding on drop is one undo step', () => {
  let [s, W] = placeWheel(createEditor(), 20, 20);
  let G;
  [s, G] = placeMagnet(s, 22, 20);
  const h0 = sp(s).history.length;
  let t = play(s, { type: 'move', id: G, x: 30, y: 30 });
  assert.equal(part(t, G).params.wheel, '');
  assert.deepEqual([part(t, G).x, part(t, G).y], [30, 30]);
  t = play(t, { type: 'move', id: G, x: 31, y: 30, coalesce: true }, { type: 'drop', id: G, coalesce: true });
  assert.equal(part(t, G).params.wheel, '');
  assert.equal(sp(t).history.length, h0 + 1);
  t = play(t, { type: 'undo' });
  const g = part(t, G);
  assert.deepEqual({ wheel: g.params.wheel, r: g.params.r, ang: g.params.ang }, { wheel: W, r: 2, ang: 0 });

  // 拖到另一个转轮旁 → 松手后粘到那个转轮
  let W2;
  [s, W2] = placeWheel(s, 40, 20);
  const h1 = sp(s).history.length;
  t = play(s, { type: 'move', id: G, x: 35, y: 20 }, { type: 'move', id: G, x: 41, y: 20, coalesce: true }, { type: 'drop', id: G, coalesce: true });
  assert.deepEqual({ wheel: part(t, G).params.wheel, r: part(t, G).params.r, ang: part(t, G).params.ang }, { wheel: W2, r: 1, ang: 0 });
  assert.deepEqual([part(t, G).x, part(t, G).y], [40, 20]);
  assert.equal(sp(t).history.length, h1 + 1);
});

test('moving a wheel carries its magnets and never picks up a free magnet', () => {
  let [s, W] = placeWheel(createEditor(), 20, 20);
  let G, F;
  [s, G] = placeMagnet(s, 22, 20);
  [s, F] = placeMagnet(s, 40, 21);
  s = play(s, { type: 'move', id: W, x: 30, y: 20 }, { type: 'move', id: W, x: 40, y: 20, coalesce: true });
  assert.deepEqual([part(s, G).x, part(s, G).y], [40, 20]);
  assert.equal(part(s, G).params.wheel, W);
  const pose = mechPose(sp(s).circuit, sp(s).mech, part(s, G));
  assert.ok(Math.abs(pose.x - 42) < 1e-9);
  assert.equal(part(s, F).params.wheel, '');
  assert.deepEqual([part(s, F).x, part(s, F).y], [40, 21]);
});

test('deleting a wheel leaves its magnets free at their rounded actual pose; undo restores binding', () => {
  let [s, W] = placeWheel(createEditor(), 20, 20);
  let G;
  [s, G] = placeMagnet(s, 22, 20);
  s = setAngle(s, W, 90);
  const h0 = sp(s).history.length;
  s = play(s, { type: 'deletePart', id: W });
  assert.equal(sp(s).history.length, h0 + 1);
  const g = part(s, G);
  assert.equal(part(s, W), undefined);
  assert.equal(g.params.wheel, '');
  assert.deepEqual([g.x, g.y, g.rot], [20, 22, 1]);
  assert.equal(sp(s).mech.angle[W], undefined);
  s = play(s, { type: 'undo' });
  const back = part(s, G);
  assert.deepEqual({ wheel: back.params.wheel, r: back.params.r, ang: back.params.ang }, { wheel: W, r: 2, ang: 0 });
});

test('deleting a wheel at the board edge keeps magnets where they are', () => {
  const cases = [[[3, 20], [1, 20]], [[81, 20], [83, 20]], [[20, 3], [20, 1]], [[20, 51], [20, 53]]];
  for (const [[wx, wy], [mx, my]] of cases) {
    let [s, W] = placeWheel(createEditor(), wx, wy);
    let G;
    [s, G] = placeMagnet(s, mx, my);
    assert.equal(part(s, G).params.wheel, W);
    s = play(s, { type: 'deletePart', id: W });
    assert.deepEqual([part(s, G).x, part(s, G).y], [mx, my], `${wx},${wy}`);
    assert.equal(part(s, G).params.wheel, '');
    s = play(s, { type: 'undo' });
    assert.equal(part(s, G).params.wheel, W);
  }
});

test('unrelated undo keeps the wheel angle', () => {
  let [s, W] = placeWheel(createEditor(), 20, 20);
  s = play(s, { type: 'place', partType: 'battery', x: 40, y: 10 }, { type: 'place', partType: 'lamp', x: 50, y: 10 });
  const [, , b, l] = sp(s).circuit.parts.map(p => p.id);
  s = setAngle(s, W, 123);
  s = play(s, { type: 'connect', from: { part: b, term: 'p' }, to: { part: l, term: 'a' } });
  assert.equal(sp(s).mech.angle[W], 123);
  s = play(s, { type: 'undo' });
  assert.equal(sp(s).circuit.wires.length, 0);
  assert.equal(sp(s).mech.angle[W], 123);
});

test('rotate is ignored for wheel and compass', () => {
  let [s, W] = placeWheel(createEditor(), 20, 20);
  s = play(s, { type: 'place', partType: 'compass', x: 40, y: 20 });
  const K = lastId(s);
  for (const id of [W, K]) assert.equal(play(s, { type: 'rotate', id }), s);
  const [s2, G] = placeMagnet(s, 50, 20);
  assert.equal(part(play(s2, { type: 'rotate', id: G }), G).rot, 1);
});

test('openExample loads directly into an empty free board and asks first otherwise', () => {
  const ex = tachometerPreset();
  let s = play(createEditor(), { type: 'openExample', circuit: ex });
  assert.equal(s.mode, 'free');
  assert.equal(s.free.circuit.parts.length, ex.parts.length);
  assert.equal(s.free.history.length, 0);
  assert.ok(!s.pendingLoad);
  assert.equal(s.confirmClear, false);

  s = play(createEditor(), { type: 'place', partType: 'lamp', x: 5, y: 5 });
  const before = s.free.circuit;
  s = play(s, { type: 'openExample', circuit: ex });
  assert.equal(s.confirmClear, true);
  assert.equal(s.pendingLoad, ex);
  assert.equal(s.free.circuit, before);
  s = play(s, { type: 'cancelClear' });
  assert.ok(!s.pendingLoad);
  assert.equal(s.free.circuit, before);
  s = play(s, { type: 'openExample', circuit: ex }, { type: 'confirmClear' });
  assert.equal(s.free.circuit.parts.length, ex.parts.length);
  assert.equal(s.free.history.length, 0);
  assert.equal(s.mode, 'free');
  assert.ok(!s.pendingLoad);
  assert.equal(s.confirmClear, false);

  // 在小任务里打开：切到自由搭建
  let t = play(createEditor(), { type: 'setMode', mode: 'task' }, { type: 'openExample', circuit: ex });
  assert.equal(t.mode, 'free');
  assert.equal(t.free.circuit.parts.length, ex.parts.length);
});

test('a pending example does not leak into a later clear or restart', () => {
  const ex = tachometerPreset();
  let s = play(createEditor(), { type: 'place', partType: 'lamp', x: 5, y: 5 }, { type: 'openExample', circuit: ex });
  assert.equal(s.confirmClear, true);
  s = play(s, { type: 'setMode', mode: 'task' });
  assert.ok(!s.pendingLoad);
  const taskBefore = s.task.circuit;
  s = play(s, { type: 'askClear' }, { type: 'confirmClear' });
  assert.ok(!s.pendingLoad);
  assert.equal(s.free.circuit.parts.length, 1);
  assert.notEqual(s.task.circuit, taskBefore);
  s = play(s, { type: 'setMode', mode: 'free' }, { type: 'askClear' }, { type: 'confirmClear' });
  assert.equal(s.free.circuit.parts.length, 0);

  // askClear 盖掉还没确认的示例；loadShared 也清掉它
  s = play(createEditor(), { type: 'place', partType: 'lamp', x: 5, y: 5 }, { type: 'openExample', circuit: ex });
  s = play(s, { type: 'cancelClear' }, { type: 'askClear' });
  assert.ok(!s.pendingLoad);
  s = play(createEditor(), { type: 'place', partType: 'lamp', x: 5, y: 5 }, { type: 'openExample', circuit: ex },
    { type: 'loadShared', circuit: { rev: 0, topoRev: 0, nextId: 1, parts: [], wires: [] } });
  assert.ok(!s.pendingLoad);
});
