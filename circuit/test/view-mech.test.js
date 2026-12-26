import test from 'node:test';
import assert from 'node:assert/strict';
import { partPanelHtml, miniBox, partItems } from '../view.js';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { tachometerPreset } from '../lib/tachometer.js';
import { build } from './helpers.js';
import { makeDef, makeCircuit, chipsOf, chipPart } from './chip-helpers.js';
import { drawChip, chipViewSvg } from '../lib/chip-art.js';
import { chipOutputs } from '../lib/chip-output.js';

const play = (s, ...as) => as.reduce(reduce, s);

test('panel for a wheel offers the tachometer example and no rotate button', () => {
  const s = play(createEditor(), { type: 'place', partType: 'wheel', x: 20, y: 20 },
    { type: 'place', partType: 'magnet', x: 50, y: 20 });
  const sp = activeSpace(s);
  const [W, G] = sp.circuit.parts;
  const wheel = partPanelHtml(s, sp, W);
  assert.match(wheel, /data-action="tachometer"/);
  assert.doesNotMatch(wheel, /data-action="rotate"/);
  assert.match(wheel, /data-action="deletePart"/);
  assert.match(partPanelHtml(s, sp, G), /data-action="rotate"/);
  assert.doesNotMatch(partPanelHtml(s, sp, G), /data-action="tachometer"/);
});

test('wheel mini box fits the whole disc', () => {
  const [, y, , h] = miniBox('wheel');
  assert.ok(y <= -88 && y + h >= 88);
});

test('part items: wheels first, then belts, then other parts; bound magnet drawn at its pose', () => {
  const s = play(createEditor(), { type: 'openExample', circuit: tachometerPreset() });
  const sp = activeSpace(s);
  const items = partItems(s, sp);
  const W = sp.circuit.parts.find(p => p.type === 'wheel');
  const G = sp.circuit.parts.find(p => p.type === 'magnet');
  assert.equal(items[0].id, W.id);
  assert.equal(items[1].id, `belt-${W.id}`);
  assert.doesNotMatch(items[1].html, /NaN/);
  const g = items.find(it => it.id === G.id);
  // 转角 0：磁铁在轮心 (77, 8) 正下方 2 格，朝向 90°
  assert.match(g.attrs.transform, /^translate\(3080 400\) rotate\(90\)$/);
  // 风扇挪远：没有传动带
  const far = play(s, { type: 'move', id: sp.circuit.parts.find(p => p.type === 'motor').id, x: 60, y: 45 });
  assert.ok(!partItems(far, activeSpace(far)).some(it => it.id.startsWith('belt-')));
});


test('belt is drawn above the wheel disc but below fans and magnets, for 1/2/3-cell distances', () => {
  for (const d of [1, 2, 3]) {
    const c = build({
      parts: {
        M: ['motor', {}, { x: 10, y: 8 }],
        W: ['wheel', {}, { x: 10 + d, y: 8 }],
        G: ['magnet', { wheel: 'W', r: 2, ang: 90 }, { x: 10 + d, y: 8 }],
      },
    });
    const s = play(createEditor(), { type: 'loadShared', circuit: c });
    const ids = partItems(s, activeSpace(s)).map(it => it.id);
    const at = id => ids.indexOf(id);
    assert.ok(at('belt-W') > at('W'), `${d}: ${ids}`);
    assert.ok(at('belt-W') < at('M') && at('belt-W') < at('G'), `${d}: ${ids}`);
  }
});

const fanDef = (id = 'kF', flip = false) => makeDef({
  id, pins: [['p1', 'a', 'l']],
  parts: [['p1', 'motor', 0, 0], ['p2', 'battery', 0, 6, 0, { cells: 5 }], ['p3', 'motor', 0, -6]],
  wires: flip ? [['p2.p', 'p1.b'], ['p1.a', 'p2.n']] : [['p2.p', 'p1.a'], ['p1.b', 'p2.n']],
});
const view = c => {
  const s = play(createEditor(), { type: 'loadShared', circuit: makeCircuit(c) });
  const sp = activeSpace(s);
  return { sp, items: partItems(s, sp), out: chipOutputs(sp.circuit, sp.result, sp.damage) };
};
const belts = items => items.filter(it => it.id.startsWith('belt-'));

test('a chip with a running fan shows a spinning badge; a stopped one shows none', () => {
  const spinOf = flip => view({ parts: [['p5', 'chip', 30, 20, 0, { ref: 'kF' }]], chips: chipsOf(fanDef('kF', flip)) });
  const fwd = spinOf(false), rev = spinOf(true);
  assert.ok(fwd.out.get('p5').spin > 6);
  assert.ok(rev.out.get('p5').spin < -6);
  const html = v => v.items.find(it => it.id === 'p5').html;
  assert.match(html(fwd), /class="chip-fan".*class="fan spinning" style="animation-duration:[\d.]+s;animation-direction:normal"/);
  assert.match(html(rev), /animation-direction:reverse/);
  const def = fanDef();
  const still = { glow: 0, color: null, volume: 0, broken: [], spin: 0 };
  assert.doesNotMatch(drawChip(chipPart('p5', 'kF', 0, 0), def, 'cartoon', still), /chip-fan/);
  assert.doesNotMatch(drawChip(chipPart('p5', 'kF', 0, 0), def, 'cartoon'), /chip-fan/);
});

test('belts across a chip border go to the chip centre; belts inside one chip are not drawn', () => {
  const wheel = makeDef({ id: 'kW', pins: [['p2', 'a', 'l']], parts: [['p1', 'wheel', 1, 1], ['p2', 'resistor', 0, 5]] });
  const both = makeDef({ id: 'kB', pins: [['p2', 'a', 'l']], parts: [['p1', 'wheel', 0, 0], ['p2', 'motor', 0, 3]] });
  const ends = it => it.html.match(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/).slice(1).map(Number);
  // 中心线：卡通画法的带子偏 9
  const nearPt = (a, b) => assert.ok(Math.hypot(a[0] - b[0] * 40, a[1] - b[1] * 40) < 10, `${a} vs ${b}`);
  // 外面的风扇 (31, 18) 带动里面的转轮 (31, 21)
  let b = belts(view({ parts: [['p5', 'chip', 30, 20, 0, { ref: 'kW' }], ['p6', 'motor', 31, 18]], chips: chipsOf(wheel) }).items);
  assert.equal(b.length, 1);
  let e = ends(b[0]);
  nearPt(e.slice(0, 2), [31, 18]);
  nearPt(e.slice(2), [30, 20]);
  // 里面的风扇带动外面的转轮
  b = belts(view({ parts: [['p5', 'chip', 30, 20, 0, { ref: 'kF' }], ['p6', 'wheel', 33, 20]], chips: chipsOf(fanDef()) }).items);
  assert.equal(b.length, 1);
  e = ends(b[0]);
  nearPt(e.slice(0, 2), [30, 20]);
  nearPt(e.slice(2), [33, 20]);
  // 都在同一个模块里
  assert.equal(belts(view({ parts: [['p5', 'chip', 30, 20, 0, { ref: 'kB' }]], chips: chipsOf(both) }).items).length, 0);
});

test('chip view draws wheels first, then belts, with bound magnets on the rim', () => {
  const def = makeDef({
    id: 'kV', pins: [['p1', 'a', 'l']],
    parts: [['p1', 'motor', 0, 0], ['p2', 'magnet', 3, 0, 0, { wheel: 'p3', r: 2, ang: 90 }], ['p3', 'wheel', 3, 0]],
  });
  const svg = chipViewSvg(def, chipsOf(def), 'cartoon');
  const at = re => { const i = svg.search(re); assert.ok(i >= 0, `${re}`); return i; };
  assert.ok(at(/class="part wheel"/) < at(/class="belt"/));
  assert.ok(at(/class="belt"/) < at(/class="part motor"/));
  assert.match(svg, /<g class="part magnet" transform="translate\(120 80\) rotate\(0\)"/);
});
