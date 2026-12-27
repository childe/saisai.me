import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS } from '../lib/tasks.js';
import { createEditor, reduce } from '../lib/editor.js';
import { settleCircuit, tickCircuit, chipBudget } from '../lib/chips.js';
import { createDamage } from '../lib/damage.js';
import { chipOutputs } from '../lib/chip-output.js';
import { presetCircuit, addPresetChip } from '../lib/task-kit.js';
import { addWire, setParam } from '../lib/circuit.js';

const T = id => TASKS.find(t => t.id === id);
const IDS = [56, 57, 58, 59, 60, 61];
const play = (s, ...as) => as.reduce(reduce, s);
const open = id => play(createEditor(), { type: 'setMode', mode: 'task' }, { type: 'chooseTask', index: TASKS.indexOf(T(id)) });
const pickAll = (s, keys) => play(s, ...keys.map((key, slot) => ({ type: 'guessPick', slot, key })));
const submit = s => reduce(s, { type: 'guessSubmit' });
const chips = s => s.task.circuit.parts.filter(p => p.type === 'chip');

// 小朋友能看到的现象：灯的亮度分档、模块发的光、出的声、电压表读数。
const level = p => (p < 0.045 ? '灭' : p < 0.5 ? '暗' : p < 1.8 ? '亮' : '烧');
function observe(ws, lamp, meter) {
  const o = chipOutputs(ws.circuit, ws.result, ws.damage).get('X');
  return [ws.damage.broken[lamp] ? '烧' : level(ws.result.parts[lamp]?.p ?? 0), o.glow > 0 ? o.color : '', o.volume > 0 ? '响' : '',
    meter ? Math.round(Math.abs(ws.result.parts[meter].v) * 2) / 2 : ''].join('/');
}

// 用一关的工具把一个模块测一遍，返回全部现象。
function symptoms(task, key) {
  const m = task.modules[key];
  const four = m.pins.length === 4;
  const tools = task.palette;
  const out = [];
  const flips = four || !tools.battery ? [false] : [false, true];
  for (const flip of flips) for (const magnet of tools.magnet ? [false, true] : [false]) {
    let c = presetCircuit([
      ['L', 'lamp', 30, 30],
      ...(tools.battery ? [['B', 'battery', 10, 30, { cells: 2 }]] : []),
      ...(tools.voltmeter ? [['V', 'voltmeter', 30, 40]] : []),
      ...(tools.button ? [['S', 'button', 50, 30]] : []),
      ...(magnet ? [['M', 'magnet', 30, 9]] : []),
    ], []);
    const id = type => c.parts.find(p => p.type === type)?.id;
    const L = id('lamp'), B = id('battery'), V = id('voltmeter'), S = id('button');
    c = addPresetChip(c, m.def('X'), 30, 8);
    const old = c.parts.at(-1).id;
    c = { ...c, parts: c.parts.map(p => (p.id === old ? { ...p, id: 'X' } : p)) };
    const w = (a, b) => { c = addWire(c, { part: a[0], term: a[1] }, { part: b[0], term: b[1] }).circuit; };
    if (four) {
      w([B, 'p'], ['X', '3']); w(['X', '4'], [L, 'a']); w([L, 'b'], [B, 'n']);
      w([B, 'p'], [S, 'a']); w([S, 'b'], ['X', '1']); w(['X', '2'], [B, 'n']);
    } else if (B) {
      w([B, 'p'], [L, 'a']); w([L, 'b'], ['X', flip ? '2' : '1']); w(['X', flip ? '1' : '2'], [B, 'n']);
    } else {
      w(['X', '1'], [L, 'a']); w(['X', '2'], [L, 'b']);
      w([V, 'p'], ['X', '1']); w([V, 'n'], ['X', '2']);
    }
    let ws = settleCircuit(c, createDamage());
    const wait = secs => { for (let t = 0; t < secs; t += 1 / 30) ws = tickCircuit(ws, 1 / 30); };
    const look = () => { assert.ok(ws.result.ok); out.push(observe(ws, L, V)); };
    look();
    for (const pressed of S ? [true, false] : [null]) {
      if (pressed !== null) ws = settleCircuit(setParam(ws.circuit, S, 'pressed', pressed), ws.damage, ws.relays, ws.caps, ws.mech);
      wait(pressed === null ? 10 : 1);
      look();
    }
  }
  return out.join(' ');
}

test('any two candidates behave differently with the tools of that level', () => {
  for (const id of IDS) {
    const t = T(id);
    const seen = new Map();
    for (const { key } of t.guess.options) {
      const s = symptoms(t, key);
      assert.ok(!seen.has(s), `${id}: ${key} 和 ${seen.get(s)} 测不出区别（${s}）`);
      seen.set(s, key);
    }
    assert.equal(seen.size, 4);
  }
});

test('modules look alike, the star always shows up, and every order can come up', () => {
  for (const id of IDS) {
    const t = T(id);
    assert.equal(t.variants.length, 18);
    assert.equal(new Set(t.variants.map(String)).size, 18);
    for (const v of t.variants) {
      assert.ok(v.includes(t.star));
      assert.equal(new Set(v).size, 3);
      const c = t.preset(v);
      const defs = c.parts.filter(p => p.type === 'chip').map(p => c.chips[p.params.ref]);
      assert.deepEqual(defs.map(d => d.name), ['A', 'B', 'C']);
      assert.equal(new Set(defs.map(d => JSON.stringify([d.icon, d.color, d.pins.map(p => p.side)]))).size, 1);
      assert.ok(chipBudget(c).ok);
    }
  }
});

test('all right passes', () => {
  for (const id of IDS) {
    const s = open(id);
    assert.equal(s.task.passed, false);
    assert.ok(submit(pickAll(s, s.task.variant)).task.passed, `${id}`);
  }
});

test('any wrong answer fails, says how many, and swaps the question', () => {
  for (const id of IDS) {
    const s0 = open(id);
    for (const guess of T(id).variants) {
      const wrong = guess.filter((k, i) => k !== s0.task.variant[i]).length;
      if (!wrong) continue;
      const s = submit(pickAll(s0, guess));
      assert.equal(s.task.passed, false);
      assert.notEqual(s.task.variantIndex, s0.task.variantIndex);
      assert.deepEqual(s.task.progress.picks, [null, null, null]);
      assert.match(s.task.hint, new RegExp(`${wrong} 个`));
      assert.equal(s.task.history.length, 0);
    }
  }
});

test('the wrong-count hint survives ticking and goes away on the next pick', () => {
  const s0 = open(59);
  const v = s0.task.variant;
  let s = submit(pickAll(s0, [v[1], v[0], v[2]]));
  s = play(s, { type: 'place', partType: 'battery', x: 10, y: 30 }, { type: 'tick', dt: 0.1 }, { type: 'tick', dt: 0.1 });
  assert.match(s.task.hint, /2 个/);
  assert.equal(reduce(s, { type: 'guessPick', slot: 0, key: 'cap' }).task.hint, null);
});

test('cannot submit until all three are picked; junk picks are ignored', () => {
  const s = open(56);
  const v = s.task.variant;
  assert.equal(submit(s), s);
  const two = pickAll(s, v.slice(0, 2));
  assert.equal(submit(two), two);
  for (const a of [{ slot: 3, key: v[0] }, { slot: -1, key: v[0] }, { slot: 0, key: 'nope' }, { slot: 0, key: 'constructor' }]) {
    assert.equal(reduce(s, { type: 'guessPick', ...a }), s);
  }
  const other = reduce(createEditor(), { type: 'setMode', mode: 'task' });
  assert.equal(submit(other), other);
  assert.equal(reduce(other, { type: 'guessPick', slot: 0, key: v[0] }), other);
});

test('modules stay shut until solved, and shut again after a restart', () => {
  let s = open(60);
  const ref = () => chips(s)[0].params.ref;
  assert.equal(reduce(s, { type: 'peekChip', ref: ref() }), s);
  s = submit(pickAll(s, s.task.variant));
  s = reduce(s, { type: 'peekChip', ref: ref() });
  assert.equal(s.peek.length, 1);
  s = play(s, { type: 'askClear' }, { type: 'confirmClear' });
  assert.equal(s.task.passed, false);
  assert.deepEqual(s.peek, []);
  assert.equal(reduce(s, { type: 'peekChip', ref: ref() }), s);
});

test('modules cannot be moved, turned, deleted, unpacked, renamed or collected', () => {
  const s = open(56);
  const p = chips(s)[0];
  for (const a of [{ type: 'move', id: p.id, x: 1, y: 1 }, { type: 'rotate', id: p.id }, { type: 'deletePart', id: p.id },
    { type: 'unpack', id: p.id }, { type: 'renameChip', id: p.params.ref, name: 'x' }, { type: 'collectChip', id: p.id }]) {
    assert.equal(reduce(s, a), s, a.type);
  }
});

test('repairing a burnt module keeps the picks', () => {
  let s = open(56);
  while (!s.task.variant.includes('lamp')) s = reduce(s, { type: 'chooseTask', index: s.task.index });
  const id = chips(s)[s.task.variant.indexOf('lamp')].id;
  s = reduce(s, { type: 'guessPick', slot: 1, key: 'wire' });
  const inner = `${id}/${s.task.circuit.chips[chips(s).find(p => p.id === id).params.ref].circuit.parts[0].id}`;
  s = { ...s, task: { ...s.task, damage: { ...s.task.damage, broken: { [inner]: true } } } };
  s = reduce(s, { type: 'repairChip', id });
  assert.deepEqual(s.task.damage.broken, {});
  assert.deepEqual(s.task.progress.picks, [null, 'wire', null]);
});
