import test from 'node:test';
import assert from 'node:assert/strict';
import { packCircuit, encodeCircuit, decodeCircuit, unpackDefs, SHORTLINK_MAX } from '../lib/share.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

async function raw(obj) {
  const buf = await new Response(new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  return Buffer.from(buf).toString('base64url');
}

const resDef = () => makeDef({
  id: 'kR', n: 2, icon: 3, color: 1,
  pins: [['p2', 'a', 'l'], ['p3', 'b', 'r']],
  parts: [['p2', 'resistor', -3, 0], ['p3', 'resistor', 3, 0, 1, { ohms: 470 }]],
  wires: [['p2.b', 'p3.a', [[0, 2]]]],
});
const outerDef = () => makeDef({
  id: 'kO', n: 3, pins: [['p1', '1', 'l'], ['p4', 'b', 'r']],
  parts: [['p1', 'chip', -2, 0, 0, { ref: 'kR' }], ['p4', 'capacitor', 5, 0]],
  wires: [['p1.2', 'p4.a']],
});
const sample = () => makeCircuit({
  parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 30, 10, 2, { ref: 'kO' }]],
  wires: [['p1.n', 'p9.1'], ['p9.2', 'p1.p', [[40, 10], [40, 20]]]],
  chips: { ...chipsOf(resDef(), outerDef()), kX: makeDef({ id: 'kX', pins: [], parts: [] }) },
});

test('shortlink limit is a constant', () => {
  assert.equal(SHORTLINK_MAX, 16000);
});

test('v1 links still decode', async () => {
  const v1 = { v: 1, n: 5, p: [['p1', 'battery', 10, 10, 0, { cells: 2 }], ['p2', 'lamp', 20, 10, 0, {}]], w: [['w3', 'p1.p'.split('.')[0], 'p', 'p2', 'a']] };
  const d = await decodeCircuit(await raw(v1));
  assert.ok(d);
  assert.equal(d.parts.length, 2);
  assert.equal(d.chips, undefined);
  assert.equal(packCircuit(d).v, 2);
  assert.equal(packCircuit(d).k, undefined);
  // v1 里不能有芯片
  const bad = { ...v1, p: [...v1.p, ['p4', 'chip', 30, 10, 0, { ref: 'kR' }]] };
  assert.equal(await decodeCircuit(await raw(bad)), null);
});

test('v2 round trip keeps chips', async () => {
  const c = sample();
  const packed = packCircuit(c);
  assert.equal(packed.v, 2);
  assert.deepEqual(packed.k.map(r => r[0]).sort(), ['kO', 'kR']);
  const d = await decodeCircuit(await encodeCircuit(c));
  assert.ok(d);
  assert.deepEqual(d.parts, c.parts);
  assert.deepEqual(d.wires, c.wires);
  assert.deepEqual(d.chips, chipsOf(resDef(), outerDef()));
});

const mutate = fn => {
  const o = packCircuit(sample());
  fn(o, Object.fromEntries(o.k.map(r => [r[0], r])));
  return o;
};

test('v2 rejects bad defs', async () => {
  const cases = {
    cycle: o => { const r = o.k.find(x => x[0] === 'kR'); r[6].push(['p5', 'chip', 0, 3, 0, { ref: 'kO' }]); r[5] = 9; },
    dangling: (o, k) => { k.kO[6][0][5] = { ref: 'kNope' }; },
    switchInside: (o, k) => { k.kR[6].push(['p5', 'switch', 0, 4, 0, {}]); k.kR[5] = 9; },
    badPinTerm: (o, k) => { k.kR[4][0] = ['p2', 'zz', 'l']; },
    badPinPart: (o, k) => { k.kR[4][0] = ['p8', 'a', 'l']; },
    badInnerChipPin: (o, k) => { k.kO[4][0] = ['p1', '7', 'l']; },
    badSide: (o, k) => { k.kR[4][0] = ['p2', 'a', 'x']; },
    dupPin: (o, k) => { k.kR[4][1] = ['p2', 'a', 'r']; },
    farCoord: (o, k) => { k.kR[6][0][2] = 999; },
    fracCoord: (o, k) => { k.kR[6][0][2] = 0.5; },
    zeroN: (o, k) => { k.kR[1] = 0; },
    badIcon: (o, k) => { k.kR[2] = 99; },
    badColor: (o, k) => { k.kR[3] = -1; },
    badId: (o, k) => { k.kR[0] = 'kR!'; },
    dupId: o => { o.k.push(o.k[0]); },
    innerIdTooBig: (o, k) => { k.kR[5] = 2; },
    badWireEnd: (o, k) => { k.kR[7][0][1] = 'p9'; },
    badParam: (o, k) => { k.kR[6][0][5] = { ohms: 3 }; },
    topRefMissing: o => { o.p[1][5] = { ref: 'kQ' }; },
    topChipExtraParam: o => { o.p[1][5] = { ref: 'kO', x: 1 }; },
    topBadPin: o => { o.w[0][4] = '5'; },
    notArray: o => { o.k = {}; },
  };
  assert.ok(await decodeCircuit(await raw(mutate(() => {}))), 'unmodified decodes');
  for (const [name, fn] of Object.entries(cases)) {
    assert.equal(await decodeCircuit(await raw(mutate(fn))), null, name);
  }
  assert.equal(unpackDefs('x'), null);
});

test('v2 rejects oversized chips before expanding', async () => {
  const defs = [makeDef({ id: 'k1', pins: [['p1', 'a', 'l']], parts: [['p1', 'resistor', 0, 0]] })];
  for (let j = 2; j <= 7; j++) {
    defs.push(makeDef({
      id: `k${j}`, pins: [['p1', '1', 'l']],
      parts: Array.from({ length: 10 }, (_, i) => [`p${i + 1}`, 'chip', 0, i * 4, 0, { ref: `k${j - 1}` }]),
    }));
  }
  const c = makeCircuit({ parts: [['p1', 'chip', 20, 20, 0, { ref: 'k7' }]], chips: chipsOf(...defs) });
  const t0 = Date.now();
  const code = await raw(packCircuit(c));
  assert.equal(await decodeCircuit(code), null);
  assert.ok(Date.now() - t0 < 1000);
});

test('chips holding lamp, led and buzzer survive a share link', async () => {
  const def = makeDef({
    id: 'kL', n: 4, pins: [['p1', 'a', 'l'], ['p3', 'n', 'r']],
    parts: [['p1', 'lamp', -4, 0], ['p2', 'led', 0, 0, 0, { color: 'green' }], ['p3', 'buzzer', 4, 0, 0, { sound: 'bird' }]],
    wires: [['p1.b', 'p2.a'], ['p2.k', 'p3.p']],
  });
  const c = makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 30, 10, 0, { ref: 'kL' }]],
    wires: [['p1.p', 'p9.1'], ['p9.2', 'p1.n', [[40, 10], [40, 20]]]],
    chips: chipsOf(def),
  });
  const back = await decodeCircuit(await encodeCircuit(c));
  assert.ok(back, 'decodes');
  const inner = back.chips.kL.circuit.parts;
  assert.deepEqual(inner.map(p => p.type), ['lamp', 'led', 'buzzer']);
  assert.equal(inner[1].params.color, 'green');
  assert.equal(inner[2].params.sound, 'bird');
});
