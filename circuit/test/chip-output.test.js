import test from 'node:test';
import assert from 'node:assert/strict';
import { mixGlow, chipOutputs } from '../lib/chip-output.js';
import { settleCircuit } from '../lib/chips.js';
import { LED_COLORS } from '../lib/drawings.js';
import { createDamage } from '../lib/damage.js';
import { createRelays } from '../lib/relay.js';
import { createCaps } from '../lib/caps.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

test('mixGlow keeps following the current ratio past rated brightness', () => {
  // 红 1.5、绿 1：红绿按 1.5:1 混，绿通道是红通道的 2/3
  assert.equal(mixGlow([{ glow: 1.5, color: '#ff0000' }, { glow: 1, color: '#00ff00' }]).color, '#ffaa00');
  assert.equal(mixGlow([{ glow: 1, color: '#ff0000' }, { glow: 1.5, color: '#00ff00' }]).color, '#aaff00');
});

test('mixGlow adds colors and scales to the brightest channel', () => {
  assert.deepEqual(mixGlow([{ glow: 1, color: '#ff0000' }]), { glow: 1, color: '#ff0000' });
  assert.deepEqual(mixGlow([{ glow: 1, color: '#ff0000' }, { glow: 1, color: '#00ff00' }]), { glow: 1, color: '#ffff00' });
  assert.equal(mixGlow([{ glow: 0.5, color: '#ff0000' }, { glow: 1.5, color: '#0000ff' }]).glow, 1.5);
  assert.deepEqual(mixGlow([{ glow: 0, color: '#ff0000' }]), { glow: 0, color: null });
  assert.deepEqual(mixGlow([]), { glow: 0, color: null });
});

// 模块：引脚 1 → 电阻（ohms）→ LED → 引脚 2。
const ledDef = (id = 'kLed', color = 'red', ohms = 100) => makeDef({
  id, pins: [['p2', 'a', 'l'], ['p3', 'k', 'r']],
  parts: [['p2', 'resistor', -3, 0, 0, { ohms }], ['p3', 'led', 3, 0, 0, { color }]],
  wires: [['p2.b', 'p3.a']],
});
// 顶层：电池（cells 节）接模块实例；extra 是额外的零件行（不接线）。
const powered = (def, { inst = 'p9', cells = 2, extra = [], chips = chipsOf(def) } = {}) => makeCircuit({
  parts: [['p1', 'battery', 10, 10, 0, { cells }], [inst, 'chip', 30, 10, 0, { ref: def.id }], ...extra],
  wires: [['p1.p', `${inst}.1`, [[10, 6], [27, 6]]], [`${inst}.2`, 'p1.n', [[40, 10], [40, 20], [12, 20]]]],
  chips,
});
const run = c => {
  const s = settleCircuit(c, createDamage(), createRelays(), createCaps());
  return { out: chipOutputs(c, s.result, s.damage), s };
};

test('chipOutputs: lit red led inside a chip glows red', () => {
  const { out } = run(powered(ledDef()));
  const o = out.get('p9');
  assert.ok(o.glow > 0);
  assert.equal(o.color, mixGlow([{ glow: 1, color: LED_COLORS.red }]).color);
  assert.equal(o.volume, 0);
  assert.deepEqual(o.broken, []);
});

test('chipOutputs: nested chip counts toward the outermost instance', () => {
  const inner = ledDef('kIn', 'green');
  const outer = makeDef({ id: 'kOut', pins: [['p5', '1', 'l'], ['p5', '2', 'r']], parts: [['p5', 'chip', 0, 0, 0, { ref: 'kIn' }]] });
  const { out } = run(powered(outer, { chips: chipsOf(inner, outer) }));
  assert.deepEqual([...out.keys()], ['p9']);
  assert.ok(out.get('p9').glow > 0);
  assert.equal(out.get('p9').color, mixGlow([{ glow: 1, color: LED_COLORS.green }]).color);
});

test('chipOutputs: two instances of one def are independent', () => {
  const { out } = run(powered(ledDef(), { extra: [['p7', 'chip', 30, 30, 0, { ref: 'kLed' }]] }));
  assert.ok(out.get('p9').glow > 0);
  assert.equal(out.get('p7').glow, 0);
  assert.equal(out.get('p7').color, null);
});

test('chipOutputs: prefix match does not leak p10 into p1', () => {
  const def = ledDef();
  const c = makeCircuit({
    parts: [['p2', 'battery', 10, 10, 0, { cells: 2 }], ['p10', 'chip', 30, 10, 0, { ref: 'kLed' }], ['p1', 'chip', 30, 30, 0, { ref: 'kLed' }]],
    wires: [['p2.p', 'p10.1', [[10, 6], [27, 6]]], ['p10.2', 'p2.n', [[40, 10], [40, 20], [12, 20]]]],
    chips: chipsOf(def),
  });
  const { out } = run(c);
  assert.ok(out.get('p10').glow > 0);
  assert.equal(out.get('p1').glow, 0);
});

test('chipOutputs: buzzer volume and broken list', () => {
  const buzz = makeDef({ id: 'kBz', pins: [['p2', 'p', 'l'], ['p2', 'n', 'r']], parts: [['p2', 'buzzer', 0, 0]] });
  const loud = run(powered(buzz)).out.get('p9');
  assert.ok(loud.volume > 0);
  assert.equal(loud.glow, 0);
  // 4 节电池、10 Ω：LED 过流立刻烧坏
  const { out } = run(powered(ledDef('kLed', 'red', 10), { cells: 4 }));
  assert.deepEqual(out.get('p9').broken, ['p9/p3']);
  assert.equal(out.get('p9').glow, 0);
});

test('chipOutputs: failed solve gives no glow and no sound', () => {
  const c = powered(ledDef());
  const out = chipOutputs(c, { ok: false, parts: {} }, createDamage());
  assert.deepEqual(out.get('p9'), { glow: 0, color: null, volume: 0, spin: 0, broken: [] });
  assert.equal(chipOutputs(makeCircuit({ parts: [['p1', 'battery', 10, 10]] }), { ok: false, parts: {} }, createDamage()).size, 0);
});
