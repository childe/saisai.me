// 第 8 章：音乐转轮。风扇带着转轮转，粘在转轮上的磁铁扫过干簧管，接在干簧管上的音符就响。
import { brokenSet } from '../damage.js';
import { createCircuit } from '../circuit.js';
import { solve } from '../solve.js';
import { relayOnSet } from '../relay.js';
import { reedOnSet, anySpinning } from '../mech.js';
import { buzzerOn, ofType, result, noProgress, presetCircuit } from '../task-kit.js';

const LOG_MAX = 16;
const emptyLog = () => ({ rev: null, on: [], turn: 0, angle: 0, log: [] });

const soundingNotes = ws => {
  const br = brokenSet(ws.damage);
  return ofType(ws.circuit, 'note').filter(p => buzzerOn(ws.result, br, p.id));
};

// 记录音符「响起」（从不响变成响）的先后和当时转轮转过的总角度。
// 只记转轮正在转时的响起；电路一改就清空重记，免得前后两种接法拼成一首。
export function trackNotes(progress, ws) {
  const wheel = ofType(ws.circuit, 'wheel')[0];
  const angle = wheel ? ws.mech?.angle?.[wheel.id] ?? 0 : 0;
  const now = soundingNotes(ws);
  const on = now.map(p => p.id);
  if (progress.rev !== ws.circuit.rev) return { rev: ws.circuit.rev, on, turn: 0, angle, log: [] };
  const step = ((angle - progress.angle + 540) % 360) - 180;
  const turn = progress.turn + step;
  let log = progress.log;
  if (anySpinning(ws.circuit, ws.result)) {
    const fresh = now.filter(p => !progress.on.includes(p.id)).map(p => ({ id: p.id, note: p.params.note, turn }));
    if (fresh.length) log = [...log, ...fresh].slice(-LOG_MAX);
  }
  return { ...progress, on, turn, angle, log };
}

// 最后两圈是不是一直在循环唱 notes；从哪个音开始都算。
export function playsLoop(log, notes) {
  const n = notes.length;
  if (log.length < 2 * n) return false;
  const tail = log.slice(-2 * n).map(e => e.note);
  return notes.some((_, k) => tail.every((x, i) => x === notes[(i + k) % n]));
}

// 按顺序唱 notes 的关。wrong(log) 可以给更具体的提示。
const songCheck = (notes, wrong = () => null) => (progress, ws) => {
  const next = trackNotes(progress, ws);
  if (playsLoop(next.log, notes)) return result(true, next);
  if (next.log.length < 2 * notes.length) return result(false, next);
  return result(false, next, wrong(next.log) ?? `刚才唱的是 ${next.log.slice(-notes.length).map(e => e.note).join(' ')}，顺序还不对`);
};

// 转轮、风扇、风扇的电池。风扇在转轮正下方 3 格，上面和左右留给干簧管。转轮排第一个，id 是 p1。
const WX = 30, WY = 14;
const DRIVE = [['W', 'wheel', WX, WY], ['F', 'motor', WX, WY + 3], ['FB', 'battery', WX, WY + 6, { cells: 2 }]];
const FAN_WIRES = [['FB.p', 'F.a'], ['FB.n', 'F.b']];
const magnetAt = ang => ['M', 'magnet', WX, WY, { wheel: 'p1', r: 2, ang }];
// 顺时针依次经过：左、上、右。
const REEDS = [['R1', 'reed', WX - 3, WY - 1, {}, { rot: 1 }], ['R2', 'reed', WX, WY - 3], ['R3', 'reed', WX + 3, WY - 1, {}, { rot: 1 }]];

const singer = () => presetCircuit(
  [...DRIVE, magnetAt(90), ...REEDS, ['B', 'battery', 22, 5, { cells: 1 }, { rot: 2 }],
    ['N1', 'note', 22, 15, { note: '1' }, { rot: 2 }], ['N2', 'note', 38, 7, { note: '2' }], ['N3', 'note', 39, 15, { note: '3' }]],
  [['B.p', 'R2.a', { via: [[28, 5]] }], ['R1.a', 'R2.a'], ['R2.a', 'R3.a', { via: [[28, 9], [33, 9]] }],
    ['R1.b', 'N1.p'], ['R2.b', 'N2.p', { via: [[32, 7]] }], ['R3.b', 'N3.p'],
    ['B.n', 'N1.n'], ['N2.n', 'N3.n', { via: [[41, 7]] }], ['N1.n', 'N3.n', { via: [[20, 23], [41, 23]] }]],
);

// 一根干簧管（左边）接一个音符，每圈响一次。
const oneNote = () => presetCircuit(
  [...DRIVE, magnetAt(90), ['R', 'reed', WX - 3, WY, {}, { rot: 1 }], ['B', 'battery', 22, 7, { cells: 1 }, { rot: 2 }],
    ['N', 'note', 22, 16, { note: '1' }, { rot: 2 }]],
  [...FAN_WIRES, ['B.p', 'R.a', { via: [[27, 7]] }], ['R.b', 'N.p'], ['B.n', 'N.n']],
);

const TURNS = 3;
const MANY = 4;
// 连着 MANY 次响起，相邻两次之间转轮转过 120°–240°。
function evenlyTwice(progress, ws) {
  const next = trackNotes(progress, ws);
  const log = next.log.slice(-MANY - 1);
  if (log.length <= MANY || log.some(e => e.note !== log[0].note)) return result(false, next);
  const gaps = log.slice(1).map((e, i) => Math.abs(e.turn - log[i].turn));
  if (gaps.every(g => g >= 120 && g <= 240)) return result(true, next);
  return result(false, next, gaps.some(g => g < 120) ? '一圈不止响一次了。让两次隔得一样远，正好隔半圈' : null);
}

export const CH8 = [
  {
    id: 50, chapter: 8, name: '磁铁开关', goal: '用磁铁靠近干簧管，让音符响起来',
    how: '干簧管是怕磁铁的开关：磁铁靠近就接通，拿开就断开。',
    palette: { battery: 1, reed: 1, note: 1, magnet: 1 },
    preset: () => createCircuit(), initProgress: noProgress,
    check(progress, ws) {
      const br = brokenSet(ws.damage);
      const notes = soundingNotes(ws);
      if (!notes.length) return result(false, progress);
      const open = solve(ws.circuit, br, { on: relayOnSet(ws.relays), reeds: new Set(), caps: ws.caps?.v ?? {} });
      const byReed = reedOnSet(ws.mech).size > 0 && open.ok && notes.some(p => !buzzerOn(open, br, p.id));
      return result(byReed, progress, byReed ? null : '音符没靠磁铁也在响。让电流先经过干簧管');
    },
  },
  {
    id: 51, chapter: 8, name: '转一圈响一次', goal: '让转轮带着磁铁转，每转一圈音符响一次',
    how: '把磁铁放到转轮边上，它会粘住。干簧管放在磁铁会经过的地方。',
    palette: { battery: 1, reed: 1, note: 1, magnet: 1 }, lockPreset: true,
    preset: () => presetCircuit(DRIVE, FAN_WIRES), initProgress: emptyLog,
    check(progress, ws) {
      const next = trackNotes(progress, ws);
      return result(next.log.length >= TURNS, next);
    },
  },
  {
    id: 52, chapter: 8, name: '唱 1 2 3', goal: '给三根干簧管各接一个音符，让转轮按顺序唱 1 2 3',
    how: '选中音符可以改音高。看清磁铁先经过哪一根干簧管。',
    palette: { battery: 1, note: 3 }, lockPreset: true,
    preset: () => presetCircuit([...DRIVE, magnetAt(90), ...REEDS], FAN_WIRES), initProgress: emptyLog,
    check: songCheck(['1', '2', '3']),
  },
  {
    id: 53, chapter: 8, name: '倒着唱', goal: '给风扇接上电池，让转轮倒着唱 3 2 1',
    palette: {}, lockPreset: true, preset: singer, initProgress: emptyLog,
    check: songCheck(['3', '2', '1'], log => (playsLoop(log, ['1', '2', '3']) ? '唱成 1 2 3 了。让风扇反着转' : null)),
  },
  {
    id: 54, chapter: 8, name: '一圈响两次', goal: '风扇不变快，让音符每圈响两次，间隔一样长',
    palette: { magnet: 1, reed: 1 }, lockPreset: true, preset: oneNote, initProgress: emptyLog, check: evenlyTwice,
  },
  {
    id: 55, chapter: 8, name: '两只老虎', goal: '唱出《两只老虎》第一句：1 2 3 1',
    how: '四根干簧管围着转轮放，彼此隔开一点，不然两个音会一起响。',
    palette: { battery: 1, reed: 4, note: 4 }, lockPreset: true,
    preset: () => presetCircuit([...DRIVE, magnetAt(90)], FAN_WIRES), initProgress: emptyLog,
    check: songCheck(['1', '2', '3', '1']),
  },
];
