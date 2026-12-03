// 芯片适配层：编辑电路（含芯片实例）→ 运行电路（只有普通零件）。求解、损坏、继电器、电容都在展开后的电路上进行。
import { partInfo } from './chip-shape.js';
import { terminalPoint, rotatePoint } from './geometry.js';

// 芯片里不许放「要操作或要看」的零件。
export const FORBIDDEN_IN_CHIP = new Set([
  'switch', 'button', 'spdt', 'dpdt', 'lamp', 'led', 'motor', 'buzzer', 'display', 'ammeter', 'voltmeter', 'rheostat',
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
    out.parts.push({ ...p, id: prefix + p.id, x, y, rot: (p.rot + tf.rot) % 4 });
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
