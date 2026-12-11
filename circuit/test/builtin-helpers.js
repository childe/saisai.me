// 自带模块测试共用：造台架电路（模块实例 + 电池、按钮、开关、灯、显示器），在编辑器里驱动、读结果。
import assert from 'node:assert/strict';
import { defaultParams } from '../lib/parts.js';
import { createEditor, reduce } from '../lib/editor.js';
import { FORBIDDEN_IN_CHIP, chipBudget } from '../lib/chips.js';
import { terminalPoint, wirePoints, hitTest } from '../lib/geometry.js';
import { partInfo } from '../lib/chip-shape.js';
import { unpackChip } from '../lib/pack.js';
import { builtinDefs } from '../lib/builtin-chips.js';
import { lampLit, displayValue } from '../lib/task-kit.js';
import { brokenSet } from '../lib/damage.js';

export const labelsOf = def => def.labels ?? def.pins.map((_, i) => String(i + 1));

const part = (id, type, x, y, params = {}) => ({ id, type, x, y, rot: 0, params: type === 'chip' ? params : { ...defaultParams(type), ...params } });

// 台架里每个零件的 id：电池 p1、实例 p2、显示器 p3；标签下标 i 的灯 p20+i、按钮 p40+i、开关 p60+i。
const lampId = i => `p${20 + i}`;
const buttonId = i => `p${40 + i}`;
const switchId = i => `p${60 + i}`;

export function benchCircuit(ref, { cells = 2, buttons = [], switches = [], lamps = [], display = false, chips, plus = '+', minus = '−' } = {}) {
  const defs = chips ?? builtinDefs([ref]);
  const def = defs[ref];
  const labels = labelsOf(def);
  const idx = label => {
    const i = labels.indexOf(label);
    if (i < 0) throw new Error(`benchCircuit: ${ref} 没有引脚 ${label}`);
    return i;
  };
  const pin = label => ({ part: 'p2', term: String(idx(label) + 1) });
  const parts = [part('p1', 'battery', 20, 50, { cells }), part('p2', 'chip', 42, 27, { ref })];
  const wires = [];
  const wire = (a, b) => wires.push({ id: `w${100 + wires.length}`, a, b });
  wire({ part: 'p1', term: 'p' }, pin(plus));
  wire({ part: 'p1', term: 'n' }, pin(minus));
  for (const l of buttons) {
    const i = idx(l);
    parts.push(part(buttonId(i), 'button', 10, 5 + 4 * i));
    wire({ part: buttonId(i), term: 'a' }, { part: 'p1', term: 'p' });
    wire({ part: buttonId(i), term: 'b' }, pin(l));
  }
  for (const l of switches) {
    const i = idx(l);
    parts.push(part(switchId(i), 'switch', 16, 5 + 4 * i));
    wire({ part: switchId(i), term: 'a' }, { part: 'p1', term: 'p' });
    wire({ part: switchId(i), term: 'b' }, pin(l));
  }
  for (const l of lamps) {
    const i = idx(l);
    parts.push(part(lampId(i), 'lamp', 74, 5 + 4 * i));
    wire({ part: lampId(i), term: 'a' }, pin(l));
    wire({ part: lampId(i), term: 'b' }, { part: 'p1', term: 'n' });
  }
  if (display) {
    parts.push(part('p3', 'display', 60, 45));
    for (const k of ['1', '2', '4', '8']) wire({ part: 'p3', term: `i${k}` }, pin(k));
    wire({ part: 'p3', term: 'g' }, { part: 'p1', term: 'n' });
  }
  return { rev: 1, topoRev: 1, nextId: 200, parts, wires, chips: { ...defs } };
}

export function ticks(s, n, dt = 0.05) {
  for (let i = 0; i < n; i++) s = reduce(s, { type: 'tick', dt });
  return s;
}

export const loadBench = circuit => ticks(reduce(createEditor(), { type: 'loadShared', circuit }), 10);
export const bench = (ref, opts) => loadBench(benchCircuit(ref, opts));

// 按标签找台架零件：模块的标签表从电路里的实例定义取。
const benchLabels = s => {
  const c = s.free.circuit;
  const inst = c.parts.find(p => p.id === 'p2');
  return labelsOf(c.chips[inst.params.ref]);
};
const idxIn = (s, label) => {
  const i = benchLabels(s).indexOf(label);
  if (i < 0) throw new Error(`没有引脚 ${label}`);
  return i;
};

export const press = (s, label) => reduce(s, { type: 'press', id: buttonId(idxIn(s, label)) });
export const release = (s, label) => reduce(s, { type: 'release', id: buttonId(idxIn(s, label)) });
export const toggle = (s, label) => reduce(s, { type: 'toggle', id: switchId(idxIn(s, label)) });
// 按一下：按住 1 s，松开再等 1 s。
export const tap = (s, label) => ticks(release(ticks(press(s, label), 20), label), 20);

export const lit = (s, label) => lampLit(s.free.result, brokenSet(s.free.damage), lampId(idxIn(s, label)));
export const shown = s => displayValue(s.free.result, brokenSet(s.free.damage), 'p3');

// 自带定义的结构检查：禁用零件、规模、id、布局、接线点不重合、四个方向都能拆开。
export function structureChecks(def) {
  const inner = def.circuit;
  for (const p of inner.parts) {
    assert.ok(!FORBIDDEN_IN_CHIP.has(p.type) && p.type !== 'battery', `${def.id} 里有 ${p.type}`);
  }
  const inst = { id: 'p1', type: 'chip', x: 42, y: 27, rot: 0, params: { ref: def.id } };
  const chips = builtinDefs([def.id]);
  assert.ok(chipBudget({ chips, parts: [inst], wires: [] }).ok, `${def.id} 太大`);
  for (const p of inner.parts) {
    assert.match(p.id, /^p\d+$/);
    assert.ok(Number(p.id.slice(1)) < inner.nextId, p.id);
  }
  for (const w of inner.wires) {
    assert.match(w.id, /^w\d+$/);
    assert.ok(Number(w.id.slice(1)) < inner.nextId, w.id);
  }
  const xs = [], ys = [];
  for (const p of inner.parts) { xs.push(p.x); ys.push(p.y); }
  for (const w of inner.wires) for (const [x, y] of w.via ?? []) { xs.push(x); ys.push(y); }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  assert.ok(x1 - x0 <= 50 && y1 - y0 <= 50, `${def.id} 范围 ${x1 - x0} × ${y1 - y0}`);
  assert.ok(Math.abs(x0 + x1) <= 1 && Math.abs(y0 + y1) <= 1, `${def.id} 原点不在中心`);
  const seen = new Map();
  for (const p of inner.parts) {
    for (const t of partInfo(p, chips).terms) {
      const k = terminalPoint(p, t, chips).join(',');
      assert.ok(!seen.has(k), `${def.id}: ${p.id}.${t} 和 ${seen.get(k)} 在同一格点 ${k}`);
      seen.set(k, `${p.id}.${t}`);
    }
  }
  assert.equal(def.labels.length, def.pins.length);
  for (let rot = 0; rot < 4; rot++) {
    const c = { rev: 1, topoRev: 1, nextId: 2, parts: [{ ...inst, rot }], wires: [], chips };
    const r = unpackChip(c, 'p1');
    assert.ok(!r.error, `${def.id} rot ${rot}: ${r.error?.reason}`);
  }
}

// 拆开后的导线好不好认：返回点不中的导线（沿线取点，hitTest 从不返回它）和不同网络却叠在一段上的导线对。
export function wireTapIssues(circuit, k = 1) {
  const key = e => `${e.part}.${e.term}`;
  const up = new Map();
  const root = x => (up.has(x) && up.get(x) !== x ? root(up.get(x)) : x);
  for (const w of circuit.wires) up.set(root(key(w.a)), root(key(w.b)));
  const routes = circuit.wires.map(w => ({ id: w.id, net: root(key(w.a)), pts: wirePoints(circuit, w) }));
  const untappable = [];
  for (const r of routes) {
    let ok = false;
    for (let i = 1; i < r.pts.length && !ok; i++) {
      const [a, b] = [r.pts[i - 1], r.pts[i]];
      for (let t = 0; t <= 20 && !ok; t++) {
        const h = hitTest(circuit, [a[0] + (b[0] - a[0]) * t / 20, a[1] + (b[1] - a[1]) * t / 20], k);
        ok = h?.kind === 'wire' && h.id === r.id;
      }
    }
    if (!ok) untappable.push(r.id);
  }
  // 两段同向、共线且重叠长度 > 0
  const span = (p, q, ax) => [Math.min(p[ax], q[ax]), Math.max(p[ax], q[ax])];
  const shares = ([p, q], [u, v]) => {
    for (const ax of [0, 1]) {
      const o = 1 - ax;
      if (p[o] === q[o] && u[o] === v[o] && p[o] === u[o] && p[ax] !== q[ax] && u[ax] !== v[ax]) {
        const [s1, e1] = span(p, q, ax), [s2, e2] = span(u, v, ax);
        if (Math.min(e1, e2) - Math.max(s1, s2) > 0) return true;
      }
    }
    return false;
  };
  const segs = pts => pts.slice(1).map((q, i) => [pts[i], q]);
  const overlaps = [];
  for (let i = 0; i < routes.length; i++) for (let j = i + 1; j < routes.length; j++) {
    const [r, s] = [routes[i], routes[j]];
    if (r.net !== s.net && segs(r.pts).some(a => segs(s.pts).some(b => shares(a, b)))) overlaps.push(`${r.id}/${s.id}`);
  }
  return { untappable, overlaps };
}
