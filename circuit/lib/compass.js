// 指南针：地磁 + 导线电流（有限长直导线，指南针在导线下方 COMPASS_H 格）+ 附近磁铁，合成指针目标角；指针平滑转动。
import { wirePoints } from './geometry.js';
import { mechPose } from './pose.js';

export const COMPASS_H = 0.5;
export const WIRE_K = 7.217; // 无限长南北导线、水平距离 1 格、0.1A 时偏 30°
export const MAGNET_D = 4;
export const MAGNET_K = 1;
export const POLE = 0.6;
export const NEEDLE_TAU = 0.15;

const DEG = 180 / Math.PI;

const norm180 = a => {
  let x = a % 360;
  if (x > 180) x -= 360;
  if (x <= -180) x += 360;
  return x;
};

// 一段直导线 A→B（电流 I 沿 A→B）在 P 处的水平磁场（指南针在导线下方 H）。
function segmentField(P, A, B, I) {
  const dx = B[0] - A[0], dy = B[1] - A[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return [0, 0];
  const ux = dx / L, uy = dy / L;
  const tA = (A[0] - P[0]) * ux + (A[1] - P[1]) * uy;
  const tB = tA + L;
  const perp = (P[0] - A[0]) * uy - (P[1] - A[1]) * ux;
  const rho2 = perp * perp + COMPASS_H * COMPASS_H;
  const sin = t => t / Math.sqrt(t * t + rho2);
  const m = WIRE_K * I * COMPASS_H / rho2 * (sin(tB) - sin(tA));
  return [uy * m, -ux * m];
}

// 指针目标角：度，0 = 画面上方，顺时针为正，范围 (-180, 180]。
export function compassTarget(circuit, result, mech, compass) {
  const P = mechPose(circuit, mech, compass);
  const at = [P.x, P.y];
  let bx = 0, by = -1;
  if (result?.ok) {
    for (const w of circuit.wires) {
      const I = result.wires?.[w.id]?.i ?? 0;
      if (!I || !Number.isFinite(I)) continue;
      const pts = wirePoints(circuit, w);
      if (!pts) continue;
      for (let k = 1; k < pts.length; k++) {
        const [fx, fy] = segmentField(at, pts[k - 1], pts[k], I);
        bx += fx;
        by += fy;
      }
    }
  }
  for (const p of circuit.parts) {
    if (p.type !== 'magnet') continue;
    const m = mechPose(circuit, mech, p);
    if (Math.hypot(m.x - at[0], m.y - at[1]) > MAGNET_D) continue;
    const c = Math.cos(m.deg / DEG), s = Math.sin(m.deg / DEG);
    for (const [q, px, py] of [[1, m.x + POLE * c, m.y + POLE * s], [-1, m.x - POLE * c, m.y - POLE * s]]) {
      const rx = at[0] - px, ry = at[1] - py;
      const d = Math.max(Math.hypot(rx, ry), 0.3);
      bx += MAGNET_K * q * rx / (d * d * d);
      by += MAGNET_K * q * ry / (d * d * d);
    }
  }
  if (!Number.isFinite(bx) || !Number.isFinite(by)) return 0;
  return norm180(Math.atan2(bx, -by) * DEG) + 0;
}

// 指针沿最短弧靠近目标，dt 秒走掉 1 − exp(−dt / NEEDLE_TAU) 的差距。
export function smoothAngle(cur, target, dt) {
  const diff = norm180(target - cur);
  const k = dt > 0 ? 1 - Math.exp(-dt / NEEDLE_TAU) : 0;
  return norm180(cur + diff * k);
}
