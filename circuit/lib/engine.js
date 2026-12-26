// 引擎：settle（解 → 损坏 → 再解直到稳定）、tick（按时间转动转轮、累计过载、推进继电器、给电容充放电）。
import { solve, relayKeyOf } from './solve.js';
import { advance, brokenSet, brokenKey } from './damage.js';
import { createRelays, relayOnSet, advanceRelays, pruneRelays } from './relay.js';
import { createCaps, pruneCaps, capsAtRest, stepCaps } from './caps.js';
import { createMech, pruneMech, updateReeds, reedOnSet, anySpinning, advanceWheels, substeps } from './mech.js';

const MAX_SETTLE = 20;

// 电容按「这一瞬间」解（步长 CAP_H），不改电容状态。干簧管按当前磁铁实际位置算一遍再解。
export function settle(circuit, damage, relays = createRelays(), caps = createCaps(), mech = createMech()) {
  let d = damage;
  const rl = pruneRelays(relays, circuit);
  const cp = pruneCaps(caps, circuit);
  const mc = updateReeds(pruneMech(mech, circuit), circuit);
  const on = relayOnSet(rl);
  const reeds = reedOnSet(mc);
  const trail = [];
  let r;
  for (let n = 0; n < MAX_SETTLE; n++) {
    r = solve(circuit, brokenSet(d), { on, reeds, caps: cp.v });
    if (r.ok) trail.push(r);
    const d2 = advance(d, r, 0, circuit);
    if (brokenKey(d2) === brokenKey(d)) return { circuit, damage: d2, relays: rl, caps: cp, mech: mc, result: r, trail };
    d = d2;
  }
  return { circuit, damage: d, relays: rl, caps: cp, mech: mc, result: { ...r, ok: false, nodes: {}, parts: {}, wires: {} }, trail };
}

const mechOf = ws => ws.mech ?? createMech();

function advanceDamageAndRelays(ws, dt) {
  const relays = ws.relays ?? createRelays();
  const caps = ws.caps ?? createCaps();
  const d = advance(ws.damage, ws.result, dt, ws.circuit);
  const rl = advanceRelays(relays, ws.result, dt, ws.circuit);
  if (d === ws.damage && rl === relays) return ws;
  if (brokenKey(d) !== brokenKey(ws.damage) || relayKeyOf(relayOnSet(rl)) !== relayKeyOf(relayOnSet(relays))) {
    return settle(ws.circuit, d, rl, caps, mechOf(ws));
  }
  // trail 只在刚 settle 后有意义，这里一律清空
  if (d === ws.damage) return { ...ws, relays: rl, trail: [] };
  return { ...ws, damage: d, relays: rl, trail: [] };
}

// 转轮按子步开始时的风扇电压转 h 秒；干簧管集合变了就重新 settle。
function advanceMech(ws, h) {
  if (!anySpinning(ws.circuit, ws.result)) return ws;
  const mech = mechOf(ws);
  const m = updateReeds(advanceWheels(mech, ws.circuit, ws.result, h), ws.circuit);
  if (m === mech) return ws;
  if (relayKeyOf(reedOnSet(m)) !== (ws.result.reedKey ?? '')) {
    return settle(ws.circuit, ws.damage, ws.relays ?? createRelays(), ws.caps ?? createCaps(), m);
  }
  return { ...ws, mech: m, trail: [] };
}

// 一个子步：转轮 → 损坏和继电器 → 电容。
function step(ws, h) {
  const moved = advanceMech(ws, h);
  if (!moved.result.ok) return moved;
  const next = advanceDamageAndRelays(moved, h);
  if (!next.result.ok || capsAtRest(next.circuit, next.result)) return next;
  // 电容按步长 h 推进一步，这一步末的解就是新的 result
  const caps = next.caps ?? createCaps();
  const r = solve(next.circuit, brokenSet(next.damage), {
    on: relayOnSet(next.relays ?? createRelays()), reeds: reedOnSet(mechOf(next)), caps: caps.v, h,
  });
  if (!r.ok) return next;
  return { ...next, caps: stepCaps(caps, next.circuit, r), result: r, trail: [] };
}

// 有转轮在转时把 dt 拆成等长子步，上限转速下每步不超过 WHEEL_STEP_DEG；解不出就停下剩余子步。
export function tick(ws, dt) {
  if (!ws.result.ok) return ws;
  const n = anySpinning(ws.circuit, ws.result) ? substeps(dt) : 1;
  const h = dt / n;
  let cur = ws;
  for (let k = 0; k < n; k++) {
    cur = step(cur, h);
    if (!cur.result.ok) break;
  }
  return cur;
}
