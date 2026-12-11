import test from 'node:test';
import assert from 'node:assert/strict';
import { drawChip, chipViewSvg, chipMiniArt } from '../lib/chip-art.js';
import { CHIP_ICONS } from '../lib/chip-shape.js';
import { createEditor, reduce } from '../lib/editor.js';
import { addDefs, emptyLibrary } from '../lib/library.js';
import { paletteHtml, chipPanelHtml, packBoxHtml } from '../view.js';
import { makeDef, makeCircuit, chipsOf, chipPart } from './chip-helpers.js';
import { BUILTIN_CHIPS, BUILTIN_ORDER } from '../lib/builtin-chips.js';
import { GRID, terminalPoint, rotatePoint } from '../lib/geometry.js';
import { relayLabelSpots } from '../lib/drawings.js';
import { partInfo } from '../lib/chip-shape.js';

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
  assert.ok(html0.includes('点顶栏的做模块，把一块电路打包'));
  s = reduce(s, { type: 'setLibrary', library: addDefs(emptyLibrary(), chipsOf(inner(), outer()), 'kOuter') });
  const html = paletteHtml(s, s.free);
  assert.equal(count(html, /data-chip="/g), BUILTIN_ORDER.length + 1);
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

test('builtin pins are drawn with their labels, player chips keep numbers', () => {
  const def = BUILTIN_CHIPS.bLatch;
  const svg = drawChip({ id: 'x', type: 'chip', x: 0, y: 0, rot: 0, params: { ref: def.id } }, def, 'cartoon');
  for (const l of ['设', '复', '出', '−']) assert.ok(svg.includes(`>${l}</text>`), l);
  const view = chipViewSvg(def, BUILTIN_CHIPS, 'cartoon');
  for (const l of ['设', '复', '出']) assert.ok(view.includes(`>${l}</text>`), l);
  assert.ok(drawChip({ id: 'y', type: 'chip', x: 0, y: 0, rot: 0, params: { ref: 'kOuter' } }, outer(), 'cartoon').includes('>1</text>'));
});

test('palette shows builtins above my chips in free mode only, without delete buttons', () => {
  const s = createEditor();
  const html = paletteHtml(s, s.free);
  assert.ok(html.indexOf('自带模块') < html.indexOf('我的模块'));
  for (const id of BUILTIN_ORDER) assert.ok(html.includes(`data-chip="${id}"`), id);
  assert.ok(!html.includes('data-chip-del="b'));
  assert.ok(html.includes('计数器（0–9）'));
  const t = reduce(s, { type: 'setMode', mode: 'task' });
  assert.ok(!paletteHtml(t, t.task).includes('自带模块'));
});

test('builtin panel: fixed title and note, no rename input, no collect', () => {
  let s = reduce(createEditor(), { type: 'placeChip', ref: 'bCounter', x: 42, y: 27 });
  const p = s.free.circuit.parts.at(-1);
  const html = chipPanelHtml(s, p, BUILTIN_CHIPS.bCounter);
  assert.ok(!html.includes('class="chip-title"'));
  assert.ok(html.includes('计数器（0–9）'));
  assert.ok(html.includes('接 4 节电池。别和灯共用电池，灯会烧'));
  assert.ok(!html.includes('data-action="collect"'));
  for (const a of ['peek', 'unpack', 'rotate', 'deletePart']) assert.ok(html.includes(`data-action="${a}"`), a);
});

test('builtin pin tags sit clear of every terminal, relay label and each other, with a lead to their own pin', () => {
  for (const ref of BUILTIN_ORDER) {
    const def = BUILTIN_CHIPS[ref];
    const svg = chipViewSvg(def, BUILTIN_CHIPS, 'cartoon');
    const tags = [...svg.matchAll(/<g class="pin-tag">(.*?)<\/g>/g)].map(m => m[1]);
    assert.equal(tags.length, def.pins.length, ref);
    const num = (s, a) => Number(s.match(new RegExp(`${a}="([-\\d.]+)"`))[1]);
    const rects = tags.map(t => {
      const r = t.match(/<rect [^>]*>/)[0];
      return { x0: num(r, 'x'), y0: num(r, 'y'), x1: num(r, 'x') + num(r, 'width'), y1: num(r, 'y') + num(r, 'height') };
    });
    const terms = def.circuit.parts.flatMap(p => partInfo(p, BUILTIN_CHIPS).terms.map(t => terminalPoint(p, t, BUILTIN_CHIPS).map(v => v * GRID)));
    const words = def.circuit.parts.filter(p => p.type === 'relay').flatMap(p => relayLabelSpots(p.rot).map(s => {
      const [lx, ly] = rotatePoint(s, p.rot);
      return [p.x * GRID + lx, p.y * GRID + ly];
    }));
    rects.forEach((r, i) => {
      const label = `${ref} ${def.labels[i]}`;
      for (const [x, y] of words) assert.ok(x + 15 <= r.x0 || r.x1 <= x - 15 || y + 8 <= r.y0 || r.y1 <= y - 8, `${label} 的牌子压在常开/常闭字上`);
      for (const [x, y] of terms) assert.ok(!(x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1), `${label} 的牌子压在接线点 ${x},${y} 上`);
      rects.forEach((q, j) => {
        if (j > i) assert.ok(r.x1 <= q.x0 || q.x1 <= r.x0 || r.y1 <= q.y0 || q.y1 <= r.y0, `${label} 和 ${def.labels[j]} 的牌子重叠`);
      });
      const pin = def.pins[i];
      const [px, py] = terminalPoint(def.circuit.parts.find(p => p.id === pin.part), pin.term, BUILTIN_CHIPS).map(v => v * GRID);
      const line = tags[i].match(/<line [^>]*>/)?.[0];
      assert.ok(line && num(line, 'x1') === px && num(line, 'y1') === py, `${label} 没有指向自己接点的引线`);
    });
  }
});
