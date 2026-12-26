// 机械状态：转轮转角（angle）、接通的干簧管（reed）；风扇带动、转角推进、子步数，以及磁铁绑定的编辑。
import { PHYS } from './parts.js';
import { mechPose, boundWheel } from './pose.js';
import { setPartFields } from './circuit.js';
import { BOARD } from './geometry.js';

export function createMech() {
  return { angle: {}, reed: {} };
}

const idsOf = (circuit, type) => new Set(circuit.parts.filter(p => p.type === type).map(p => p.id));

const sameRecord = (x, y) => {
  const kx = Object.keys(x), ky = Object.keys(y);
  return kx.length === ky.length && kx.every(k => Object.hasOwn(y, k) && x[k] === y[k]);
};

const pick = (rec, ids) => Object.fromEntries(Object.entries(rec).filter(([k]) => ids.has(k)));

// 只清掉已不存在的转轮、干簧管条目；没变时返回同一个对象。
export function pruneMech(mech, circuit) {
  const angle = pick(mech.angle, idsOf(circuit, 'wheel'));
  const reed = pick(mech.reed, idsOf(circuit, 'reed'));
  if (sameRecord(angle, mech.angle) && sameRecord(reed, mech.reed)) return mech;
  return { ...mech, angle, reed };
}

export function reedOnSet(mech) {
  return new Set(Object.keys(mech.reed));
}

// 干簧管通断（带回差）：最近的磁铁 ≤ REED_ON_D 接通；已接通时 > REED_OFF_D 才断开。没变返回同一个对象。
// 比较带 1e-9 容差：粘住的磁铁位置由三角函数算出，几何上恰好在边界的距离会有浮点抖动。
export function updateReeds(mech, circuit) {
  const magnets = circuit.parts.filter(p => p.type === 'magnet').map(p => mechPose(circuit, mech, p));
  const reed = {};
  for (const p of circuit.parts) {
    if (p.type !== 'reed') continue;
    let d = Infinity;
    for (const m of magnets) d = Math.min(d, Math.hypot(m.x - p.x, m.y - p.y));
    if (d <= (mech.reed[p.id] ? PHYS.REED_OFF_D : PHYS.REED_ON_D) + 1e-9) reed[p.id] = true;
  }
  if (sameRecord(reed, mech.reed)) return mech;
  return { ...mech, reed };
}

// id 最后一段的数字：模块里的零件展开后叫「p7/p3」，取 3，封装前后比较结果一样。
const idNum = id => {
  const n = Number(String(id).split('/').at(-1).slice(1));
  return Number.isFinite(n) ? n : Infinity;
};
const idBefore = (a, b) => (idNum(a) !== idNum(b) ? idNum(a) < idNum(b) : a < b);

// 带动转轮的风扇：中心距离 ≤ WHEEL_DRIVE_D 里最近的，同距离取 id 最后一段数字小的，再相同取整个 id 小的。
export function driverOf(circuit, wheel) {
  let best = null, bd = Infinity;
  for (const p of circuit.parts) {
    if (p.type !== 'motor') continue;
    const d = Math.hypot(p.x - wheel.x, p.y - wheel.y);
    if (d > PHYS.WHEEL_DRIVE_D + 1e-9) continue;
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && idBefore(p.id, best.id))) { best = p; bd = d; }
  }
  return best;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 转速（圈/秒）：风扇两端实际电压 / WHEEL_V_PER_REV，封顶 WHEEL_MAX_REV；没带动或解不出时 0。
export function wheelSpeed(circuit, result, wheel) {
  const m = driverOf(circuit, wheel);
  if (!m || !result?.ok) return 0;
  const v = result.parts?.[m.id]?.v ?? 0;
  if (!Number.isFinite(v) || Math.abs(v) < PHYS.WHEEL_V_EPS) return 0;
  return clamp(v / PHYS.WHEEL_V_PER_REV, -PHYS.WHEEL_MAX_REV, PHYS.WHEEL_MAX_REV);
}

const wheels = circuit => circuit.parts.filter(p => p.type === 'wheel');

export function anySpinning(circuit, result) {
  return wheels(circuit).some(w => wheelSpeed(circuit, result, w) !== 0);
}

const norm = a => {
  const x = a % 360;
  return x < 0 ? x + 360 : x;
};

// 每个转轮转过 360 × 转速 × h 度，归一到 [0, 360)。全都不转时返回同一个对象。
export function advanceWheels(mech, circuit, result, h) {
  let angle = null;
  for (const w of wheels(circuit)) {
    const s = wheelSpeed(circuit, result, w);
    if (s === 0) continue;
    angle ??= { ...mech.angle };
    angle[w.id] = norm((mech.angle[w.id] ?? 0) + 360 * s * h);
  }
  return angle ? { ...mech, angle } : mech;
}

// 子步数：上限转速下每个子步转过的角度不超过 WHEEL_STEP_DEG。
export function substeps(dt) {
  return Math.max(1, Math.ceil(dt * PHYS.WHEEL_MAX_REV * 360 / PHYS.WHEEL_STEP_DEG - 1e-9));
}

// ---- 磁铁绑定的编辑 ----

const norm360 = a => {
  const x = ((a % 360) + 360) % 360;
  return x === 360 ? 0 : x;
};
const norm4 = k => ((k % 4) + 4) % 4;
const angleOf = (mech, id) => {
  const a = mech?.angle?.[id];
  return Number.isFinite(a) ? a : 0;
};

// 落点 (x, y) 粘到哪个转轮：距轮心 0 < d ≤ MAGNET_STICK_D 里最近的，同距离取 id 数字小的。
export function stickTarget(circuit, mech, x, y) {
  let best = null, bd = Infinity;
  for (const w of wheels(circuit)) {
    const d = Math.hypot(x - w.x, y - w.y);
    if (d <= 1e-9 || d > PHYS.MAGNET_STICK_D + 1e-9) continue;
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && idNum(w.id) < idNum(best.id))) { best = w; bd = d; }
  }
  if (!best) return null;
  const deg = Math.atan2(y - best.y, x - best.x) * 180 / Math.PI;
  return {
    wheel: best.id,
    r: bd <= 1.5 + 1e-9 ? 1 : 2, // 落在轮缘上（2 格）的总是半径 2
    ang: norm360(Math.round(deg - angleOf(mech, best.id))),
  };
}

const findPart = (circuit, id) => circuit.parts.find(p => p.id === id);

// 放下磁铁时：自由磁铁落在转轮边上就粘上，x, y 改成轮心，朝向换成相对转轮的朝向。
export function bindMagnet(circuit, mech, id) {
  const p = findPart(circuit, id);
  if (p?.type !== 'magnet' || boundWheel(circuit, p)) return circuit;
  const t = stickTarget(circuit, mech, p.x, p.y);
  if (!t) return circuit;
  const w = findPart(circuit, t.wheel);
  const rot = norm4(Math.round((p.rot * 90 - angleOf(mech, w.id)) / 90));
  return setPartFields(circuit, id, { x: w.x, y: w.y, rot, params: { wheel: t.wheel, r: t.r, ang: t.ang } });
}

// 拖动磁铁：粘住的先解绑成自由磁铁（朝向取实际朝向），再放到 (x, y)；自由磁铁只移动。
export function unbindMagnet(circuit, mech, id, x, y) {
  const p = findPart(circuit, id);
  if (!p) return circuit;
  if (!boundWheel(circuit, p)) return setPartFields(circuit, id, { x, y });
  const pose = mechPose(circuit, mech, p);
  return setPartFields(circuit, id, { x, y, rot: norm4(Math.round(pose.deg / 90)), params: { wheel: '', r: 2, ang: 0 } });
}

// 移动转轮：粘在上面的磁铁 x, y 同步为新轮心（一次改动）。
export function moveWheel(circuit, id, x, y) {
  const w = findPart(circuit, id);
  if (w?.type !== 'wheel' || (w.x === x && w.y === y)) return circuit;
  const parts = circuit.parts.map(p => {
    if (p.id === id) return { ...p, x, y };
    if (boundWheel(circuit, p) === w) return { ...p, x, y };
    return p;
  });
  return { ...circuit, rev: circuit.rev + 1, parts };
}

const clampTo = (v, hi) => Math.min(hi, Math.max(0, v));

// 删除转轮前：粘在上面的磁铁按此刻的实际位置（取整到格点）和朝向（取整到 90°）变成自由磁铁。
export function releaseWheel(circuit, mech, id) {
  const w = findPart(circuit, id);
  if (w?.type !== 'wheel') return circuit;
  let c = circuit;
  for (const p of circuit.parts) {
    if (boundWheel(circuit, p) !== w) continue;
    const pose = mechPose(circuit, mech, p);
    c = setPartFields(c, p.id, {
      x: clampTo(Math.round(pose.x), BOARD.w),
      y: clampTo(Math.round(pose.y), BOARD.h),
      rot: norm4(Math.round(pose.deg / 90)),
      params: { wheel: '', r: 2, ang: 0 },
    });
  }
  return c;
}
