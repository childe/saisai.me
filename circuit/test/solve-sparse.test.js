// 稀疏求解和原来的稠密高斯消元逐个对照：节点电压、零件读数、显示器读数一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../lib/solve.js';
import { solveLinear } from '../lib/linalg.js';
import { solveSparseSpd } from '../lib/sparse.js';
import { PARTS } from '../lib/parts.js';
import { TASKS } from '../lib/tasks.js';
import { counterPreset } from '../lib/tasks/counter-preset.js';
import { count3Preset } from '../lib/tasks/count3-preset.js';
import { togglePreset } from '../lib/tasks/toggle-preset.js';
import { expand } from '../lib/chips.js';
import { build } from './helpers.js';

const dense = (n, rows, b) => {
  const A = Array.from({ length: n }, (_, i) => {
    const r = new Array(n).fill(0);
    for (const [j, v] of rows[i]) r[j] = v;
    return r;
  });
  return solveLinear(A, b);
};

const near = (x, y) => Math.abs(x - y) <= 1e-6 + 1e-9 * Math.abs(y);

// nodes=false：只比零件电流和显示读数。随机电路会生成悬空的一块（只靠 GMIN 定电位），整块的绝对电位没有物理意义，新旧舍入不同会整体平移几微伏。
function same(c, broken = new Set(), opts = {}, label = '', nodes = true) {
  const got = solve(c, broken, opts);
  const want = solve(c, broken, { ...opts, linear: dense });
  assert.equal(got.ok, want.ok, `${label} ok`);
  if (!want.ok) return got;
  if (nodes) for (const [k, v] of Object.entries(want.nodes)) assert.ok(near(got.nodes[k], v), `${label} node ${k}: ${got.nodes[k]} vs ${v}`);
  for (const [id, r] of Object.entries(want.parts)) {
    assert.ok(near(got.parts[id].i, r.i), `${label} part ${id} i: ${got.parts[id].i} vs ${r.i}`);
    if (nodes) assert.ok(near(got.parts[id].v, r.v), `${label} part ${id} v: ${got.parts[id].v} vs ${r.v}`);
    assert.equal(got.parts[id].value, r.value, `${label} part ${id} value`);
  }
  return got;
}

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const presets = () => [
  ...TASKS.map(t => [`task ${t.id}`, t.preset?.(t.variants?.[0])]).filter(([, c]) => c),
  ['counter', counterPreset()], ['count3', count3Preset()], ['toggle', togglePreset()],
];

test('presets match dense', () => {
  for (const [label, c] of presets()) same(expand(c), new Set(), {}, label);
});

test('presets match dense under random relay states', () => {
  const rnd = rng(11);
  for (const [label, c] of presets()) {
    const relays = c.parts.filter(p => p.type === 'relay').map(p => p.id);
    if (!relays.length) continue;
    for (let k = 0; k < 5; k++) same(c, new Set(), { on: new Set(relays.filter(() => rnd() < 0.5)) }, `${label} #${k}`);
  }
});

test('random circuits match dense', () => {
  const rnd = rng(3);
  const pick = xs => xs[Math.floor(rnd() * xs.length)];
  const TYPES = ['resistor', 'lamp', 'led', 'switch', 'relay', 'capacitor', 'node'];
  for (let t = 0; t < 50; t++) {
    const parts = { B: ['battery', { cells: 1 + Math.floor(rnd() * 4) }] };
    const count = 4 + Math.floor(rnd() * 17);
    for (let i = 0; i < count; i++) {
      const type = pick(TYPES);
      parts[`P${i}`] = [type, type === 'switch' ? { closed: rnd() < 0.5 } : {}];
    }
    const ends = Object.entries(parts).flatMap(([id, [type]]) => PARTS[type].terms.map(term => `${id}.${term}`));
    const nw = ends.length / 2 + Math.floor(rnd() * ends.length);
    const wires = [];
    for (let i = 0; i < nw; i++) {
      const a = pick(ends), b = pick(ends);
      if (a.split('.')[0] !== b.split('.')[0]) wires.push([a, b]);
    }
    const c = build({ parts, wires });
    const caps = Object.fromEntries(Object.entries(parts).filter(([, [type]]) => type === 'capacitor').map(([id]) => [id, rnd() * 4 - 2]));
    const relays = Object.entries(parts).filter(([, [type]]) => type === 'relay').map(([id]) => id);
    same(c, new Set(), { caps, on: new Set(relays.filter(() => rnd() < 0.5)) }, `random ${t}`, false);
  }
});

test('battery shorted by a wire matches dense', () => {
  const c = build({ parts: { B: ['battery'] }, wires: [['B.p', 'B.n']] });
  const r = same(c, new Set(), {}, 'short');
  assert.ok(r.parts.B.i > 3);
});

test('isolated node fails like before', () => {
  const c = build({
    parts: { B: ['battery'], R: ['resistor'], S: ['switch', { closed: false }], N: ['node'] },
    wires: [['B.p', 'R.a'], ['R.b', 'B.n'], ['B.p', 'S.a'], ['S.b', 'N.o']],
  });
  const want = solve(c, new Set(), { linear: dense });
  assert.equal(solve(c).ok, want.ok);
});

test('opts.linear is used', () => {
  let calls = 0;
  solve(counterPreset(), new Set(), { linear: (n, rows, b) => { calls++; return dense(n, rows, b); } });
  assert.ok(calls > 0);
});

test('default linear is the sparse solver', () => {
  const c = counterPreset();
  assert.deepEqual(solve(c).nodes, solve(c, new Set(), { linear: solveSparseSpd }).nodes);
});
