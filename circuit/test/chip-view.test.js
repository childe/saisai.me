import test from 'node:test';
import assert from 'node:assert/strict';
import { drawChip, chipViewSvg, chipMiniArt } from '../lib/chip-art.js';
import { CHIP_ICONS } from '../lib/chip-shape.js';
import { createEditor, reduce } from '../lib/editor.js';
import { addDefs, emptyLibrary } from '../lib/library.js';
import { paletteHtml, chipPanelHtml, packBoxHtml, buzzerVolumes } from '../view.js';
import { makeDef, makeCircuit, chipsOf, chipPart } from './chip-helpers.js';

const inner = () => makeDef({
  id: 'kInner', n: 1, icon: 2, color: 3,
  pins: [['p2', 'a', 'l'], ['p2', 'b', 'r']], parts: [['p2', 'resistor', 0, 0]],
});
const outer = () => makeDef({
  id: 'kOuter', n: 3, icon: 5, color: 1,
  pins: [['p1', '1', 'l'], ['p4', 'com', 'r'], ['p4', 'no', 't']],
  parts: [['p1', 'chip', -3, 0, 0, { ref: 'kInner' }], ['p4', 'relay', 3, 0]],
  wires: [['p1.2', 'p4.x']],
});
const count = (s, re) => (s.match(re) || []).length;

test('drawChip shows icon, number and pin labels', () => {
  const def = outer();
  const html = drawChip(chipPart('p9', 'kOuter', 0, 0), def, 'cartoon');
  assert.ok(html.includes('模块 3'));
  assert.ok(html.includes(CHIP_ICONS[5]));
  assert.equal(count(html, /class="pin-no"/g), def.pins.length);
  assert.equal(count(html, /class="term"/g), def.pins.length);
  assert.equal(drawChip(chipPart('p9', 'kOuter', 0, 0), def, 'symbol'), html);
  // 转了之后文字反向转回
  assert.match(drawChip(chipPart('p9', 'kOuter', 0, 0, 1), def, 'cartoon'), /rotate\(-90/);
  assert.ok(drawChip(chipPart('p9', 'kGone', 0, 0), undefined, 'cartoon').includes('missing'));
  assert.match(chipMiniArt(def), /^<svg viewBox=/);
});

test('chipViewSvg labels pins and links nested chips', () => {
  const chips = chipsOf(inner(), outer());
  const svg = chipViewSvg(outer(), chips, 'cartoon');
  assert.ok(svg.includes('data-peek="kInner"'));
  for (const k of [1, 2, 3]) assert.ok(svg.includes(`class="pin-no">${k}<`), `pin ${k}`);
  assert.ok(svg.includes('class="wire"'));
  assert.match(svg, /^<svg class="chip-view-svg" viewBox="[-\d. ]+">/);
});

const withChips = () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 30, 10, 0, { ref: 'kOuter' }]],
    wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p', [[40, 10], [40, 20]]]],
    chips: chipsOf(inner(), outer()),
  });
  return reduce(createEditor(), { type: 'loadShared', circuit: c });
};

test('peek stack pushes, pops and closes', () => {
  let s = withChips();
  s = reduce(s, { type: 'peekChip', ref: 'kOuter' });
  s = reduce(s, { type: 'peekChip', ref: 'kInner' });
  assert.deepEqual(s.peek, ['kOuter', 'kInner']);
  s = reduce(s, { type: 'peekBack' });
  assert.deepEqual(s.peek, ['kOuter']);
  s = reduce(s, { type: 'peekClose' });
  assert.deepEqual(s.peek, []);
  assert.equal(reduce(s, { type: 'peekChip', ref: 'kNope' }), s);
  assert.equal(reduce(s, { type: 'peekBack' }), s);
});

test('palette lists library chips only in free mode', () => {
  let s = createEditor();
  const html0 = paletteHtml(s, s.free);
  assert.ok(html0.includes('我的模块'));
  assert.ok(html0.includes('点顶栏的封装模块，把一块电路打包'));
  s = reduce(s, { type: 'setLibrary', library: addDefs(emptyLibrary(), chipsOf(inner(), outer()), 'kOuter') });
  const html = paletteHtml(s, s.free);
  assert.equal(count(html, /data-chip="/g), 1);
  assert.ok(html.includes('data-chip="kOuter"'));
  assert.ok(html.includes('data-chip-del="kOuter"'));
  assert.ok(html.includes('模块 3'));
  const t = reduce(s, { type: 'setMode', mode: 'task' });
  const th = paletteHtml(t, t.task);
  assert.ok(!th.includes('我的模块'));
  assert.ok(!th.includes('data-chip'));
});

test('chip panel offers peek, unpack, collect, rotate and delete', () => {
  const s = withChips();
  const p = s.free.circuit.parts.find(x => x.id === 'p9');
  const html = chipPanelHtml(s, p, outer());
  // 标题就是名字输入框：点一下直接改名，没有单独的改名按钮。
  assert.ok(html.includes('class="chip-title"'));
  assert.ok(html.includes('placeholder="模块 3"'));
  assert.ok(!html.includes('data-action="rename"'));
  for (const a of ['peek', 'unpack', 'collect', 'rotate', 'deletePart']) assert.ok(html.includes(`data-action="${a}"`), a);
  const s2 = reduce(s, { type: 'collectChip', id: 'p9' });
  assert.ok(!chipPanelHtml(s2, p, outer()).includes('data-action="collect"'));
});

test('pack box lists icons and colors', () => {
  const html = packBoxHtml({ rect: { x0: 0, y0: 0, x1: 1, y1: 1 }, n: 4 }, 2, 5);
  assert.ok(html.includes('模块 4'));
  assert.equal(count(html, /data-icon="/g), 12);
  assert.equal(count(html, /data-color="/g), 8);
  assert.ok(html.includes('data-pack="ok"'));
  assert.ok(html.includes('data-pack="cancel"'));
  assert.match(html, /data-icon="2"[^>]*class="[^"]*on|class="[^"]*on[^"]*"[^>]*data-icon="2"/);
});

test('chip panel title shows the current name and escapes it', () => {
  const s = withChips();
  const p = s.free.circuit.parts.find(x => x.id === 'p9');
  const html = chipPanelHtml(s, p, { ...outer(), name: '红<灯>' });
  assert.ok(html.includes('value="红&lt;灯&gt;"'));
});

test('drawChip draws glow, waves and burnt mark from outputs', () => {
  const def = outer(), p = chipPart('p9', 'kOuter', 0, 0);
  const plain = drawChip(p, def, 'cartoon');
  assert.equal(drawChip(p, def, 'cartoon', null), plain);
  assert.ok(!plain.includes('chip-glow') && !plain.includes('waves') && !plain.includes('chip-burnt'));
  const lit = drawChip(p, def, 'cartoon', { glow: 1, color: '#ffff00', volume: 0, broken: [] });
  assert.ok(lit.includes('class="chip-glow"') && lit.includes('#ffff00'));
  assert.ok(!lit.includes('class="waves"') && !lit.includes('chip-burnt'));
  const loud = drawChip(p, def, 'cartoon', { glow: 0, color: null, volume: 0.5, broken: ['p9/p4'] });
  assert.ok(loud.includes('class="waves"') && loud.includes('chip-burnt') && !loud.includes('chip-glow'));
});

test('buzzerVolumes includes buzzers inside chips', () => {
  const bz = makeDef({ id: 'kBz', pins: [['p2', 'a', 'l'], ['p3', 'n', 'r']], parts: [['p2', 'resistor', -3, 0, 0, { ohms: 10 }], ['p3', 'buzzer', 3, 0, 0, { sound: 'bird' }]], wires: [['p2.b', 'p3.p']] });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10, 0, { cells: 2 }], ['p9', 'chip', 30, 10, 0, { ref: 'kBz' }]],
    wires: [['p1.p', 'p9.1', [[10, 6], [27, 6]]], ['p9.2', 'p1.n', [[40, 10], [40, 20], [12, 20]]]],
    chips: chipsOf(bz),
  });
  const s = reduce(createEditor(), { type: 'loadShared', circuit: c });
  assert.ok(buzzerVolumes(s).bird?.volume > 0);
});

test('chipPanelHtml offers 换新 when parts inside are burnt', () => {
  const s = withChips();
  const part = chipPart('p9', 'kOuter', 30, 10);
  const two = chipPanelHtml(s, part, outer(), 2);
  assert.ok(two.includes('里面坏了 2 个零件'));
  assert.ok(two.includes('data-action="repairChip"') && two.includes('换新'));
  const none = chipPanelHtml(s, part, outer(), 0);
  assert.ok(!none.includes('repairChip') && !none.includes('坏了'));
  assert.equal(chipPanelHtml(s, part, outer()), none);
});

test('chip glow sits under the pin leads and the burnt mark keeps pin numbers clear', () => {
  // 上边 3 个引脚、左边 3 个引脚：左上角最挤
  const def = makeDef({
    id: 'kCorner', pins: [['p1', 'a', 't'], ['p2', 'a', 't'], ['p3', 'a', 't'], ['p1', 'b', 'l'], ['p2', 'b', 'l'], ['p3', 'b', 'l']],
    parts: [['p1', 'resistor', -3, 0], ['p2', 'resistor', 0, 0], ['p3', 'resistor', 3, 0]],
  });
  const html = drawChip(chipPart('p9', 'kCorner', 0, 0), def, 'cartoon', { glow: 1, color: '#ff0000', volume: 0, broken: ['p9/p1'] });
  assert.ok(html.indexOf('class="chip-glow"') < html.indexOf('<line'), 'glow drawn before pin leads');
  const [, cx, cy, r] = html.match(/class="chip-burnt"><circle cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/).map(Number);
  for (const m of html.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" text-anchor="middle" class="pin-no"/g)) {
    const d = Math.hypot(Number(m[1]) - cx, Number(m[2]) - 5 - cy);
    assert.ok(d > r + 6, `pin number at ${m[1]},${m[2]} too close to burnt mark (${d.toFixed(1)})`);
  }
});
