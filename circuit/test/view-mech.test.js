import test from 'node:test';
import assert from 'node:assert/strict';
import { partPanelHtml, miniBox, partItems } from '../view.js';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { tachometerPreset } from '../lib/tachometer.js';
import { build } from './helpers.js';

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
