import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditor, reduce, activeSpace } from '../lib/editor.js';
import { settleCircuit } from '../lib/chips.js';
import { chipOutputs } from '../lib/chip-output.js';
import { emptyLibrary, visibleChips, addDefs, removeChip, libraryDefs } from '../lib/library.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

const play = (s, ...as) => as.reduce(reduce, s);
const free = s => activeSpace(s);
const load = c => reduce(createEditor(), { type: 'loadShared', circuit: c });
const ticks = (s, n, dt = 0.05) => {
  for (let i = 0; i < n; i++) s = reduce(s, { type: 'tick', dt });
  return s;
};
const packBox = (s, rect, id, extra = {}) => play(s, { type: 'startBox' }, { type: 'boxDrawn', rect }, { type: 'pack', id, icon: 1, color: 2, ...extra });
const instOf = s => free(s).circuit.parts.filter(p => p.type === 'chip').at(-1)?.id;

// 电池—开关—两个电阻串联；两个电阻在框 [17,7]–[33,13] 里。
const series = () => makeCircuit({
  parts: [['p1', 'battery', 10, 20], ['p2', 'resistor', 20, 10], ['p3', 'resistor', 30, 10], ['p4', 'switch', 10, 30, 0, { closed: true }]],
  wires: [['p1.p', 'p2.a', [[18, 20]]], ['p2.b', 'p3.a'], ['p3.b', 'p4.b', [[34, 10], [34, 30]]], ['p4.a', 'p1.n', [[6, 30], [6, 24], [12, 24]]]],
});
const BOX = { x0: 17, y0: 7, x1: 33, y1: 13 };

test('library pure functions', () => {
  const a = makeDef({ id: 'kA', n: 1, pins: [], parts: [['p1', 'chip', 0, 0, 0, { ref: 'kB' }]] });
  const b = makeDef({ id: 'kB', n: 5, pins: [], parts: [['p1', 'resistor', 0, 0]] });
  let lib = addDefs(emptyLibrary(), { kA: a, kB: b }, 'kA');
  assert.deepEqual(visibleChips(lib).map(d => d.id), ['kA']);
  assert.deepEqual(lib.hidden, ['kB']);
  assert.equal(lib.next, 6);
  lib = addDefs(lib, { kB: b }, 'kB');
  assert.deepEqual(visibleChips(lib).map(d => d.id), ['kA', 'kB']);
  assert.deepEqual(lib.hidden, []);
  lib = removeChip(lib, 'kB');
  assert.deepEqual(visibleChips(lib).map(d => d.id), ['kA']);
  assert.ok(libraryDefs(lib).kB, 'still needed by kA');
  lib = removeChip(lib, 'kA');
  assert.deepEqual(lib.chips, []);
  assert.equal(lib.next, 6);
});

test('pack then undo restores the circuit', () => {
  const s0 = load(series());
  const before = free(s0).circuit;
  const s = packBox(s0, BOX, 'kT');
  assert.equal(free(s).circuit.parts.filter(p => p.type === 'chip').length, 1);
  assert.equal(visibleChips(s.library).length, 1);
  assert.equal(s.library.next, 2);
  assert.equal(s.boxing, false);
  assert.equal(s.packDraft, null);
  assert.deepEqual(s.selection, { kind: 'part', id: instOf(s) });
  const def = s.library.chips[0];
  assert.deepEqual([def.n, def.icon, def.color], [1, 1, 2]);
  const u = reduce(s, { type: 'undo' });
  assert.deepEqual(free(u).circuit.parts, before.parts);
  assert.deepEqual(free(u).circuit.wires, before.wires);
});

// 电容充电、继电器自锁、保险丝短路熔断；开关在框外。
const stateful = () => makeCircuit({
  parts: [
    ['p1', 'battery', 10, 30, 0, { cells: 2 }], ['p2', 'switch', 10, 40],
    ['p3', 'resistor', 20, 10, 0, { ohms: 10 }], ['p4', 'capacitor', 28, 10],
    ['p5', 'relay', 24, 16], ['p6', 'fuse', 36, 20, 0, { rating: 0.5 }],
  ],
  wires: [
    ['p1.p', 'p3.a'], ['p3.b', 'p4.a'], ['p4.b', 'p1.n'],
    ['p1.p', 'p2.a'], ['p2.b', 'p5.x'], ['p5.y', 'p1.n'], ['p1.p', 'p5.com'], ['p5.no', 'p5.x'],
    ['p1.p', 'p6.a'], ['p6.b', 'p1.n'],
  ],
});
const SBOX = { x0: 18, y0: 8, x1: 42, y1: 22 };

const warm = () => {
  let s = load(stateful());
  s = reduce(s, { type: 'toggle', id: 'p2' });
  s = ticks(s, 4, 0.05);
  s = reduce(s, { type: 'toggle', id: 'p2' });
  s = ticks(s, 60, 0.05);
  return s;
};

test('state survives pack, unpack, undo, undo', () => {
  let s = warm();
  const v0 = free(s).caps.v.p4;
  assert.ok(v0 > 1, `cap ${v0}`);
  assert.equal(free(s).relays.on.p5, true);
  assert.equal(free(s).damage.broken.p6, true);
  const check = pre => {
    const sp = free(s);
    assert.ok(Math.abs(sp.caps.v[`${pre}p4`] - v0) < 1e-6, `cap at ${pre}`);
    assert.equal(sp.relays.on[`${pre}p5`], true, `relay at ${pre}`);
    assert.equal(sp.damage.broken[`${pre}p6`], true, `fuse at ${pre}`);
  };
  s = packBox(s, SBOX, 'kS');
  const inst = instOf(s);
  assert.ok(inst);
  check(`${inst}/`);
  s = reduce(s, { type: 'unpack', id: inst });
  assert.equal(instOf(s), undefined);
  check('');
  s = reduce(s, { type: 'undo' });
  assert.equal(instOf(s), inst);
  check(`${inst}/`);
  s = reduce(s, { type: 'undo' });
  assert.equal(instOf(s), undefined);
  check('');
});

const centered = () => makeDef({
  id: 'kS', pins: [['p2', 'a', 'l'], ['p2', 'b', 'r']], parts: [['p2', 'resistor', 0, 0]],
});

test('unpack and undo keep a centered single-resistor chip equivalent', () => {
  const c = makeCircuit({
    parts: [['p1', 'battery', 19, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kS' }]],
    wires: [['p9.2', 'p1.p', [[25, 14], [17, 14]]]],
    chips: chipsOf(centered()),
  });
  let s = load(c);
  const before = free(s).circuit;
  const i0 = free(s).result.parts['p9/p2'].i;
  assert.ok(Math.abs(i0) > 1e-3);
  s = reduce(s, { type: 'unpack', id: 'p9' });
  assert.equal(s.notice, null);
  assert.ok(Math.abs(free(s).result.parts.p2.i - i0) < 1e-9);
  s = reduce(s, { type: 'undo' });
  const after = free(s).circuit;
  assert.deepEqual([after.parts, after.wires, after.chips], [before.parts, before.wires, before.chips]);
  assert.ok(Math.abs(free(s).result.parts['p9/p2'].i - i0) < 1e-9);
});

test('unpack and undo keep a pin-junction circuit running', () => {
  const def = makeDef({
    id: 'kC', pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
    parts: [['p2', 'resistor', -3, 0, 0, { ohms: 10 }], ['p3', 'capacitor', 3, 0]], wires: [['p2.b', 'p3.a']],
  });
  // 电池 n 端 (21,10) 只靠同一格点连着引脚 1。
  const c = makeCircuit({
    parts: [['p1', 'battery', 19, 10], ['p9', 'chip', 23, 10, 0, { ref: 'kC' }]],
    wires: [['p9.2', 'p1.p', [[25, 14], [17, 14]]]],
    chips: chipsOf(def),
  });
  let s = ticks(load(c), 20);
  const sp0 = free(s);
  const v0 = sp0.caps.v['p9/p3'];
  assert.ok(Math.abs(v0) > 0.1, `cap ${v0}`);
  const ref = settleCircuit(sp0.circuit, sp0.damage, sp0.relays, sp0.caps).result.parts['p9/p2'].i;
  const before = sp0.circuit;
  s = reduce(s, { type: 'unpack', id: 'p9' });
  assert.equal(s.notice, null);
  assert.ok(Math.abs(free(s).caps.v.p3 - v0) < 1e-6);
  assert.ok(Math.abs(free(s).result.parts.p2.i - ref) < 1e-9);
  s = reduce(s, { type: 'undo' });
  const after = free(s).circuit;
  assert.deepEqual([after.parts, after.wires, after.chips], [before.parts, before.wires, before.chips]);
  assert.ok(Math.abs(free(s).caps.v['p9/p3'] - v0) < 1e-6);
});

test('placed chips start from the initial state', () => {
  let s = packBox(warm(), SBOX, 'kS');
  s = reduce(s, { type: 'placeChip', ref: 'kS', x: 60, y: 40 });
  const inst = s.selection.id;
  assert.equal(free(s).circuit.parts.find(p => p.id === inst).type, 'chip');
  const own = rec => Object.keys(rec).filter(k => k.startsWith(`${inst}/`));
  assert.deepEqual(own(free(s).caps.v), []);
  assert.deepEqual(own(free(s).relays.on), []);
  assert.deepEqual(own(free(s).damage.broken), []);
});

test('failed box keeps boxing and shows a notice', () => {
  let s = play(load(series()), { type: 'startBox' }, { type: 'boxDrawn', rect: { x0: 5, y0: 25, x1: 15, y1: 35 } });
  assert.equal(s.boxing, true);
  assert.equal(s.notice.text, '把开关移到框外');
  const seq = s.notice.seq;
  s = reduce(s, { type: 'boxDrawn', rect: { x0: 5, y0: 25, x1: 15, y1: 35 } });
  assert.ok(s.notice.seq > seq);
  s = reduce(s, { type: 'cancelBox' });
  assert.equal(s.boxing, false);
});

test('chip numbers increase and never repeat', () => {
  let s = packBox(load(series()), BOX, 'kA');
  assert.equal(s.library.chips.at(-1).n, 1);
  s = packBox(reduce(s, { type: 'undo' }), BOX, 'kB');
  assert.equal(s.library.chips.at(-1).n, 2);
  s = reduce(s, { type: 'deleteLibraryChip', id: 'kA' });
  assert.deepEqual(visibleChips(s.library).map(d => d.id), ['kB']);
  s = packBox(reduce(s, { type: 'undo' }), BOX, 'kC');
  assert.equal(s.library.chips.at(-1).n, 3);
});

test('deleting from library keeps placed chips working', () => {
  let s = packBox(load(series()), BOX, 'kA');
  const inst = instOf(s);
  s = reduce(s, { type: 'deleteLibraryChip', id: 'kA' });
  assert.equal(s.library.chips.length, 0);
  assert.ok(Math.abs(free(s).result.parts[`${inst}/p2`].i) > 1e-3);
  s = reduce(s, { type: 'toggle', id: 'p4' });
  assert.ok(Math.abs(free(s).result.parts[`${inst}/p2`].i) < 1e-6);
  s = reduce(s, { type: 'toggle', id: 'p4' });
  assert.ok(Math.abs(free(s).result.parts[`${inst}/p2`].i) > 1e-3);
  s = play(s, { type: 'undo' }, { type: 'undo' });
  assert.ok(Math.abs(free(s).result.parts[`${inst}/p2`].i) > 1e-3);
  s = reduce(s, { type: 'undo' });
  assert.equal(instOf(s), undefined);
});

// 7 层、每层 10 个下一层实例：展开后 10^6 个零件。
const hugeDefs = () => {
  const defs = [makeDef({ id: 'k1', pins: [['p1', 'a', 'l']], parts: [['p1', 'resistor', 0, 0]] })];
  for (let j = 2; j <= 7; j++) {
    defs.push(makeDef({
      id: `k${j}`, n: j, pins: [['p1', '1', 'l']],
      parts: Array.from({ length: 10 }, (_, i) => [`p${i + 1}`, 'chip', 0, i * 6, 0, { ref: `k${j - 1}` }]),
    }));
  }
  return chipsOf(...defs);
};

test('budget is checked on pack, place and collect', () => {
  const t0 = Date.now();
  const chips = hugeDefs();
  // 放：库里有大芯片
  let s = reduce(createEditor(), { type: 'setLibrary', library: addDefs(emptyLibrary(), chips, 'k7') });
  const n0 = free(s).circuit.parts.length;
  s = reduce(s, { type: 'placeChip', ref: 'k7', x: 40, y: 20 });
  assert.equal(s.notice.text, '模块太大了');
  assert.equal(free(s).circuit.parts.length, n0);
  // 收：作品里有这种实例（直接塞进空间，不求解）
  const big = makeCircuit({
    parts: [['p1', 'chip', 30, 20, 0, { ref: 'k7' }], ['p2', 'chip', 40, 20, 0, { ref: 'k7' }], ['p3', 'resistor', 35, 30]],
    wires: [['p1.1', 'p3.a', [[20, 30]]], ['p2.1', 'p3.b', [[30, 26], [37, 26]]]],
    chips,
  });
  const base = createEditor();
  s = { ...base, free: { ...base.free, circuit: big, history: [] } };
  const lib = s.library;
  s = reduce(s, { type: 'collectChip', id: 'p1' });
  assert.equal(s.notice.text, '模块太大了');
  assert.equal(s.library, lib);
  // 打包：框住两个大芯片
  s = play(s, { type: 'startBox' }, { type: 'boxDrawn', rect: { x0: 25, y0: 15, x1: 45, y1: 25 } });
  assert.equal(s.notice.text, '模块太大了');
  assert.equal(s.packDraft, null);
  assert.ok(Date.now() - t0 < 1000, `took ${Date.now() - t0} ms`);
});

test('chip actions are ignored in task mode', () => {
  const s = reduce(createEditor(), { type: 'setMode', mode: 'task' });
  assert.equal(reduce(s, { type: 'startBox' }), s);
  assert.equal(reduce(s, { type: 'placeChip', ref: 'kA', x: 10, y: 10 }), s);
  assert.equal(reduce(s, { type: 'boxDrawn', rect: BOX }), s);
});

test('togglePin: picked pins are added to the draft and used by pack', () => {
  let s = play(load(series()), { type: 'startBox' }, { type: 'boxDrawn', rect: BOX });
  assert.deepEqual(s.packDraft.extra, []);
  s = reduce(s, { type: 'togglePin', part: 'p2', term: 'b' });
  assert.deepEqual(s.packDraft.extra, [{ part: 'p2', term: 'b' }]);
  // 自动引脚、框外零件不能点选
  assert.equal(reduce(s, { type: 'togglePin', part: 'p2', term: 'a' }), s);
  assert.equal(reduce(s, { type: 'togglePin', part: 'p1', term: 'p' }), s);
  // 再点一下取消，再点回来
  const off = reduce(s, { type: 'togglePin', part: 'p2', term: 'b' });
  assert.deepEqual(off.packDraft.extra, []);
  s = reduce(s, { type: 'pack', id: 'kT', icon: 0, color: 0 });
  const def = free(s).circuit.chips.kT;
  assert.equal(def.pins.length, 3);
  assert.ok(def.pins.some(p => p.part === 'p2' && p.term === 'b'));
});

test('togglePin: ignored without a draft', () => {
  const s = load(series());
  assert.equal(reduce(s, { type: 'togglePin', part: 'p2', term: 'b' }), s);
});

test('boxDrawn: free terminals start as picked pins', () => {
  const c = makeCircuit({ parts: [['p1', 'resistor', 20, 10], ['p2', 'resistor', 30, 10]], wires: [['p1.b', 'p2.a']] });
  const s = play(load(c), { type: 'startBox' }, { type: 'boxDrawn', rect: { x0: 17, y0: 7, x1: 33, y1: 13 } });
  assert.deepEqual(s.packDraft.extra, [{ part: 'p1', term: 'a' }, { part: 'p2', term: 'b' }]);
  // 默认选中的也能点掉
  const off = reduce(s, { type: 'togglePin', part: 'p1', term: 'a' });
  assert.deepEqual(off.packDraft.extra, [{ part: 'p2', term: 'b' }]);
});

test('pack with a name, then rename the chip everywhere', () => {
  let s = packBox(load(series()), BOX, 'kN', { name: '  我的灯  ' });
  assert.equal(free(s).circuit.chips.kN.name, '我的灯');
  assert.equal(libraryDefs(s.library).kN.name, '我的灯');
  s = reduce(s, { type: 'renameChip', id: 'kN', name: '新名字' });
  assert.equal(free(s).circuit.chips.kN.name, '新名字');
  assert.equal(libraryDefs(s.library).kN.name, '新名字');
  // 撤销回到旧名字
  const u = reduce(s, { type: 'undo' });
  assert.equal(free(u).circuit.chips.kN.name, '我的灯');
  // 名字没变、芯片不存在：不动
  assert.equal(reduce(s, { type: 'renameChip', id: 'kN', name: '新名字' }), s);
  assert.equal(reduce(s, { type: 'renameChip', id: 'kZ', name: 'x' }), s);
});

test('repairChip replaces burnt parts inside a chip without touching history', () => {
  // 模块：引脚 1 → 47 Ω → LED → 引脚 2；4 节电池过流烧坏，2 节约 21 mA 正好亮。
  const led = makeDef({
    id: 'kLed', pins: [['p2', 'a', 'l'], ['p3', 'k', 'r']],
    parts: [['p2', 'resistor', -3, 0, 0, { ohms: 47 }], ['p3', 'led', 3, 0]], wires: [['p2.b', 'p3.a']],
  });
  let s = load(makeCircuit({
    parts: [['p1', 'battery', 10, 10, 0, { cells: 4 }], ['p9', 'chip', 30, 10, 0, { ref: 'kLed' }]],
    wires: [['p1.p', 'p9.1', [[10, 6], [27, 6]]], ['p9.2', 'p1.n', [[40, 10], [40, 20], [12, 20]]]],
    chips: chipsOf(led),
  }));
  const outOf = st => chipOutputs(free(st).circuit, free(st).result, free(st).damage).get('p9');
  assert.deepEqual(outOf(s).broken, ['p9/p3']);
  s = reduce(s, { type: 'setParam', id: 'p1', key: 'cells', value: 2 });
  assert.deepEqual(outOf(s).broken, ['p9/p3'], 'still burnt until replaced');
  const before = free(s).history.length;
  s = reduce(s, { type: 'repairChip', id: 'p9' });
  assert.deepEqual(outOf(s).broken, []);
  assert.ok(outOf(s).glow > 0);
  assert.equal(free(s).history.length, before);
  assert.equal(reduce(s, { type: 'repairChip', id: 'p9' }), s, 'nothing to replace');
});
