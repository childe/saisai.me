// 求解基准：把第 42 关计数器复制 k 份、共用电源连成一个分量，量单次 solve / settle 的耗时（取 5 次中位数）。
// 用法：node bench/solve-bench.mjs [--dense]。--dense 用原来的稠密高斯消元对比，只跑到 k=32。
import { counterPreset } from '../lib/tasks/counter-preset.js';
import { solve } from '../lib/solve.js';
import { settle } from '../lib/engine.js';
import { createDamage } from '../lib/damage.js';
import { solveLinear } from '../lib/linalg.js';

const useDense = process.argv.includes('--dense');
const dense = (n, rows, b) => {
  const A = Array.from({ length: n }, (_, i) => {
    const r = new Array(n).fill(0);
    for (const [j, v] of rows[i]) r[j] = v;
    return r;
  });
  return solveLinear(A, b);
};
const opts = useDense ? { linear: dense } : {};

function replicate(base, k) {
  const parts = [], wires = [];
  for (let n = 0; n < k; n++) {
    const pre = `c${n}_`;
    for (const p of base.parts) parts.push({ ...p, id: pre + p.id, x: p.x + n * 100 });
    for (const w of base.wires) {
      wires.push({ ...w, id: pre + w.id, a: { ...w.a, part: pre + w.a.part }, b: { ...w.b, part: pre + w.b.part } });
    }
  }
  const bats = parts.filter(p => p.type === 'battery');
  for (let i = 1; i < bats.length; i++) {
    for (const t of ['p', 'n']) wires.push({ id: `s${t}${i}`, a: { part: bats[0].id, term: t }, b: { part: bats[i].id, term: t } });
  }
  return { ...base, parts, wires };
}

const median = xs => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const time = f => { const t = performance.now(); const r = f(); return [performance.now() - t, r]; };

const base = counterPreset();
for (const k of useDense ? [1, 4, 16, 32] : [1, 4, 16, 32, 64]) {
  const c = replicate(base, k);
  solve(c, new Set(), opts); // 预热
  const runs = Array.from({ length: 5 }, () => time(() => solve(c, new Set(), opts)));
  const [settleMs] = time(() => settle(c, createDamage()));
  const ok = runs.every(([, r]) => r.ok);
  console.log(`x${k} relays=${k * 29} solve=${median(runs.map(([ms]) => ms)).toFixed(1)}ms settle=${settleMs.toFixed(1)}ms ok=${ok}`);
}
