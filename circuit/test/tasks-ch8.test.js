import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS, evaluateTask } from '../lib/tasks.js';
import { createEditor, reduce } from '../lib/editor.js';
import { playsLoop } from '../lib/tasks/ch8-music.js';
import { checkLayout } from './layout.js';

const T = id => TASKS.find(t => t.id === id);
const play = (s, ...as) => as.reduce(reduce, s);
const open = id => play(createEditor(), { type: 'setMode', mode: 'task' }, { type: 'chooseTask', index: TASKS.indexOf(T(id)) });
const run = (s, secs) => { for (let t = 0; t < secs; t += 1 / 30) s = reduce(s, { type: 'tick', dt: 1 / 30 }); return s; };
const of = (s, type) => s.task.circuit.parts.filter(p => p.type === type);
const end = str => { const [part, term] = str.split('.'); return { part, term }; };
const wire = (s, a, b) => {
  const n = s.task.circuit.wires.length;
  s = reduce(s, { type: 'connect', from: end(a), to: end(b) });
  assert.equal(s.task.circuit.wires.length, n + 1, `${a} - ${b}`);
  return s;
};
// 放一个元件，返回 [state, id]
const put = (s, partType, x, y, { rot = 0, note } = {}) => {
  const n = s.task.circuit.parts.length;
  s = reduce(s, { type: 'place', partType, x, y });
  assert.equal(s.task.circuit.parts.length, n + 1, partType);
  const id = s.task.circuit.parts.at(-1).id;
  for (let i = 0; i < rot; i++) s = reduce(s, { type: 'rotate', id });
  if (note) s = reduce(s, { type: 'setParam', id, key: 'note', value: note });
  return [s, id];
};
// 每根干簧管接一个音符
const sing = (s, reeds, notes) => {
  let b;
  [s, b] = put(s, 'battery', 60, 40);
  reeds.forEach((r, i) => {
    let n;
    [s, n] = put(s, 'note', 60, 10 + i * 5, { note: notes[i] });
    s = wire(wire(wire(s, `${b}.p`, `${r}.a`), `${r}.b`, `${n}.p`), `${n}.n`, `${b}.n`);
  });
  return s;
};

test('playsLoop: last two rounds match a rotation of the loop', () => {
  const log = str => [...str].map(note => ({ note }));
  assert.ok(playsLoop(log('312312'), ['1', '2', '3']));
  assert.ok(!playsLoop(log('321321'), ['1', '2', '3']));
  assert.ok(!playsLoop(log('12312'), ['1', '2', '3']));
  assert.ok(playsLoop(log('11231123'), ['1', '2', '3', '1']));
});

test('presets are laid out cleanly and nothing passes at the start', () => {
  for (const id of [50, 51, 52, 53, 54, 55]) {
    checkLayout(T(id).preset());
    assert.equal(run(open(id), 8).task.passed, false, `${id}`);
  }
});

test('50: magnet closes the reed and the note sounds; note wired straight to the battery does not pass', () => {
  let s = open(50), r, m;
  [s, r] = put(s, 'reed', 30, 10);
  s = sing(s, [r], ['1']);
  assert.equal(s.task.passed, false);
  [s, m] = put(s, 'magnet', 30, 11);
  assert.ok(m && s.task.passed);

  let d = open(50), b, n;
  [d, b] = put(d, 'battery', 20, 20);
  [d, n] = put(d, 'note', 30, 10);
  d = wire(wire(d, `${b}.p`, `${n}.p`), `${n}.n`, `${b}.n`);
  [d, r] = put(d, 'reed', 50, 10);
  [d] = put(d, 'magnet', 50, 11);
  assert.equal(d.task.passed, false);
});

test('51: magnet on the wheel sounds the note once a turn; a loose magnet does not', () => {
  let s = open(51), r;
  const w = of(s, 'wheel')[0];
  [s, r] = put(s, 'reed', w.x, w.y - 3);
  s = sing(s, [r], ['1']);
  const [loose] = put(s, 'magnet', w.x, w.y - 4);
  assert.equal(run(loose, 8).task.passed, false);
  [s] = put(s, 'magnet', w.x - 2, w.y);
  assert.equal(run(s, 1).task.passed, false);
  assert.ok(run(s, 8).task.passed);
});

test('52: 1 2 3 in order passes; other orders do not', () => {
  const reeds = s => of(s, 'reed').map(p => p.id);
  let s = open(52);
  assert.ok(run(sing(s, reeds(s), ['1', '2', '3']), 10).task.passed);
  s = open(52);
  const bad = run(sing(s, reeds(s), ['1', '3', '2']), 10);
  assert.equal(bad.task.passed, false);
  assert.match(bad.task.hint, /刚才唱的是/);
});

test('changing the circuit throws away notes heard before', () => {
  let s = open(52);
  s = run(sing(s, of(s, 'reed').map(p => p.id), ['1', '3', '2']), 6);
  assert.ok(s.task.progress.log.length >= 3);
  s = reduce(s, { type: 'setParam', id: of(s, 'note')[0].id, key: 'note', value: '5' });
  assert.equal(s.task.progress.log.length, 0);
});

test('53: fan wired one way sings 3 2 1, the other way gives a hint', () => {
  const s = open(53);
  const fan = of(s, 'motor')[0].id;
  const bat = of(s, 'battery').find(b => !s.task.circuit.wires.some(w => w.a.part === b.id || w.b.part === b.id)).id;
  const fwd = run(wire(wire(s, `${bat}.p`, `${fan}.a`), `${bat}.n`, `${fan}.b`), 10);
  const rev = run(wire(wire(s, `${bat}.n`, `${fan}.a`), `${bat}.p`, `${fan}.b`), 10);
  assert.equal(fwd.task.passed, false);
  assert.match(fwd.task.hint, /反着转/);
  assert.ok(rev.task.passed);
});

test('54: a second magnet opposite, or a second reed opposite, both pass; close together does not', () => {
  const s = open(54);
  const w = of(s, 'wheel')[0], reed = of(s, 'reed')[0], note = of(s, 'note')[0];
  const mag = of(s, 'magnet')[0].params.ang;
  // 磁铁一放就粘住，角度按相对转轮算；开局转角是 0。
  const at = deg => [Math.round(w.x + 2 * Math.cos(deg * Math.PI / 180)), Math.round(w.y + 2 * Math.sin(deg * Math.PI / 180))];
  assert.ok(run(put(s, 'magnet', ...at(mag + 180))[0], 10).task.passed);
  assert.equal(run(put(s, 'magnet', ...at(mag + 90))[0], 10).task.passed, false);
  let r, t;
  assert.equal(reed.x - w.x, -3);
  [t, r] = put(s, 'reed', w.x + 3, w.y, { rot: 1 });
  t = wire(wire(t, `${r}.a`, `${reed.id}.a`), `${r}.b`, `${note.id}.p`);
  assert.ok(run(t, 10).task.passed);
});

test('55: four reeds sing 1 2 3 1; a wrong order does not pass', () => {
  let s = open(55);
  const w = of(s, 'wheel')[0];
  const ids = [];
  for (const [dx, dy, rot] of [[-3, 1, 1], [-1, -3, 0], [2, -2, 0], [3, 1, 1]]) {
    let r;
    [s, r] = put(s, 'reed', w.x + dx, w.y + dy, { rot });
    ids.push(r);
  }
  assert.ok(run(sing(s, ids, ['1', '2', '3', '1']), 12).task.passed);
  assert.equal(run(sing(s, ids, ['1', '3', '2', '1']), 12).task.passed, false);
});

test('dragging a loose magnet past the reeds does not pass 51', () => {
  let s = open(51), r, m;
  [s, r] = put(s, 'reed', 60, 25);
  s = sing(s, [r], ['1']);
  [s, m] = put(s, 'magnet', 50, 25);
  for (let k = 0; k < 6; k++) {
    s = run(reduce(s, { type: 'move', id: m, x: 60, y: 26 }), 0.2);
    s = run(reduce(s, { type: 'move', id: m, x: 50, y: 26 }), 0.2);
  }
  assert.equal(s.task.passed, false);
  assert.ok(evaluateTask(T(51), s.task.progress, s.task));
});
