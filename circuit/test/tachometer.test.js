import test from 'node:test';
import assert from 'node:assert/strict';
import { tachometerPreset } from '../lib/tachometer.js';
import { settle, tick } from '../lib/engine.js';
import { createDamage } from '../lib/damage.js';
import { createRelays } from '../lib/relay.js';
import { createCaps } from '../lib/caps.js';
import { createMech, driverOf, substeps } from '../lib/mech.js';
import { mechPose } from '../lib/pose.js';
import { removeWire, setParam } from '../lib/circuit.js';
import { checkLayout } from './layout.js';

const idsOf = c => {
  const one = t => {
    const ps = c.parts.filter(p => p.type === t);
    assert.equal(ps.length, 1, t);
    return ps[0].id;
  };
  return { reed: one('reed'), wheel: one('wheel'), magnet: one('magnet'), display: one('display'), fan: one('motor') };
};
const fresh = c => settle(c, createDamage(), createRelays(), createCaps(), createMech());
const setup = () => {
  const c = tachometerPreset();
  return { c, ws: fresh(c), ids: idsOf(c) };
};
const part = (c, id) => c.parts.find(p => p.id === id);
const fanBattery = (c, fan) => {
  const w = c.wires.find(x => x.a.part === fan || x.b.part === fan);
  const other = w.a.part === fan ? w.b.part : w.a.part;
  return part(c, other);
};

test('tachometer layout matches the reference arrangement', () => {
  const { c, ids } = setup();
  const reed = part(c, ids.reed), wheel = part(c, ids.wheel), magnet = part(c, ids.magnet);
  assert.deepEqual([reed.x, reed.y, reed.rot], [77, 5, 0]);
  assert.equal(Math.hypot(wheel.x - reed.x, wheel.y - reed.y), 3);
  assert.equal(magnet.params.wheel, wheel.id);
  assert.equal(magnet.params.r, 2);
  const pose = mechPose(c, createMech(), magnet);
  assert.ok(Math.abs(Math.hypot(pose.x - reed.x, pose.y - reed.y) - 5) < 1e-9);
  assert.equal(driverOf(c, wheel).id, ids.fan);
  const bat = fanBattery(c, ids.fan);
  assert.equal(bat.type, 'battery');
  assert.equal(bat.params.cells, 5);
  const batWires = c.wires.filter(w => w.a.part === bat.id || w.b.part === bat.id);
  assert.equal(batWires.length, 2);
  for (const w of batWires) assert.ok(w.a.part === ids.fan || w.b.part === ids.fan);
  const fanWires = c.wires.filter(w => w.a.part === ids.fan || w.b.part === ids.fan);
  assert.equal(fanWires.length, 2);
  assert.ok(c.parts.every(p => !p.preset));
  assert.ok(c.wires.every(w => !w.preset));
  // K 原地换成干簧管：导线不变
  const reedWires = c.wires.filter(w => w.a.part === ids.reed || w.b.part === ids.reed);
  assert.equal(reedWires.length, 3);
  checkLayout(c);
});

const signed = d => {
  let x = d % 360;
  if (x > 180) x -= 360;
  if (x <= -180) x += 360;
  return x;
};

// 推进一个 tick，记录显示器读数序列、干簧管接通沿/断开沿和累计转角。
function stepRec(ws, dt, rec) {
  const a0 = ws.mech.angle[rec.ids.wheel] ?? 0;
  const on0 = !!ws.mech.reed[rec.ids.reed];
  const next = tick(ws, dt);
  const a1 = next.mech.angle[rec.ids.wheel] ?? 0;
  rec.total += signed(a1 - a0);
  const on1 = !!next.mech.reed[rec.ids.reed];
  if (on1 && !on0) rec.on += 1;
  if (!on1 && on0) rec.off += 1;
  const v = next.result.parts[rec.ids.display]?.value;
  if (v !== rec.seq.at(-1)) rec.seq.push(v);
  return next;
}

function spin(ws, dt, seconds, rec) {
  const n = Math.round(seconds / dt);
  for (let k = 0; k < n; k++) ws = stepRec(ws, dt, rec);
  return ws;
}

// 一直转到累计转角 ≥ 3600°（再多转半个子步），断言计数恰好 0..9,0。
function spinTo3600(ws, dt, rec) {
  const h = dt / substeps(dt);
  let guard = 0;
  while (Math.abs(rec.total) < 3600 + 180 * h) {
    ws = stepRec(ws, dt, rec);
    assert.ok(++guard < 100000, 'never reached 3600°');
  }
  return ws;
}

const reversed = c => {
  const { fan } = idsOf(c);
  const swap = e => (e.part === fan ? { ...e, term: e.term === 'a' ? 'b' : 'a' } : e);
  return { ...c, rev: c.rev + 1, topoRev: c.topoRev + 1, wires: c.wires.map(w => ({ ...w, a: swap(w.a), b: swap(w.b) })) };
};

const assertTen = rec => {
  assert.deepEqual(rec.seq, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
  assert.equal(rec.on, 10);
  assert.equal(rec.off, 10);
};

for (const dt of [1 / 60, 0.1]) for (const dir of ['forward', 'reverse']) {
  test(`10 revolutions count 0..9,0 exactly (${dir}, dt=${dt})`, () => {
    let c = tachometerPreset();
    if (dir === 'reverse') c = reversed(c);
    const ids = idsOf(c);
    let ws = fresh(c);
    assert.notEqual(ws.mech.reed[ids.reed], true);
    assert.equal(ws.result.parts[ids.display].value, 0);
    const rec = { ids, total: 0, on: 0, off: 0, seq: [0] };
    ws = stepRec(ws, dt, rec);
    const first = signed(ws.mech.angle[ids.wheel] ?? 0);
    assert.ok(dir === 'forward' ? first > 0 : first < 0, `${first}`);
    ws = spinTo3600(ws, dt, rec);
    assertTen(rec);
  });
}

test('more cells spin the wheel faster', () => {
  const totals = [2, 5].map(cells => {
    const c0 = tachometerPreset();
    const ids = idsOf(c0);
    const bat = fanBattery(c0, ids.fan);
    const c = setParam(c0, bat.id, 'cells', cells);
    const rec = { ids, total: 0, on: 0, off: 0, seq: [0] };
    spin(fresh(c), 1 / 60, 1, rec);
    return rec.total;
  });
  assert.ok(totals[0] > 0 && totals[1] > 0, `${totals}`);
  assert.ok(totals[0] < totals[1], `${totals}`);
});

for (const dt of [1 / 60, 0.1]) {
  test(`stopping and restarting the fan mid-way does not lose or add counts (dt=${dt})`, () => {
    const c = tachometerPreset();
    const ids = idsOf(c);
    const fanWire = c.wires.find(w => w.a.part === ids.fan || w.b.part === ids.fan).id;
    const cut = removeWire(c, fanWire);
    let ws = fresh(c);
    const rec = { ids, total: 0, on: 0, off: 0, seq: [0] };
    const stop = () => {
      ws = settle(cut, ws.damage, ws.relays, ws.caps, ws.mech);
      const a = ws.mech.angle[ids.wheel];
      ws = spin(ws, dt, 2, rec);
      assert.equal(ws.mech.angle[ids.wheel], a);
    };
    const restart = () => {
      const a = ws.mech.angle[ids.wheel];
      ws = settle(c, ws.damage, ws.relays, ws.caps, ws.mech);
      ws = stepRec(ws, dt, rec);
      const moved = signed(ws.mech.angle[ids.wheel] - a);
      assert.ok(moved > 0 && moved <= 360 * dt + 1e-9, `${moved}`);
    };
    ws = spin(ws, dt, 3.25, rec);
    stop();
    restart();
    // 在一次接通沿刚出现时再停一次
    const onBefore = rec.on;
    let guard = 0;
    while (rec.on === onBefore) {
      ws = stepRec(ws, dt, rec);
      assert.ok(++guard < 10000);
    }
    assert.equal(ws.mech.reed[ids.reed], true);
    stop();
    restart();
    ws = spinTo3600(ws, dt, rec);
    assertTen(rec);
  });
}
