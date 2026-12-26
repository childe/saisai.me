// 芯片适配层：编辑电路（含芯片实例）→ 运行电路（只有普通零件）。求解、损坏、继电器、电容都在展开后的电路上进行。
import { partInfo } from './chip-shape.js';
import { terminalPoint, rotatePoint } from './geometry.js';
import { settle, tick } from './engine.js';
import { carryParams } from './pose.js';

// 芯片里不许放要操作的零件和要读数的零件；灯、LED、蜂鸣器可以放，模块本体替它们发光、出声。
// 磁铁、干簧管、转轮、小风扇也可以放：展开后保留原来的位置，模块里外按实际距离互相影响。
export const FORBIDDEN_IN_CHIP = new Set([
  'switch', 'button', 'spdt', 'dpdt', 'display', 'ammeter', 'voltmeter', 'rheostat',
]);

const hasChip = c => c.parts.some(p => p.type === 'chip');

// 画在同一格点上的接线点：和 solve 的隐含导线同一算法，但芯片引脚也算。
export function junctionPairs(circuit) {
  const out = [];
  const byPoint = new Map();
  for (const p of circuit.parts) {
    for (const term of partInfo(p, circuit.chips).terms) {
      const pt = terminalPoint(p, term, circuit.chips).join(',');
      const end = { part: p.id, term };
      if (byPoint.has(pt)) out.push({ a: byPoint.get(pt), b: end });
      else byPoint.set(pt, end);
    }
  }
  return out;
}

// 局部坐标 → 外层坐标：origin + rotatePoint(pt, rot)。
const place = (tf, [x, y]) => {
  const [dx, dy] = rotatePoint([x, y], tf.rot);
  return [tf.x + dx, tf.y + dy];
};

// 把一层（顶层或某个定义的内部电路）展开进 out。prefix：这一层零件 id 的前缀；tf：这一层到顶层的变换；
// stack：正在展开的定义 id（防环）。
function expandLevel(level, chips, prefix, tf, stack, out) {
  const parts = new Map(level.parts.map(p => [p.id, p]));
  // 芯片实例的引脚 → 往下解析到普通零件接线点，返回展开后的 { part, term }；解析不到返回 null。
  const resolve = (end, pre, lv, depthStack) => {
    const p = lv.get(end.part);
    if (!p) return null;
    if (p.type !== 'chip') return { part: pre + p.id, term: end.term };
    const def = chips?.[p.params?.ref];
    if (!def || depthStack.includes(def.id)) return null;
    const pin = def.pins?.[Number(end.term) - 1];
    if (!pin) return null;
    const inner = new Map(def.circuit.parts.map(q => [q.id, q]));
    return resolve({ part: pin.part, term: pin.term }, `${pre}${p.id}/`, inner, [...depthStack, def.id]);
  };
  for (const p of level.parts) {
    if (p.type === 'chip') {
      const def = chips?.[p.params?.ref];
      if (!def || stack.includes(def.id)) continue;
      const [x, y] = place(tf, [p.x, p.y]);
      expandLevel(def.circuit, chips, `${prefix}${p.id}/`, { x, y, rot: (tf.rot + p.rot) % 4 }, [...stack, def.id], out);
      continue;
    }
    const [x, y] = place(tf, [p.x, p.y]);
    out.parts.push({ ...p, id: prefix + p.id, x, y, rot: (p.rot + tf.rot) % 4, params: carryParams(p, id => prefix + id, tf.rot) });
  }
  const local = { parts: level.parts, chips };
  const junctions = junctionPairs(local).map((j, i) => ({ id: `j${i}`, a: j.a, b: j.b }));
  for (const w of [...level.wires, ...junctions]) {
    const a = resolve(w.a, prefix, parts, stack), b = resolve(w.b, prefix, parts, stack);
    if (!a || !b) continue;
    const wire = { ...w, id: prefix + w.id, a, b };
    if (Array.isArray(w.via)) wire.via = w.via.map(pt => place(tf, pt));
    out.wires.push(wire);
  }
}

const cache = new WeakMap();

export function expand(circuit) {
  if (!hasChip(circuit)) return circuit;
  const hit = cache.get(circuit);
  if (hit) return hit;
  const out = { rev: circuit.rev, topoRev: circuit.topoRev, nextId: circuit.nextId, parts: [], wires: [], junctionsExplicit: true };
  expandLevel(circuit, circuit.chips, '', { x: 0, y: 0, rot: 0 }, [], out);
  cache.set(circuit, out);
  return out;
}

// 规模上限：嵌套深度、展开后零件数、导线数（不含 junction 导线）。
export const CHIP_LIMITS = Object.freeze({ depth: 8, parts: 2000, wires: 4000 });

const refsOf = def => (def?.circuit?.parts ?? []).filter(p => p.type === 'chip').map(p => p.params?.ref);

// 定义表里沿芯片零件的 ref 有没有环（悬空 ref 不算）。
export function hasCycle(chips) {
  const state = new Map(); // 1：正在走，2：走完
  const visit = id => {
    const s = state.get(id);
    if (s === 1) return true;
    if (s === 2 || !Object.hasOwn(chips ?? {}, id)) return false;
    state.set(id, 1);
    for (const r of refsOf(chips[id])) if (visit(r)) return true;
    state.set(id, 2);
    return false;
  };
  return Object.keys(chips ?? {}).some(visit);
}

// ref 以及它直接、间接引用的所有定义；缺任何一个返回 null。
export function collectDefs(chips, ref) {
  const out = {};
  const todo = [ref];
  while (todo.length) {
    const id = todo.pop();
    if (Object.hasOwn(out, id)) continue;
    if (!chips || !Object.hasOwn(chips, id)) return null;
    out[id] = chips[id];
    todo.push(...refsOf(chips[id]));
  }
  return out;
}

// 顶层芯片实例用到的定义闭包；缺的定义跳过。
export function usedDefs(circuit) {
  const out = {};
  for (const p of circuit.parts) {
    if (p.type !== 'chip') continue;
    const defs = collectDefs(circuit.chips, p.params?.ref);
    if (defs) Object.assign(out, defs);
  }
  return out;
}

// 不展开，按定义表自底向上算深度和规模。
export function chipBudget(circuit) {
  const chips = circuit.chips ?? {};
  const tops = circuit.parts.filter(p => p.type === 'chip');
  for (const p of tops) if (!collectDefs(chips, p.params?.ref)) return { ok: false, reason: 'missing' };
  if (!tops.length) return { ok: true };
  const used = {};
  for (const p of tops) Object.assign(used, collectDefs(chips, p.params.ref));
  if (hasCycle(used)) return { ok: false, reason: 'cycle' };
  const memo = new Map();
  const measure = id => {
    if (memo.has(id)) return memo.get(id);
    const c = chips[id].circuit;
    const m = { depth: 1, parts: 0, wires: c.wires.length };
    for (const q of c.parts) {
      if (q.type !== 'chip') { m.parts += 1; continue; }
      const s = measure(q.params.ref);
      m.depth = Math.max(m.depth, s.depth + 1);
      m.parts += s.parts;
      m.wires += s.wires;
    }
    memo.set(id, m);
    return m;
  };
  let depth = 0, parts = 0, wires = circuit.wires?.length ?? 0;
  for (const p of circuit.parts) {
    if (p.type !== 'chip') { parts += 1; continue; }
    const s = measure(p.params.ref);
    depth = Math.max(depth, s.depth);
    parts += s.parts;
    wires += s.wires;
  }
  if (depth > CHIP_LIMITS.depth) return { ok: false, reason: 'depth' };
  if (parts > CHIP_LIMITS.parts) return { ok: false, reason: 'parts' };
  if (wires > CHIP_LIMITS.wires) return { ok: false, reason: 'wires' };
  return { ok: true };
}

// 运行状态按 id 前缀改名：idMap = [[旧前缀, 新前缀], ...]，取第一个匹配的。
export function remapState(st, idMap) {
  if (!idMap || !idMap.length) return st;
  const rename = k => {
    for (const [from, to] of idMap) {
      if (k === from || k.startsWith(`${from}/`)) return to + k.slice(from.length);
    }
    return k;
  };
  const rec = r => (r ? Object.fromEntries(Object.entries(r).map(([k, v]) => [rename(k), v])) : r);
  const out = { ...st };
  if (st.damage) out.damage = { ...st.damage, broken: rec(st.damage.broken), hold: rec(st.damage.hold), alarm: rec(st.damage.alarm) };
  if (st.relays) out.relays = { ...st.relays, on: rec(st.relays.on), hold: rec(st.relays.hold) };
  if (st.caps) out.caps = { ...st.caps, v: rec(st.caps.v) };
  if (st.mech) out.mech = { ...st.mech, angle: rec(st.mech.angle), reed: rec(st.mech.reed) };
  return out;
}

// 编辑器用的 settle：有芯片时在展开后的电路上解，结果里的 circuit 换回编辑电路。
// 机械状态也按展开后的 id 记：顶层零件 id 不变，模块里的是「<实例 id>/<内部 id>」。
export function settleCircuit(circuit, damage, relays, caps, mech) {
  if (!hasChip(circuit)) return settle(circuit, damage, relays, caps, mech);
  return { ...settle(expand(circuit), damage, relays, caps, mech), circuit };
}

export function tickCircuit(ws, dt) {
  if (!hasChip(ws.circuit)) return tick(ws, dt);
  const inner = { ...ws, circuit: expand(ws.circuit) };
  const out = tick(inner, dt);
  if (out === inner) return ws;
  return { ...out, circuit: ws.circuit };
}
