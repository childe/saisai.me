import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, PART_TYPES, defaultParams, isValidParam } from '../lib/parts.js';
import { NOTES, NOTE_ROWS, noteFreq } from '../lib/notes.js';
import { packCircuit, unpackCircuit } from '../lib/share.js';
import { drawPart } from '../lib/drawings.js';
import { chipOutputs } from '../lib/chip-output.js';
import { createEditor, reduce } from '../lib/editor.js';
import { buzzerVolumes, partPanelHtml } from '../view.js';
import { createBuzzer } from '../sound.js';
import { makeDef, makeCircuit, chipsOf } from './chip-helpers.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.05, `${a} vs ${b}`);
const open = circuit => reduce(createEditor(), { type: 'loadShared', circuit });
const single = (cells, note, flip = false) => makeCircuit({
  parts: [['p1', 'battery', 10, 10, 0, { cells }], ['p2', 'note', 20, 10, 0, { note }]],
  wires: flip ? [['p1.p', 'p2.n'], ['p2.p', 'p1.n']] : [['p1.p', 'p2.p'], ['p2.n', 'p1.n']],
});

test('21 notes: low, middle, high', () => {
  assert.equal(NOTES.length, 21);
  assert.deepEqual(NOTE_ROWS.map(([, r]) => r.length), [7, 7, 7]);
  assert.deepEqual(PARTS.note.params.note.options, NOTES);
  assert.equal(defaultParams('note').note, '1');
  assert.equal(PART_TYPES.indexOf('note'), PART_TYPES.indexOf('buzzer') + 1);
  for (const bad of ['0', '+8', '-0', 1, '']) assert.equal(isValidParam('note', 'note', bad), false);
});

test('pitches: major scale, 1 = C4, each row one octave apart', () => {
  near(noteFreq('1'), 261.63);
  near(noteFreq('6'), 440);
  near(noteFreq('-1'), 130.81);
  near(noteFreq('+7'), 987.77);
  const f = NOTE_ROWS.flatMap(([, r]) => r).map(noteFreq);
  for (let k = 1; k < f.length; k++) assert.ok(f[k] > f[k - 1]);
});

test('rings only when powered the right way round', () => {
  const v = buzzerVolumes(open(single(1, '+5')));
  assert.deepEqual(Object.keys(v), ['note:+5']);
  assert.ok(v['note:+5'].volume > 0.9);
  assert.equal(buzzerVolumes(open(single(1, '+5', true)))['note:+5'].volume, 0);
});

test('share link keeps the pitch and rejects bad ones', () => {
  const packed = JSON.parse(JSON.stringify(packCircuit(single(1, '-3'))));
  assert.equal(unpackCircuit(packed).parts[1].params.note, '-3');
  packed.p[1][5].note = '+8';
  assert.equal(unpackCircuit(packed), null);
});

test('note inside a chip rings and shows on the chip', () => {
  const def = makeDef({ id: 'kNt', pins: [['p2', 'p', 'l'], ['p2', 'n', 'r']], parts: [['p2', 'note', 0, 0, 0, { note: '3' }]] });
  const s = open(makeCircuit({
    parts: [['p1', 'battery', 10, 10], ['p9', 'chip', 30, 10, 0, { ref: 'kNt' }]],
    wires: [['p1.p', 'p9.1'], ['p9.2', 'p1.n']], chips: chipsOf(def),
  }));
  assert.ok(buzzerVolumes(s)['note:3'].volume > 0.9);
  assert.ok(chipOutputs(s.free.circuit, s.free.result, s.free.damage).get('p9').volume > 0.9);
});

test('drawing: dots mark the octave, digit stays upright when rotated', () => {
  const draw = (note, rot, style) => drawPart({ id: 'X', type: 'note', x: 0, y: 0, rot, params: { note } }, style, { volume: 0 });
  for (const style of ['cartoon', 'symbol']) {
    assert.match(draw('+5', 0, style), /data-octave="1"/);
    assert.match(draw('-5', 0, style), /data-octave="-1"/);
    assert.doesNotMatch(draw('5', 0, style), /data-octave/);
    // 数字由 drawPart 统一转正，音符自己只把点转回上方：两者各转一次。
    const turned = draw('+5', 2, style);
    assert.match(turned, /<circle data-octave="1"[^>]*transform="rotate\(-180\)"/);
    assert.equal(turned.match(/<text[^>]*rotate\(/g).length, 2); // 数字和 + 号
    assert.doesNotMatch(turned, /<g transform="rotate/);
    assert.match(drawPart({ id: 'X', type: 'note', x: 0, y: 0, rot: 0, params: { note: '5' } }, style, { volume: 1 }), /class="waves"/);
  }
});

test('sound: each pitch has its own oscillators; mute and power-off silence them', () => {
  const gains = [], oscs = [];
  const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; } });
  class AC {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    createOscillator() { const o = { frequency: param(), connect() {}, start() {} }; oscs.push(o); return o; }
    createGain() { const g = { gain: param(), connect(to) { g.to = to; } }; gains.push(g); return g; }
    createBufferSource() { return { connect() {}, start() {} }; }
    createBuffer() { return {}; }
  }
  globalThis.AudioContext = AC;
  try {
    const b = createBuzzer();
    b.unlock();
    const outs = () => gains.filter(g => g.to instanceof Object && !g.to.gain).map(g => g.gain.value);
    b.update({ 'note:1': { volume: 1 }, 'note:5': { volume: 1 } }, false);
    assert.equal(outs().filter(v => v > 0).length, 2);
    assert.ok(oscs.some(o => Math.abs(o.frequency.value - noteFreq('5')) < 1e-6));
    b.update({ 'note:1': { volume: 1 } }, false);
    assert.equal(outs().filter(v => v > 0).length, 1);
    b.update({ 'note:1': { volume: 1 } }, true);
    assert.equal(outs().filter(v => v > 0).length, 0);
    b.update({ 'note:99': { volume: 1 } }, false);
  } finally { delete globalThis.AudioContext; }
});

// 转轮在 (40,30)，风扇带动，一块磁铁；上下左右各一根干簧管，离轮心 3 格，各接一个音符。
test('music box: one turn of the wheel plays 1 2 3 1', () => {
  const at = [[43, 30], [40, 33], [37, 30], [40, 27]];
  const parts = [['p1', 'battery', 10, 10], ['p2', 'motor', 40, 28], ['p3', 'wheel', 40, 30],
    ['p4', 'magnet', 40, 30, 0, { wheel: 'p3', r: 2, ang: 315 }]];
  const wires = [['p1.p', 'p2.a'], ['p2.b', 'p1.n']];
  ['1', '2', '3', '1'].forEach((note, k) => {
    const r = `p${5 + k}`, z = `p${9 + k}`;
    parts.push([r, 'reed', ...at[k]], [z, 'note', 70, 10 + k * 5, 0, { note }]);
    wires.push(['p1.p', `${r}.a`], [`${r}.b`, `${z}.p`], [`${z}.n`, 'p1.n']);
  });
  let s = open(makeCircuit({ parts, wires }));
  const heard = [];
  let prev = '';
  for (let t = 0; t < 3.4; t += 1 / 60) {
    s = reduce(s, { type: 'tick', dt: 1 / 60 });
    const on = Object.entries(buzzerVolumes(s)).filter(([, v]) => v.volume > 0).map(([k]) => k.slice(5)).join('&');
    if (on && on !== prev) heard.push(on);
    prev = on;
  }
  assert.deepEqual(heard, ['1', '2', '3', '1']);
});

test('panel: octave buttons keep the digit, digit buttons keep the octave', () => {
  const s = open(single(1, '+5'));
  const html = partPanelHtml(s, s.free, s.free.circuit.parts[1]);
  const vals = [...html.matchAll(/data-value='"([^"]+)"'/g)].map(m => m[1]);
  assert.deepEqual(vals, ['-5', '5', '+5', '+1', '+2', '+3', '+4', '+5', '+6', '+7']);
  assert.equal([...html.matchAll(/btn on"/g)].length, 2);
});
