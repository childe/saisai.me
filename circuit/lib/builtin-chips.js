// 自带模块：用现有零件搭的真实电路，编号以 b 开头，定义只来自这张表（不进「我的模块」库，分享链接里只记编号）。
//
// 规矩：自带电路一旦上线就不改。要改电路就换一个新编号（例如 bToggle2），旧编号连同电路原样保留，
// 这样旧分享链接、旧库打开还是原来的样子。test/builtin-chips.test.js 用指纹锁住每块电路。
//
// 写法：零件行 [名字, type, x, y, params?, extra?]（extra 可带 tag、rot），导线行 [a, b, extra?]（端点写 '名字.端'，
// extra.via 是拐点），引脚行 [标签, '名字.端', side]。builtinDef 把名字换成 p1…、w…，并把原点挪到零件范围的中心。
// 模块不带电池：通过「+」「−」两个引脚接外面的电池。
import { defaultParams } from './parts.js';

export const isBuiltinId = id => typeof id === 'string' && id.startsWith('b');

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

export function builtinDef({ id, name, icon, color, note, pins, parts, wires }) {
  const ids = new Map();
  parts.forEach(([nm], i) => {
    if (ids.has(nm)) throw new Error(`builtinDef ${id}: 零件名 ${nm} 重复`);
    ids.set(nm, `p${i + 1}`);
  });
  const end = s => {
    const [nm, term] = s.split('.');
    if (!ids.has(nm)) throw new Error(`builtinDef ${id}: 没有零件 ${nm}`);
    return { part: ids.get(nm), term };
  };
  const xs = [], ys = [];
  for (const [, , x, y] of parts) { xs.push(x); ys.push(y); }
  for (const [, , extra = {}] of wires) for (const [x, y] of extra.via ?? []) { xs.push(x); ys.push(y); }
  const dx = -Math.round((Math.min(...xs) + Math.max(...xs)) / 2);
  const dy = -Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
  const ps = parts.map(([nm, type, x, y, params = {}, extra = {}]) => {
    const { rot = 0, ...rest } = extra;
    return { id: ids.get(nm), type, x: x + dx, y: y + dy, rot, params: { ...defaultParams(type), ...params }, ...rest };
  });
  const first = parts.length + 1;
  const ws = wires.map(([a, b, extra = {}], i) => {
    const w = { id: `w${first + i}`, a: end(a), b: end(b) };
    if (extra.via) w.via = extra.via.map(([x, y]) => [x + dx, y + dy]);
    return w;
  });
  const ps2 = pins.map(([, at, side]) => ({ ...end(at), side }));
  return deepFreeze({
    id, n: 0, icon, color, name, note,
    labels: pins.map(([label]) => label),
    pins: ps2,
    circuit: { nextId: first + wires.length, parts: ps, wires: ws },
  });
}

const NOTE_2 = '接 2 节电池';

// —— 锁存器：第 39 关「会记住的继电器」。关卡的「清零」常闭开关换成继电器「复」：「复」通电时它的常闭触点断开自锁。——
// 引脚 → 原关卡里连到的全部内部接线点：
//   +  ← BAT.p（经清零开关）：RR.com
//   设 ← K.b：R.y
//   复 ← （新加）：RR.y
//   出 ← L.a：R.no
//   −  ← BAT.n / L.b：R.x（RR.x 由内部导线连到同一网络）
const LATCH = builtinDef({
  id: 'bLatch', name: '锁存器', icon: 7, color: 3, note: NOTE_2,
  parts: [
    ['RR', 'relay', 14, 6, {}, { tag: '复' }],
    ['R', 'relay', 26, 12, {}, { tag: '继电器', rot: 1 }],
  ],
  wires: [
    ['RR.nc', 'R.com', { via: [[16, 18], [26, 18]] }],
    ['R.no', 'R.y', { via: [[27, 16], [23, 16], [23, 10]] }],
    ['R.x', 'RR.x', { via: [[27, 3], [10, 3], [10, 5]] }],
  ],
  pins: [
    ['+', 'RR.com', 'l'],
    ['设', 'R.y', 'l'],
    ['复', 'RR.y', 'l'],
    ['出', 'R.no', 'r'],
    ['−', 'R.x', 'b'],
  ],
});

// —— 翻转开关：第 40 关 toggle-preset.js 加上两根答案线。——
// 引脚 → 原关卡里连到的全部内部接线点（都只有一个，不用补线）：
//   +  ← BAT.p：M.com（K.b 是外部按钮的）
//   按 ← K.a：PM.x
//   出 ← D.i1：Q.no
//   −  ← BAT.n：M.x（D.g 是外部显示器的）
const TOGGLE = builtinDef({
  id: 'bToggle', name: '翻转开关', icon: 3, color: 2, note: NOTE_2,
  parts: [
    ['PQ', 'relay', 20, 11, {}, { tag: '按', rot: 1 }],
    ['Q', 'relay', 24, 11, {}, { tag: '现', rot: 1 }],
    ['PM', 'relay', 28, 11, {}, { tag: '按', rot: 1 }],
    ['M', 'relay', 32, 11, {}, { tag: '下', rot: 1 }],
  ],
  wires: [
    ['Q.com', 'M.com', { via: [[24, 18], [32, 18]] }],
    ['PQ.no', 'PM.no', { via: [[21, 17], [29, 17]] }],
    ['PM.no', 'M.no', { via: [[29, 17], [33, 17]] }],
    ['PQ.com', 'Q.y', { via: [[20, 16], [22, 16], [22, 9]] }],
    ['PM.com', 'M.y', { via: [[28, 16], [30, 16], [30, 9]] }],
    ['PM.y', 'PQ.x', { via: [[27, 7], [21, 7]] }],
    ['PQ.y', 'M.x', { via: [[19, 4], [33, 4]] }],
    ['Q.x', 'M.x', { via: [[25, 8], [33, 8]] }],
    // 答案线：现.no → 按（现）.nc（自锁）；现.nc → 按（下）.nc（下一个数 = 现在反过来）
    ['Q.no', 'PQ.nc', { via: [[25, 15], [19, 15]] }],
    ['Q.nc', 'PM.nc', { via: [[23, 14], [27, 14]] }],
  ],
  pins: [
    ['+', 'M.com', 'l'],
    ['按', 'PM.x', 'l'],
    ['出', 'Q.no', 'r'],
    ['−', 'M.x', 'b'],
  ],
});

const ALL = [LATCH, TOGGLE];

export const BUILTIN_ORDER = Object.freeze(ALL.map(d => d.id));
export const BUILTIN_CHIPS = Object.freeze(Object.fromEntries(ALL.map(d => [d.id, d])));

// 这些编号以及它们递归引用的自带定义；有任何一个不在自带表里返回 null。
export function builtinDefs(refs) {
  const out = {};
  const todo = [...refs];
  while (todo.length) {
    const id = todo.pop();
    if (Object.hasOwn(out, id)) continue;
    if (!Object.hasOwn(BUILTIN_CHIPS, id)) return null;
    out[id] = BUILTIN_CHIPS[id];
    for (const p of BUILTIN_CHIPS[id].circuit.parts) if (p.type === 'chip') todo.push(p.params.ref);
  }
  return out;
}
