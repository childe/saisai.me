// 测试共用的版面检查：元件本体矩形、重叠判断、预置电路的版面检查。
import assert from 'node:assert/strict';
import { PARTS } from '../lib/parts.js';
import { BOARD, BODY_RECT, LEVER_RECT, rotatePoint, terminalPoint, wirePoints } from '../lib/geometry.js';

// 元件本体（含拨片）在画板上的矩形
export const bodyOf = p => {
  const def = PARTS[p.type];
  const rects = [def.body ?? BODY_RECT, ...(def.lever ? [def.leverRect ?? LEVER_RECT] : [])];
  const pts = rects.flatMap(r => [[r.x0, r.y0], [r.x1, r.y1]]).map(q => rotatePoint(q, p.rot));
  const xs = pts.map(q => p.x + q[0]), ys = pts.map(q => p.y + q[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
export const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

// 预置电路的版面检查：端点在板内且不重合、元件不重叠、导线不压别的端点、不同网络的导线不相碰。
export function checkLayout(c) {
  const seen = new Map();
  for (const p of c.parts) for (const term of PARTS[p.type].terms) {
    const [x, y] = terminalPoint(p, term);
    assert.ok(x >= 3 && x <= BOARD.w - 3 && y >= 3 && y <= BOARD.h - 3, `${p.id}.${term}`);
    const k = `${x},${y}`;
    assert.ok(!seen.has(k), `${p.id}.${term} 和 ${seen.get(k)} 重合`);
    seen.set(k, `${p.id}.${term}`);
  }
  // 没有端点的元件（磁铁、转轮、指南针）不接线，允许压在别的东西上，跳过本体重叠检查。
  const solid = c.parts.filter(p => PARTS[p.type].terms.length);
  for (const p of solid) for (const q of solid) if (q !== p) assert.ok(!overlap(bodyOf(p), bodyOf(q)), `${p.id} 和 ${q.id} 重叠`);
  const onSeg = (p, a, b) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0])
    && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
  const terms = c.parts.flatMap(p => PARTS[p.type].terms.map(t => ({ k: `${p.id}.${t}`, pt: terminalPoint(p, t) })));
  for (const w of c.wires) {
    const pts = wirePoints(c, w);
    assert.ok(pts.every(([x, y]) => x >= 0 && x <= BOARD.w && y >= 0 && y <= BOARD.h), w.id);
    const ends = [`${w.a.part}.${w.a.term}`, `${w.b.part}.${w.b.term}`];
    for (const { k, pt } of terms) {
      if (ends.includes(k)) continue;
      for (let i = 1; i < pts.length; i++) assert.ok(!onSeg(pt, pts[i - 1], pts[i]), `${w.id} 压在 ${k} 上`);
    }
  }
  const root = {};
  const find = k => (root[k] && root[k] !== k ? (root[k] = find(root[k])) : k);
  for (const w of c.wires) root[find(`${w.a.part}.${w.a.term}`)] = find(`${w.b.part}.${w.b.term}`);
  const segs = c.wires.map(w => ({ id: w.id, net: find(`${w.a.part}.${w.a.term}`), pts: wirePoints(c, w) }));
  // 只许直角相交：一条线的拐点或端点落在另一条线上就算碰到
  for (const A of segs) for (const B of segs) {
    if (A.net === B.net) continue;
    for (const p of A.pts) for (let i = 1; i < B.pts.length; i++) assert.ok(!onSeg(p, B.pts[i - 1], B.pts[i]), `${A.id} 碰到 ${B.id}`);
  }
}
