import test from 'node:test';
import assert from 'node:assert/strict';
import { packCircuit, unpackCircuit, encodeCircuit, decodeCircuit } from '../lib/share.js';
import { tachometerPreset } from '../lib/tachometer.js';
import { addPart } from '../lib/circuit.js';

const withFreeMagnet = () => {
  const c = tachometerPreset();
  const r = addPart(c, 'magnet', 40, 45);
  return { ...r.circuit, parts: r.circuit.parts.map(p => (p.id === r.id ? { ...p, rot: 2 } : p)) };
};

const pick = p => ({ x: p.x, y: p.y, rot: p.rot, params: p.params });

test('free magnet, bound magnet, reed and wheel survive a share round trip', async () => {
  const c = withFreeMagnet();
  const back = await decodeCircuit(await encodeCircuit(c));
  assert.ok(back);
  for (const t of ['magnet', 'reed', 'wheel']) {
    const a = c.parts.filter(p => p.type === t), b = back.parts.filter(p => p.type === t);
    assert.ok(a.length >= 1, t);
    assert.deepEqual(b.map(p => p.id), a.map(p => p.id), t);
    assert.deepEqual(b.map(pick), a.map(pick), t);
  }
  const mags = back.parts.filter(p => p.type === 'magnet');
  assert.ok(mags.some(p => p.params.wheel !== '') && mags.some(p => p.params.wheel === ''));
});

const boundRow = obj => obj.p.find(r => r[1] === 'magnet' && r[5].wheel !== '');

test('links whose magnet points at a missing part or a non-wheel are rejected', () => {
  const c = tachometerPreset();
  assert.ok(unpackCircuit(packCircuit(c)));
  const missing = packCircuit(c);
  const n = missing.n;
  // 找一个 < n 且不存在的零件 id
  const used = new Set(missing.p.map(r => r[0]));
  let k = 1;
  while (used.has(`p${k}`)) k++;
  assert.ok(k < n);
  boundRow(missing)[5] = { ...boundRow(missing)[5], wheel: `p${k}` };
  assert.equal(unpackCircuit(missing), null);
  const notWheel = packCircuit(c);
  const relayId = notWheel.p.find(r => r[1] === 'relay')[0];
  boundRow(notWheel)[5] = { ...boundRow(notWheel)[5], wheel: relayId };
  assert.equal(unpackCircuit(notWheel), null);
  const big = packCircuit(c);
  boundRow(big)[5] = { ...boundRow(big)[5], wheel: 'p999' };
  assert.equal(unpackCircuit(big), null);
});

test('bad magnet params are rejected', () => {
  const c = tachometerPreset();
  for (const bad of [{ r: 3 }, { ang: 360 }, { ang: 1.5 }, { wheel: 'x' }]) {
    const obj = packCircuit(c);
    const row = boundRow(obj);
    row[5] = { ...row[5], ...bad };
    assert.equal(unpackCircuit(obj), null, JSON.stringify(bad));
  }
});
