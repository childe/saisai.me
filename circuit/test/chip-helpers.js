// 芯片测试共用：造芯片定义、芯片实例，比较两份电路的求解结果。
import assert from 'node:assert/strict';
import { defaultParams } from '../lib/parts.js';

const end = s => {
  const [part, term] = s.split('.');
  return { part, term };
};

// 零件行 [id, type, x, y, rot?, params?]，坐标以芯片中心为原点。
export function rows(parts) {
  return parts.map(([id, type, x, y, rot = 0, params = {}]) => ({
    id, type, x, y, rot, params: type === 'chip' ? { ...params } : { ...defaultParams(type), ...params },
  }));
}

// 导线行 'a.t'–'b.t' 字符串对，或 [a, b, via]；id 依次 w<k>。
export function wireRows(wires, first = 1) {
  return wires.map((w, i) => {
    const [a, b, via] = w;
    const out = { id: `w${first + i}`, a: end(a), b: end(b) };
    if (via) out.via = via.map(p => [...p]);
    return out;
  });
}

const numOf = id => Number(String(id).replace(/^\D+/, '')) || 0;

export function makeDef({ id, n = 1, pins, parts, wires = [], icon = 0, color = 0 }) {
  const ps = rows(parts);
  const maxPart = Math.max(0, ...ps.map(p => numOf(p.id)));
  const ws = wireRows(wires, maxPart + 1);
  const nextId = Math.max(maxPart, ...ws.map(w => numOf(w.id))) + 1;
  return {
    id, n, icon, color,
    pins: pins.map(p => (Array.isArray(p) ? { part: p[0], term: p[1], side: p[2] } : { ...p })),
    circuit: { nextId, parts: ps, wires: ws },
  };
}

export function chipPart(id, ref, x, y, rot = 0) {
  return { id, type: 'chip', x, y, rot, params: { ref } };
}

// 顶层电路：零件行同上（绝对坐标），导线同上。
export function makeCircuit({ parts, wires = [], chips }) {
  const ps = rows(parts);
  const maxPart = Math.max(0, ...ps.map(p => numOf(p.id)));
  const ws = wireRows(wires, maxPart + 1);
  const nextId = Math.max(maxPart, ...ws.map(w => numOf(w.id))) + 1;
  const c = { rev: 1, topoRev: 1, nextId, parts: ps, wires: ws };
  if (chips) c.chips = chips;
  return c;
}

export function chipsOf(...defs) {
  return Object.fromEntries(defs.map(d => [d.id, d]));
}

// 两个电路分别展开求解；flat 的每个零件在 chipped 里按 idOf 找到对应零件，v、i 误差 ≤ 1e-9。
export async function assertSameSolve(flat, chipped, idOf = id => id, opts = {}) {
  const { solve } = await import('../lib/solve.js');
  const { expand } = await import('../lib/chips.js');
  const ef = expand(flat);
  const a = solve(ef, opts.broken ?? new Set(), opts.solveOpts ?? {});
  const b = solve(expand(chipped), opts.broken ?? new Set(), opts.solveOpts ?? {});
  assert.ok(a.ok, 'flat solves');
  assert.ok(b.ok, 'chipped solves');
  for (const p of ef.parts) {
    if (p.type === 'node') continue;
    const ra = a.parts[p.id], rb = b.parts[idOf(p.id)];
    assert.ok(ra, `flat ${p.id}`);
    assert.ok(rb, `chipped ${idOf(p.id)}`);
    assert.ok(Math.abs(ra.v - rb.v) <= 1e-9, `${p.id} v ${ra.v} vs ${rb.v}`);
    assert.ok(Math.abs(ra.i - rb.i) <= 1e-9, `${p.id} i ${ra.i} vs ${rb.i}`);
  }
  return { a, b };
}

// 按 idMap 前缀改名一个展开后的 id（和 remapState 同一规则）。
export const byMap = idMap => id => {
  for (const [from, to] of idMap) if (id === from || id.startsWith(`${from}/`)) return to + id.slice(from.length);
  return id;
};
