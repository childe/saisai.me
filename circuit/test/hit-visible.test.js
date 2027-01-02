// 画面缩小时触控区会撑大、互相重叠：点在哪个画出来的图形上，就该选中哪个。
import test from 'node:test';
import assert from 'node:assert/strict';
import { hitTest, dropHit, rotatePoint } from '../lib/geometry.js';
import { PARTS, PART_TYPES } from '../lib/parts.js';
import { build } from './helpers.js';

const PX = [8.5, 12, 16, 20, 25, 30, 40]; // 一格多少屏幕像素
const place = (c, ...xy) => { xy.forEach(([x, y], i) => Object.assign(c.parts[i], { x, y })); return c; };
const lever = { kind: 'lever', id: 'S' };

test('every part: its own terminals never cover its drawn body or lever', () => {
  for (const type of PART_TYPES) {
    const def = PARTS[type];
    if (!def.terms.length) continue;
    for (let rot = 0; rot < 4; rot++) {
      const c = place(build({ parts: { S: [type, {}, { rot }] }, wires: [] }), [20, 20]);
      const at = q => { const [x, y] = rotatePoint(q, rot); return [20 + x, 20 + y]; };
      for (const px of PX) {
        const k = px / 40, msg = `${type} rot${rot} ${px}px`;
        for (const x of [-1, 1]) assert.deepEqual(hitTest(c, at([x, 0.1]), k), { kind: 'part', id: 'S' }, msg);
        if (def.lever) assert.deepEqual(hitTest(c, at(def.leverRect ? [0, 0] : [0, -1.2]), k), lever, msg);
      }
    }
  }
});

test('a neighbour terminal or a selected wire above does not steal the switch knob', () => {
  const c = place(build({ parts: { S: ['switch'], N: ['node'], A: ['node'], B: ['node'] }, wires: [['A.o', 'B.o']] }),
    [20, 20], [21, 19], [15, 18], [25, 18]);
  for (const px of PX) assert.deepEqual(hitTest(c, [20, 18.8], px / 40, 'w1'), lever, `${px}px`);
});

test('a wire next to a part is hit instead of the enlarged body or lever', () => {
  for (const [type, dy] of [['lamp', 1], ['lamp', 2], ['switch', 1], ['switch', -2], ['switch', -3]]) {
    const c = place(build({ parts: { S: [type], A: ['node'], B: ['node'] }, wires: [['A.o', 'B.o']] }),
      [20, 20], [10, 20 + dy], [30, 20 + dy]);
    for (const px of PX) assert.deepEqual(hitTest(c, [20, 20 + dy], px / 40), { kind: 'wire', id: 'w1' }, `${type} ${dy} ${px}px`);
  }
});

test('empty space around shapes still hits the nearest one when zoomed out', () => {
  const c = place(build({ parts: { S: ['switch'] }, wires: [] }), [20, 20]);
  const k = 16 / 40;
  assert.deepEqual(hitTest(c, [20, 17.5], k), lever);
  assert.deepEqual(hitTest(c, [20, 21.2], k), { kind: 'part', id: 'S' });
  assert.deepEqual(hitTest(c, [17, 20], k), { kind: 'terminal', part: 'S', term: 'a' });
  assert.deepEqual(hitTest(c, [18, 20.8], k), { kind: 'terminal', part: 'S', term: 'a' });
});

test('dropping a wire end slightly inside the body still connects to the terminal', () => {
  const c = place(build({ parts: { S: ['lamp'] }, wires: [] }), [20, 20]);
  assert.deepEqual(hitTest(c, [19, 20], 0.4), { kind: 'part', id: 'S' });
  assert.deepEqual(dropHit(c, [19, 20], 0.4), { kind: 'terminal', part: 'S', term: 'a' });
});
