// 框选打包、拆开芯片：纯函数，返回新电路和运行状态要用的 id 映射。
import { partInfo } from './chip-shape.js';
import { terminalPoint, wirePoints } from './geometry.js';
import { FORBIDDEN_IN_CHIP, chipBudget } from './chips.js';

const EPS = 1e-9;

export function normRect(rect) {
  return {
    x0: Math.min(rect.x0, rect.x1), y0: Math.min(rect.y0, rect.y1),
    x1: Math.max(rect.x0, rect.x1), y1: Math.max(rect.y0, rect.y1),
  };
}

const inRect = (r, [x, y]) => x >= r.x0 - EPS && x <= r.x1 + EPS && y >= r.y0 - EPS && y <= r.y1 + EPS;

export function partsInRect(circuit, rect) {
  const r = normRect(rect);
  return new Set(circuit.parts.filter(p => inRect(r, [p.x, p.y])).map(p => p.id));
}

// 从闭矩形内的 P 走到矩形外的 Q，离开矩形的那一点。
function exitPoint(r, P, Q) {
  const d = [Q[0] - P[0], Q[1] - P[1]];
  let t = 1;
  if (d[0] > 0) t = Math.min(t, (r.x1 - P[0]) / d[0]);
  if (d[0] < 0) t = Math.min(t, (r.x0 - P[0]) / d[0]);
  if (d[1] > 0) t = Math.min(t, (r.y1 - P[1]) / d[1]);
  if (d[1] < 0) t = Math.min(t, (r.y0 - P[1]) / d[1]);
  t = Math.max(0, t);
  return [P[0] + t * d[0], P[1] + t * d[1]];
}

// 交点落在哪条边：左 > 右 > 上 > 下。
function sideOf(r, [x, y]) {
  if (Math.abs(x - r.x0) <= EPS) return 'l';
  if (Math.abs(x - r.x1) <= EPS) return 'r';
  if (Math.abs(y - r.y0) <= EPS) return 't';
  return 'b';
}

const SIDE_ORDER = { l: 0, r: 1, t: 2, b: 3 };
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// 穿框导线：一端零件在 inside、另一端不在。
const crossing = (w, inside) => inside.has(w.a.part) !== inside.has(w.b.part);

export function findPins(circuit, inside, rect) {
  const r = normRect(rect);
  const byId = new Map(circuit.parts.map(p => [p.id, p]));
  const seen = new Set();
  const pins = [];
  for (const w of circuit.wires) {
    if (!crossing(w, inside)) continue;
    const innerIsA = inside.has(w.a.part);
    const inner = innerIsA ? w.a : w.b, outer = innerIsA ? w.b : w.a;
    const key = `${inner.part}.${inner.term}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pts = wirePoints(circuit, w);
    if (!pts) continue;
    const route = innerIsA ? pts : [...pts].reverse();
    const pi = byId.get(inner.part), po = byId.get(outer.part);
    const line = [[pi.x, pi.y], ...route, [po.x, po.y]];
    let at = null;
    for (let i = 0; i + 1 < line.length; i++) {
      if (!inRect(r, line[i + 1])) { at = exitPoint(r, line[i], line[i + 1]); break; }
    }
    if (!at) continue; // 不会发生：框外零件中心一定在矩形外
    pins.push({ part: inner.part, term: inner.term, side: sideOf(r, at), at });
  }
  pins.sort((p, q) => SIDE_ORDER[p.side] - SIDE_ORDER[q.side]
    || (p.side === 'l' || p.side === 'r' ? p.at[1] - q.at[1] : p.at[0] - q.at[0])
    || cmpStr(p.part, q.part) || cmpStr(p.term, q.term));
  return pins;
}

const ptKey = pt => pt.join(',');
const CHECK_ID = '\u0000check';

// 打包后的电路（不做检查）。
function build(circuit, r, inside, pins, { id, n, icon, color }) {
  const cx = Math.round((r.x0 + r.x1) / 2), cy = Math.round((r.y0 + r.y1) / 2);
  const inst = `p${circuit.nextId}`;
  const pinOf = new Map(pins.map((p, k) => [`${p.part}.${p.term}`, String(k + 1)]));
  const innerParts = circuit.parts.filter(p => inside.has(p.id)).map(p => ({
    id: p.id, type: p.type, x: p.x - cx, y: p.y - cy, rot: p.rot, params: { ...p.params },
  }));
  const innerWires = [];
  const wires = [];
  for (const w of circuit.wires) {
    const ia = inside.has(w.a.part), ib = inside.has(w.b.part);
    if (ia && ib) {
      const k = { id: w.id, a: { ...w.a }, b: { ...w.b } };
      if (Array.isArray(w.via)) k.via = w.via.map(([x, y]) => [x - cx, y - cy]);
      if (w.r !== undefined) k.r = w.r;
      innerWires.push(k);
    } else if (ia || ib) {
      const toPin = e => (inside.has(e.part) ? { part: inst, term: pinOf.get(`${e.part}.${e.term}`) } : { ...e });
      const k = { ...w, a: toPin(w.a), b: toPin(w.b) };
      if (Array.isArray(w.via)) k.via = w.via.filter(pt => !inRect(r, pt)).map(pt => [...pt]);
      wires.push(k);
    } else wires.push(w);
  }
  const def = {
    id, n, icon, color,
    pins: pins.map(p => ({ part: p.part, term: p.term, side: p.side })),
    circuit: { nextId: circuit.nextId, parts: innerParts, wires: innerWires },
  };
  const instPart = { id: inst, type: 'chip', x: cx, y: cy, rot: 0, params: { ref: id } };
  const out = {
    ...circuit,
    rev: circuit.rev + 1, topoRev: circuit.topoRev + 1, nextId: circuit.nextId + 1,
    parts: [...circuit.parts.filter(p => !inside.has(p.id)), instPart],
    wires,
    chips: { ...(circuit.chips ?? {}), [id]: def },
  };
  const idMap = circuit.parts.filter(p => inside.has(p.id)).map(p => [p.id, `${inst}/${p.id}`]);
  return { circuit: out, def, inst, idMap };
}

export function checkPack(circuit, rect) {
  const r = normRect(rect);
  const inside = partsInRect(circuit, r);
  if (!inside.size) return { ok: false, reason: 'empty' };
  const bad = circuit.parts.find(p => inside.has(p.id) && FORBIDDEN_IN_CHIP.has(p.type));
  if (bad) return { ok: false, reason: 'forbidden', part: bad.id };
  const pins = findPins(circuit, inside, r);
  if (!pins.length) return { ok: false, reason: 'noPins' };
  // 框里外的接线点叠在同一格点：打包后这条连接会丢。
  const outerAt = new Map();
  for (const p of circuit.parts) {
    if (inside.has(p.id)) continue;
    for (const t of partInfo(p, circuit.chips).terms) {
      const k = ptKey(terminalPoint(p, t, circuit.chips));
      if (!outerAt.has(k)) outerAt.set(k, []);
      outerAt.get(k).push({ part: p.id, term: t });
    }
  }
  for (const p of circuit.parts) {
    if (!inside.has(p.id)) continue;
    for (const t of partInfo(p, circuit.chips).terms) {
      const hit = outerAt.get(ptKey(terminalPoint(p, t, circuit.chips)));
      if (hit) return { ok: false, reason: 'junction', part: p.id, other: hit[0].part };
    }
  }
  const built = build(circuit, r, inside, pins, { id: CHECK_ID, n: 0, icon: 0, color: 0 });
  // 新芯片的引脚落在框外接线点上，而它们之间没有穿框导线：打包后凭空多一条连接。
  const inst = built.circuit.parts.at(-1);
  for (let k = 0; k < pins.length; k++) {
    const term = String(k + 1);
    const hit = outerAt.get(ptKey(terminalPoint(inst, term, built.circuit.chips))) ?? [];
    for (const x of hit) {
      const wired = circuit.wires.some(w => crossing(w, inside)
        && [[w.a, w.b], [w.b, w.a]].some(([i, o]) => i.part === pins[k].part && i.term === pins[k].term
          && o.part === x.part && o.term === x.term));
      if (!wired) return { ok: false, reason: 'pinClash', part: x.part };
    }
  }
  if (!chipBudget(built.circuit).ok) return { ok: false, reason: 'tooBig' };
  return { ok: true, inside, pins };
}

export function packChip(circuit, rect, meta) {
  const check = checkPack(circuit, rect);
  if (!check.ok) return { error: check };
  return build(circuit, normRect(rect), check.inside, check.pins, meta);
}

const labelOf = (circuit, id) => {
  const p = circuit.parts.find(q => q.id === id);
  return p ? partInfo(p, circuit.chips).label : '零件';
};

export function packMessage(circuit, fail) {
  switch (fail?.reason) {
    case 'empty': return '框里没有零件';
    case 'noPins': return '框里的零件要用导线连到框外，才有引脚';
    case 'forbidden': return `把${labelOf(circuit, fail.part)}移到框外`;
    case 'junction': return `${labelOf(circuit, fail.part)}和${labelOf(circuit, fail.other)}的接线点叠在一起，先拉开再用导线连`;
    case 'pinClash': return '芯片的引脚会碰到别的接线点，先挪开一点';
    case 'tooBig': return '芯片太大了';
    case 'offBoard': return '拆开后会超出画布，先把芯片往中间挪';
    case 'clash': return '拆开的零件会碰到别的接线点，先挪开一点';
    case 'pinStack': return '芯片引脚上叠着别的接线点，拆开后连法会变，先拉开再用导线连';
    default: return '';
  }
}
