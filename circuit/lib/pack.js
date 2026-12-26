// 框选打包、拆开芯片：纯函数，返回新电路和运行状态要用的 id 映射。
import { partInfo, cleanName } from './chip-shape.js';
import { terminalPoint, wirePoints, rotatePoint, BOARD } from './geometry.js';
import { FORBIDDEN_IN_CHIP, chipBudget, expand, junctionPairs } from './chips.js';
import { PHYS } from './parts.js';
import { carryParams } from './pose.js';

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

// 离接线点最近的框边（平手按 左 > 右 > 上 > 下），返回边和接线点在这条边上的投影点。
function nearestSide(r, [x, y]) {
  const cands = [['l', x - r.x0, [r.x0, y]], ['r', r.x1 - x, [r.x1, y]], ['t', y - r.y0, [x, r.y0]], ['b', r.y1 - y, [x, r.y1]]];
  let best = cands[0];
  for (const c of cands) if (c[1] < best[1] - EPS) best = c;
  return { side: best[0], at: best[2] };
}

// 打包时可以点选成引脚的接线点：框里零件的全部接线点，去掉已经自动成为引脚的。
export function pinCandidates(circuit, rect) {
  const r = normRect(rect);
  const inside = partsInRect(circuit, r);
  const auto = new Set(findPins(circuit, inside, r).map(p => `${p.part}.${p.term}`));
  const out = [];
  for (const p of circuit.parts) {
    if (!inside.has(p.id)) continue;
    for (const term of partInfo(p, circuit.chips).terms) {
      out.push({ part: p.id, term, at: terminalPoint(p, term, circuit.chips), auto: auto.has(`${p.id}.${term}`) });
    }
  }
  return out;
}

// 默认引脚：框里的接线点，只要没和框里别的零件连着（导线或叠在同一格点），一开始就选上。
// 穿框的那些本来就是自动引脚，不在这里。
export function defaultPins(circuit, rect) {
  const r = normRect(rect);
  const inside = partsInRect(circuit, r);
  const linked = new Set();
  for (const w of circuit.wires) {
    if (w.a.part === w.b.part && w.a.term === w.b.term) continue;
    if (inside.has(w.a.part) && inside.has(w.b.part)) { linked.add(endKey(w.a)); linked.add(endKey(w.b)); }
  }
  const at = new Map();
  for (const p of circuit.parts) {
    if (!inside.has(p.id)) continue;
    for (const t of partInfo(p, circuit.chips).terms) {
      const k = ptKey(terminalPoint(p, t, circuit.chips));
      if (!at.has(k)) at.set(k, []);
      at.get(k).push(`${p.id}.${t}`);
    }
  }
  for (const keys of at.values()) if (keys.length > 1) for (const k of keys) linked.add(k);
  return pinCandidates(circuit, r)
    .filter(p => !p.auto && !linked.has(`${p.part}.${p.term}`))
    .map(p => ({ part: p.part, term: p.term }));
}

// extra：玩家点选的接线点 [{part, term}]。没有导线穿框也能成为引脚，画在离它最近的框边上。
export function findPins(circuit, inside, rect, extra = []) {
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
  for (const e of extra) {
    const p = byId.get(e?.part);
    if (!p || !inside.has(p.id) || !partInfo(p, circuit.chips).terms.includes(e.term)) continue;
    const key = `${e.part}.${e.term}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pins.push({ part: e.part, term: e.term, ...nearestSide(r, terminalPoint(p, e.term, circuit.chips)) });
  }
  pins.sort((p, q) => SIDE_ORDER[p.side] - SIDE_ORDER[q.side]
    || (p.side === 'l' || p.side === 'r' ? p.at[1] - q.at[1] : p.at[0] - q.at[0])
    || cmpStr(p.part, q.part) || cmpStr(p.term, q.term));
  return pins;
}

const ptKey = pt => pt.join(',');
const CHECK_ID = '\u0000check';

// 打包后的电路（不做检查）。
function build(circuit, r, inside, pins, { id, n, icon, color, name }) {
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
  const nm = cleanName(name);
  if (nm) def.name = nm;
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

export function checkPack(circuit, rect, extra = []) {
  const r = normRect(rect);
  const inside = partsInRect(circuit, r);
  if (!inside.size) return { ok: false, reason: 'empty' };
  const bad = circuit.parts.find(p => inside.has(p.id) && FORBIDDEN_IN_CHIP.has(p.type));
  if (bad) return { ok: false, reason: 'forbidden', part: bad.id };
  const pins = findPins(circuit, inside, r, extra);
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
  // 新芯片的引脚落在框外接线点上：同一格点会多出一条连接（哪怕原来就有导线连着，也会变成两条并联）。
  const inst = built.circuit.parts.at(-1);
  for (let k = 0; k < pins.length; k++) {
    const hit = outerAt.get(ptKey(terminalPoint(inst, String(k + 1), built.circuit.chips)));
    if (hit) return { ok: false, reason: 'pinClash', part: hit[0].part };
  }
  if (!chipBudget(built.circuit).ok) return { ok: false, reason: 'tooBig' };
  // 兜底：打包前后求解看到的连接边（框内零件按 idMap 改名）必须完全一样。
  if (!sameEdges(renamedEdges(circuit, built.idMap), connectionEdges(built.circuit))) {
    return { ok: false, reason: 'pinClash', part: null };
  }
  return { ok: true, inside, pins };
}

export function packChip(circuit, rect, meta, extra = []) {
  const check = checkPack(circuit, rect, extra);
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
    case 'noPins': return '模块还没有引脚：用导线连到框外，或者点框里的接线点';
    case 'forbidden': return `把${labelOf(circuit, fail.part)}移到框外`;
    case 'junction': return `${labelOf(circuit, fail.part)}和${labelOf(circuit, fail.other)}的接线点叠在一起，先拉开再用导线连`;
    case 'pinClash': return '模块的引脚会碰到别的接线点，先挪开一点';
    case 'tooBig': return '模块太大了';
    case 'offBoard': return '拆开后会超出画布，先把模块往中间挪';
    case 'clash': return '拆开的零件会碰到别的接线点，先挪开一点';
    case 'pinStack': return '模块引脚上叠着别的接线点，拆开后连法会变，先拉开再用导线连';
    default: return '';
  }
}

const endKey = e => `${e.part}.${e.term}`;

// 求解看到的全部连接边：展开后的导线，加上（没展开时）同一格点的隐含导线。端点无序，电阻缺省 R_WIRE。
export function connectionEdges(circuit) {
  const e = expand(circuit);
  const ws = e.wires.filter(w => w.fault !== 'open');
  const all = e.junctionsExplicit ? ws : [...ws, ...junctionPairs(e)];
  return all.map(w => ({ ends: [endKey(w.a), endKey(w.b)].sort(), r: w.r ?? PHYS.R_WIRE }));
}

const edgeKey = ed => `${ed.ends[0]}|${ed.ends[1]}|${ed.r}`;
const sameEdges = (xs, ys) => {
  if (xs.length !== ys.length) return false;
  const count = new Map();
  for (const x of xs) count.set(edgeKey(x), (count.get(edgeKey(x)) ?? 0) + 1);
  for (const y of ys) {
    const n = count.get(edgeKey(y));
    if (!n) return false;
    count.set(edgeKey(y), n - 1);
  }
  return true;
};

const renamer = idMap => id => {
  for (const [from, to] of idMap) if (id === from || id.startsWith(`${from}/`)) return to + id.slice(from.length);
  return id;
};
const numOf = id => Number(id.slice(1));

// 连接边的两端零件 id 按 idMap 前缀改名。
function renamedEdges(circuit, idMap) {
  const rename = renamer(idMap);
  return connectionEdges(circuit).map(ed => ({
    ends: ed.ends.map(k => {
      const dot = k.lastIndexOf('.');
      return `${rename(k.slice(0, dot))}${k.slice(dot)}`;
    }).sort(),
    r: ed.r,
  }));
}

export function unpackChip(circuit, instId) {
  const fail = reason => ({ error: { ok: false, reason } });
  const idx = circuit.parts.findIndex(p => p.id === instId);
  const I = circuit.parts[idx];
  const def = I?.type === 'chip' ? circuit.chips?.[I.params?.ref] : null;
  if (!def) return fail('missing');
  const place = ([x, y]) => {
    const [dx, dy] = rotatePoint([x, y], I.rot);
    return [I.x + dx, I.y + dy];
  };
  const onBoard = ([x, y]) => x >= 0 && x <= BOARD.w && y >= 0 && y <= BOARD.h;
  const inner = def.circuit;
  for (const q of inner.parts) if (!onBoard(place([q.x, q.y]))) return fail('offBoard');
  for (const w of inner.wires) if (Array.isArray(w.via) && !w.via.every(pt => onBoard(place(pt)))) return fail('offBoard');

  // 新 id：没被占用就保留，被占用就用 nextId 重新分配。
  let nextId = circuit.nextId;
  const takenParts = new Set(circuit.parts.map(p => p.id));
  const takenWires = new Set(circuit.wires.map(w => w.id));
  const assign = (ids, taken, prefix) => {
    const out = new Map();
    for (const id of ids) if (!taken.has(id)) { out.set(id, id); taken.add(id); }
    for (const id of ids) {
      if (out.has(id)) continue;
      let nid;
      do nid = `${prefix}${nextId++}`; while (taken.has(nid));
      taken.add(nid);
      out.set(id, nid);
    }
    return out;
  };
  const partId = assign(inner.parts.map(q => q.id), takenParts, 'p');
  const wireId = assign(inner.wires.map(w => w.id), takenWires, 'w');
  const pinEnd = k => {
    const pin = def.pins[Number(k) - 1];
    return pin ? { part: partId.get(pin.part), term: pin.term } : null;
  };
  const newParts = inner.parts.map(q => {
    const [x, y] = place([q.x, q.y]);
    return { ...q, id: partId.get(q.id), x, y, rot: (q.rot + I.rot) % 4, params: { ...carryParams(q, id => partId.get(id), I.rot) } };
  });
  const parts = [...circuit.parts.slice(0, idx), ...newParts, ...circuit.parts.slice(idx + 1)];
  const remapEnd = e => (e.part === I.id ? pinEnd(e.term) : e);
  const wires = [];
  for (const w of circuit.wires) {
    if (w.a.part !== I.id && w.b.part !== I.id) { wires.push(w); continue; }
    const a = remapEnd(w.a), b = remapEnd(w.b);
    if (!a || !b) continue;
    wires.push({ ...w, a: { ...a }, b: { ...b } });
  }
  for (const w of inner.wires) {
    const k = { ...w, id: wireId.get(w.id), a: { part: partId.get(w.a.part), term: w.a.term }, b: { part: partId.get(w.b.part), term: w.b.term } };
    if (Array.isArray(w.via)) k.via = w.via.map(place);
    wires.push(k);
  }
  let out = {
    ...circuit, rev: circuit.rev + 1, topoRev: circuit.topoRev + 1, parts, wires,
  };
  const at = e => {
    const p = parts.find(q => q.id === e.part);
    return p ? terminalPoint(p, e.term, circuit.chips).join(',') : null;
  };
  // 引脚靠「同一格点」连着的外部接线点：拆开后不在同一格点了，就补一根导线。
  for (const { a, b } of junctionPairs(circuit)) {
    const ia = a.part === I.id, ib = b.part === I.id;
    if (ia === ib) continue;
    const A = pinEnd(ia ? a.term : b.term), X = ia ? b : a;
    if (!A || at(A) === at(X)) continue;
    // 补线的 id 也要跳过已占用、已保留的导线 id。
    let nid;
    do nid = `w${nextId++}`; while (takenWires.has(nid));
    takenWires.add(nid);
    wires.push({ id: nid, a: { ...A }, b: { ...X } });
  }
  const used = [...partId.values(), ...wireId.values()].map(numOf);
  out = { ...out, nextId: Math.max(nextId, ...used.map(n => n + 1)) };
  const idMap = inner.parts.map(q => [`${I.id}/${q.id}`, partId.get(q.id)]);

  // 拆开前的连接边，按 idMap 改名。
  const before = renamedEdges(circuit, idMap);
  // clash：拆开的零件接线点落在原有零件的接线点上，而拆开前它们不连通。
  const parent = new Map();
  const find = x => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
  for (const ed of before) {
    const [ra, rb] = ed.ends.map(find);
    if (ra !== rb) parent.set(ra, rb);
  }
  const newIds = new Set(partId.values());
  const outerAt = new Map();
  for (const p of parts) {
    if (newIds.has(p.id)) continue;
    for (const t of partInfo(p, circuit.chips).terms) {
      const k = terminalPoint(p, t, circuit.chips).join(',');
      if (!outerAt.has(k)) outerAt.set(k, []);
      outerAt.get(k).push(endKey({ part: p.id, term: t }));
    }
  }
  for (const p of newParts) {
    for (const t of partInfo(p, circuit.chips).terms) {
      const hits = outerAt.get(terminalPoint(p, t, circuit.chips).join(',')) ?? [];
      const me = endKey({ part: p.id, term: t });
      // 芯片实例的引脚在展开边里不出现：用它解析到的内部接线点判断连通。
      const meKeys = expandedKeys(out, me);
      for (const x of hits) {
        const xKeys = expandedKeys(out, x);
        if (!meKeys.some(m => xKeys.some(k => find(m) === find(k)))) return fail('clash');
      }
    }
  }
  if (!sameEdges(before, connectionEdges(out))) return fail('pinStack');
  return { circuit: out, idMap };
}

// 接线点键 → 展开后的接线点键：芯片实例的引脚在展开边里不出现，换成它解析到的内部接线点。
function expandedKeys(c, key) {
  const dot = key.lastIndexOf('.');
  const id = key.slice(0, dot), term = key.slice(dot + 1);
  let part = c.parts.find(p => p.id === id), t = term, pre = '';
  for (let depth = 0; part?.type === 'chip' && depth < 64; depth++) {
    const def = c.chips?.[part.params?.ref];
    const pin = def?.pins?.[Number(t) - 1];
    if (!pin) return [];
    pre += `${part.id}/`;
    part = def.circuit.parts.find(q => q.id === pin.part);
    t = pin.term;
  }
  return part ? [`${pre}${part.id}.${t}`] : [];
}
