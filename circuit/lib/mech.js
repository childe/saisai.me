// 机械状态：转轮转角（angle）、接通的干簧管（reed）；风扇带动、转角推进、子步数，以及磁铁绑定的编辑。
import { PHYS } from './parts.js';
import { mechPose } from './pose.js';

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
export function updateReeds(mech, circuit) {
  const magnets = circuit.parts.filter(p => p.type === 'magnet').map(p => mechPose(circuit, mech, p));
  const reed = {};
  for (const p of circuit.parts) {
    if (p.type !== 'reed') continue;
    let d = Infinity;
    for (const m of magnets) d = Math.min(d, Math.hypot(m.x - p.x, m.y - p.y));
    if (d <= (mech.reed[p.id] ? PHYS.REED_OFF_D : PHYS.REED_ON_D)) reed[p.id] = true;
  }
  if (sameRecord(reed, mech.reed)) return mech;
  return { ...mech, reed };
}

const idNum = id => {
  const n = Number(String(id).slice(1));
  return Number.isFinite(n) ? n : Infinity;
};

// 带动转轮的风扇：中心距离 ≤ WHEEL_DRIVE_D 里最近的，同距离取 id 数字小的。
export function driverOf(circuit, wheel) {
  let best = null, bd = Infinity;
  for (const p of circuit.parts) {
    if (p.type !== 'motor') continue;
    const d = Math.hypot(p.x - wheel.x, p.y - wheel.y);
    if (d > PHYS.WHEEL_DRIVE_D + 1e-9) continue;
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && idNum(p.id) < idNum(best.id))) { best = p; bd = d; }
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
