import test from 'node:test';
import assert from 'node:assert/strict';
import { stepNeedles, partPanelHtml, miniBox, partItems } from '../view.js';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { compassTarget } from '../lib/compass.js';
import { tachometerPreset } from '../lib/tachometer.js';
import { build } from './helpers.js';

const play = (s, ...as) => as.reduce(reduce, s);

// 电池 → 灯，去程导线在 x = 8 竖着走一段；指南针在它右边 1 格 (9, 12)。
const oersted = () => build({
  parts: {
    B: ['battery', {}, { x: 10, y: 5 }],
    L: ['lamp', {}, { x: 20, y: 5 }],
    K: ['compass', {}, { x: 9, y: 12 }],
  },
  wires: [['B.p', 'L.a'], ['L.b', 'B.n']],
});

test('stepNeedles eases toward the compass target and reports when it moved', () => {
  const c = oersted();
  c.wires[0].via = [[8, 20], [18, 20]];
  c.wires[1].via = [[22, 25], [12, 25]];
  let s = play(createEditor(), { type: 'loadShared', circuit: c });
  const sp = activeSpace(s);
  const K = sp.circuit.parts.find(p => p.type === 'compass');
  const target = compassTarget(sp.circuit, sp.result, sp.mech, K);
  assert.ok(Math.abs(target) > 10, `${target}`);
  assert.equal(stepNeedles(s, 0.05), true);
  let n = 0;
  while (stepNeedles(s, 0.05)) assert.ok(++n < 1000);
  assert.equal(stepNeedles(s, 0.05), false);
  const needleNow = () => Number(partItems(s, activeSpace(s)).find(it => it.id === K.id).vis.needle);
  assert.ok(Math.abs(needleNow() - target) < 0.5);
  // 断开电路：指针慢慢回到北，不是一下跳回去
  s = play(s, { type: 'deleteWire', id: activeSpace(s).circuit.wires[0].id });
  assert.equal(stepNeedles(s, 0.05), true);
  const mid = needleNow();
  assert.ok(Math.abs(mid) > 1 && Math.abs(mid) < Math.abs(target), `${mid}`);
  while (stepNeedles(s, 0.05)) assert.ok(++n < 2000);
  assert.ok(Math.abs(needleNow()) < 0.5);
});

test('panel for a wheel offers the tachometer example and no rotate button', () => {
  let s = play(createEditor(), { type: 'place', partType: 'wheel', x: 20, y: 20 }, { type: 'place', partType: 'compass', x: 40, y: 20 },
    { type: 'place', partType: 'magnet', x: 50, y: 20 });
  const sp = activeSpace(s);
  const [W, K, G] = sp.circuit.parts;
  const wheel = partPanelHtml(s, sp, W);
  assert.match(wheel, /data-action="tachometer"/);
  assert.doesNotMatch(wheel, /data-action="rotate"/);
  assert.match(wheel, /data-action="deletePart"/);
  assert.doesNotMatch(partPanelHtml(s, sp, K), /data-action="rotate"/);
  assert.match(partPanelHtml(s, sp, G), /data-action="rotate"/);
  assert.doesNotMatch(partPanelHtml(s, sp, G), /data-action="tachometer"/);
});

test('wheel mini box fits the whole disc', () => {
  const [, y, , h] = miniBox('wheel');
  assert.ok(y <= -88 && y + h >= 88);
});

test('part items: belt first, wheels before other parts, bound magnet drawn at its pose', () => {
  const s = play(createEditor(), { type: 'openExample', circuit: tachometerPreset() });
  const sp = activeSpace(s);
  const items = partItems(s, sp);
  const W = sp.circuit.parts.find(p => p.type === 'wheel');
  const G = sp.circuit.parts.find(p => p.type === 'magnet');
  assert.equal(items[0].id, `belt-${W.id}`);
  assert.equal(items[1].id, W.id);
  assert.doesNotMatch(items[0].html, /NaN/);
  const g = items.find(it => it.id === G.id);
  // 转角 0：磁铁在轮心 (77, 8) 正下方 2 格，朝向 90°
  assert.match(g.attrs.transform, /^translate\(3080 400\) rotate\(90\)$/);
  // 风扇挪远：没有传动带
  const far = play(s, { type: 'move', id: sp.circuit.parts.find(p => p.type === 'motor').id, x: 60, y: 45 });
  assert.ok(!partItems(far, activeSpace(far)).some(it => it.id.startsWith('belt-')));
});
