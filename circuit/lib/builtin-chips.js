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

// —— 计数开关（3 档）：第 41 关 count3-preset.js 加上两根答案线。——
// 引脚 → 原关卡里连到的全部内部接线点：
//   +   ← BAT.p：M2.com（K.b 是外部按钮的）
//   按  ← K.a：PM1.x、PM2.y → 补内部导线 PM1.x → PM2.y，引脚指 PM1.x
//   −   ← BAT.n：M1.x、Q2b.x → 补内部导线 M1.x → Q2b.x，引脚指 M1.x（D.g 是外部显示器的）
// 三个出口直接取现有触点网络，不加继电器（数只会是 0、1、2，现1、现2 不会同时吸合）：
//   出1 = Q2b.nc（现1 常闭 → 现2 常闭，只有数是 0 时接到正极）；出2 = Q1.no（现1 吸合）；出3 = Q2a.no（现2 吸合）
const COUNT3 = builtinDef({
  id: 'bCount3', name: '计数开关（3 档）', icon: 2, color: 0, note: NOTE_2,
  parts: [
    ['PQ1', 'relay', 20, 11, {}, { tag: '按', rot: 1 }],
    ['Q1', 'relay', 24, 11, {}, { tag: '现1', rot: 1 }],
    ['PM1', 'relay', 28, 11, {}, { tag: '按', rot: 1 }],
    ['M1', 'relay', 32, 11, {}, { tag: '下1', rot: 1 }],
    ['Q2b', 'relay', 18, 30, {}, { tag: '现2', rot: 3 }],
    ['PQ2', 'relay', 22, 30, {}, { tag: '按', rot: 3 }],
    ['Q2a', 'relay', 26, 30, {}, { tag: '现2', rot: 3 }],
    ['PM2', 'relay', 30, 30, {}, { tag: '按', rot: 3 }],
    ['M2', 'relay', 34, 30, {}, { tag: '下2', rot: 3 }],
  ],
  wires: [
    // 正极：公共端母线
    ['Q1.com', 'Q2a.com', { via: [[24, 18], [26, 18]] }],
    ['Q2a.com', 'M1.com', { via: [[26, 18], [32, 18]] }],
    ['M1.com', 'M2.com', { via: [[32, 18], [34, 18]] }],
    // 自锁：「现」的常开触点经「按」的常闭触点回到自己的线圈
    ['PQ1.nc', 'Q1.no', { via: [[19, 15], [25, 15]] }],
    ['PQ2.nc', 'Q2a.no', { via: [[23, 24], [25, 24]] }],
    // 「下」的数送到两个「按」的常开触点
    ['PQ1.no', 'PM1.no', { via: [[21, 17], [29, 17]] }],
    ['PM1.no', 'M1.no', { via: [[29, 17], [33, 17]] }],
    ['PQ2.no', 'PM2.no', { via: [[21, 20], [29, 20]] }],
    ['PM2.no', 'M2.no', { via: [[29, 20], [33, 20]] }],
    // 「按」的公共端各接一个线圈
    ['PQ1.com', 'Q1.y', { via: [[20, 16], [22, 16], [22, 9]] }],
    ['PM1.com', 'M1.y', { via: [[28, 16], [30, 16], [30, 9]] }],
    ['PQ2.com', 'Q2a.x', { via: [[22, 21], [24, 21], [24, 32]] }],
    ['PM2.com', 'M2.x', { via: [[30, 21], [32, 21], [32, 32]] }],
    // 下1 的条件：最左「现2」常闭 → 下1 旁边「按」的常闭
    ['Q2b.nc', 'PM1.nc', { via: [[19, 22], [27, 22]] }],
    // 两个「现2」的线圈串联
    ['Q2a.y', 'Q2b.y', { via: [[27, 34], [19, 34]] }],
    // 「按」引脚 → 上下两串「按」的线圈
    ['PM1.x', 'PM2.y', { via: [[29, 5], [40, 5], [40, 36], [31, 36]] }],
    ['PM1.y', 'PQ1.x', { via: [[27, 7], [21, 7]] }],
    ['PM2.x', 'PQ2.y', { via: [[29, 35], [23, 35]] }],
    // 地线：上面一条、下面一条，在右边连成一个网络
    ['PQ1.y', 'M1.x', { via: [[19, 4], [33, 4]] }],
    ['Q1.x', 'M1.x', { via: [[25, 8], [33, 8]] }],
    ['M1.x', 'Q2b.x', { via: [[33, 4], [42, 4], [42, 38], [17, 38]] }],
    ['PQ2.x', 'Q2b.x', { via: [[21, 38], [17, 38]] }],
    ['M2.y', 'Q2b.x', { via: [[35, 38], [17, 38]] }],
    // 答案线：现1.no → 下2 旁边「按」的常闭；现1.nc → 最左「现2」的公共端
    ['Q1.no', 'PM2.nc', { via: [[25, 19], [31, 19]] }],
    ['Q1.nc', 'Q2b.com', { via: [[23, 23], [18, 23]] }],
  ],
  pins: [
    ['+', 'M2.com', 'l'],
    ['按', 'PM1.x', 'l'],
    ['出1', 'Q2b.nc', 'r'],
    ['出2', 'Q1.no', 'r'],
    ['出3', 'Q2a.no', 'r'],
    ['−', 'M1.x', 'b'],
  ],
});

// —— 计数器（0–9）：第 42 关 counter-preset.js，连线拓扑和继电器分组照搬。——
// 排法和关卡一样两排：上排转 90°（线圈朝上），下排转 270°（线圈朝下），触点都朝中间，每排从左到右保持原来的顺序。
// 关卡里继电器间隔 4 格、横跨 56 格，转 90° 后放不进画布，所以间隔压到 3 格；只在「按」和它右边那个继电器之间留 4 格，
// 让「按」的公共端到线圈的竖线从中间穿过去。上排比下排右移 2 格，和关卡一样错开。
// 拐点由布线脚本排好后写死：每根线都有自己独占的一段（拆开后点得中），不同网络的线不重叠、不穿过别的接线点。
// 引脚 → 原关卡里连到的全部内部接线点：
//   +       ← BAT.p：M2.com（K.b 是外部按钮的）
//   按      ← K.a：PM1.x、PM2.y → 补内部导线 PM1.x → PM2.y，引脚指 PM1.x
//   −       ← BAT.n：M1.x、M2.y → 补内部导线 M1.x → M2.y，引脚指 M1.x（D.g 是外部显示器的）
//   1/2/4/8 ← D.i1/i2/i4/i8：Q1a.no、Q2a.no、Q4a.no、Q8a.no
// 电池 4 节：最长的一串线圈（6 个）也有 30 mA 以上，够吸合。
const COUNTER = builtinDef({
  id: 'bCounter', name: '计数器（0–9）', icon: 6, color: 4, note: '接 4 节电池。别和灯共用电池，灯会烧',
  parts: [
    ['Q1f', 'relay', 2, 8, {}, { tag: '现1', rot: 1 }],
    ['Q8b', 'relay', 5, 8, {}, { tag: '现8', rot: 1 }],
    ['Q1d', 'relay', 8, 8, {}, { tag: '现1', rot: 1 }],
    ['Q1c', 'relay', 11, 8, {}, { tag: '现1', rot: 1 }],
    ['Q1e', 'relay', 14, 8, {}, { tag: '现1', rot: 1 }],
    ['Q1b', 'relay', 17, 8, {}, { tag: '现1', rot: 1 }],
    ['PQ8', 'relay', 20, 8, {}, { tag: '按', rot: 1 }],
    ['Q8a', 'relay', 24, 8, {}, { tag: '现8', rot: 1 }],
    ['PM8', 'relay', 27, 8, {}, { tag: '按', rot: 1 }],
    ['M8', 'relay', 31, 8, {}, { tag: '下8', rot: 1 }],
    ['PQ1', 'relay', 34, 8, {}, { tag: '按', rot: 1 }],
    ['Q1a', 'relay', 38, 8, {}, { tag: '现1', rot: 1 }],
    ['PM1', 'relay', 41, 8, {}, { tag: '按', rot: 1 }],
    ['M1', 'relay', 45, 8, {}, { tag: '下1', rot: 1 }],
    ['Q2e', 'relay', 0, 30, {}, { tag: '现2', rot: 3 }],
    ['Q4c', 'relay', 3, 30, {}, { tag: '现4', rot: 3 }],
    ['Q2f', 'relay', 6, 30, {}, { tag: '现2', rot: 3 }],
    ['Q4b', 'relay', 9, 30, {}, { tag: '现4', rot: 3 }],
    ['Q2d', 'relay', 12, 30, {}, { tag: '现2', rot: 3 }],
    ['Q2c', 'relay', 15, 30, {}, { tag: '现2', rot: 3 }],
    ['Q2b', 'relay', 18, 30, {}, { tag: '现2', rot: 3 }],
    ['PQ4', 'relay', 21, 30, {}, { tag: '按', rot: 3 }],
    ['Q4a', 'relay', 25, 30, {}, { tag: '现4', rot: 3 }],
    ['PM4', 'relay', 28, 30, {}, { tag: '按', rot: 3 }],
    ['M4', 'relay', 32, 30, {}, { tag: '下4', rot: 3 }],
    ['PQ2', 'relay', 35, 30, {}, { tag: '按', rot: 3 }],
    ['Q2a', 'relay', 39, 30, {}, { tag: '现2', rot: 3 }],
    ['PM2', 'relay', 42, 30, {}, { tag: '按', rot: 3 }],
    ['M2', 'relay', 46, 30, {}, { tag: '下2', rot: 3 }],
  ],
  wires: [
    ['Q8b.com', 'Q4b.com', { via: [[5, 17], [9, 17]] }],
    ['Q4b.com', 'Q8a.com', { via: [[9, 18], [24, 18]] }],
    ['Q8a.com', 'Q4a.com', { via: [[24, 14], [25, 14]] }],
    ['Q4a.com', 'M8.com', { via: [[25, 22], [31, 22]] }],
    ['M8.com', 'M4.com', { via: [[31, 13], [32, 13]] }],
    ['M4.com', 'Q1a.com', { via: [[32, 16], [38, 16]] }],
    ['Q1a.com', 'Q2a.com', { via: [[38, 22], [39, 22]] }],
    ['Q2a.com', 'M1.com', { via: [[39, 15], [45, 15]] }],
    ['M1.com', 'M2.com', { via: [[45, 15], [46, 15]] }],
    ['PQ1.nc', 'Q1a.no', { via: [[33, 12], [39, 12]] }],
    ['PQ2.nc', 'Q2a.no', { via: [[36, 24], [38, 24]] }],
    ['PQ4.nc', 'Q4a.no', { via: [[22, 24], [24, 24]] }],
    ['PQ8.nc', 'Q8a.no', { via: [[19, 12], [25, 12]] }],
    ['PQ1.no', 'PM1.no', { via: [[35, 13], [42, 13]] }],
    ['PM1.no', 'M1.no', { via: [[42, 12], [46, 12]] }],
    ['PQ2.no', 'PM2.no', { via: [[34, 27], [41, 27]] }],
    ['PM2.no', 'M2.no', { via: [[41, 25], [45, 25]] }],
    ['PQ4.no', 'PM4.no', { via: [[20, 27], [27, 27]] }],
    ['PM4.no', 'M4.no', { via: [[27, 25], [31, 25]] }],
    ['PQ8.no', 'PM8.no', { via: [[21, 11], [28, 11]] }],
    ['PM8.no', 'M8.no', { via: [[28, 11], [32, 11]] }],
    ['Q1a.nc', 'PM1.nc', { via: [[37, 11], [40, 11]] }],
    ['Q1b.com', 'Q8a.nc', { via: [[17, 15], [23, 15]] }],
    ['Q1b.no', 'Q2b.com', { via: [] }],
    ['Q2c.com', 'Q1b.nc', { via: [[15, 17], [16, 17]] }],
    ['Q2c.no', 'Q2b.nc', { via: [[14, 27], [19, 27]] }],
    ['Q2b.nc', 'PM2.nc', { via: [[19, 26], [43, 26]] }],
    ['Q1c.com', 'Q4a.nc', { via: [[11, 16], [26, 16]] }],
    ['Q1c.no', 'Q2d.com', { via: [] }],
    ['Q1d.com', 'Q4b.no', { via: [] }],
    ['Q2e.com', 'Q1d.no', { via: [[0, 14], [9, 14]] }],
    ['Q2e.nc', 'Q1d.nc', { via: [[1, 23], [7, 23]] }],
    ['Q1d.nc', 'Q2d.no', { via: [[7, 23], [11, 23]] }],
    ['Q2d.no', 'PM4.nc', { via: [[11, 23], [29, 23]] }],
    ['Q8b.no', 'Q1e.com', { via: [[6, 11], [14, 11]] }],
    ['Q4c.com', 'Q8b.nc', { via: [[3, 17], [4, 17]] }],
    ['Q1f.com', 'Q4c.no', { via: [] }],
    ['Q1f.no', 'Q2f.com', { via: [[3, 15], [6, 15]] }],
    ['Q2f.no', 'Q1e.nc', { via: [[5, 21], [13, 21]] }],
    ['Q1e.nc', 'PM8.nc', { via: [[13, 13], [26, 13]] }],
    ['PQ1.com', 'Q1a.y', { via: [[34, 11], [36, 11], [36, 4], [37, 4]] }],
    ['PQ2.com', 'Q2a.x', { via: [[35, 25], [37, 25], [37, 34], [38, 34]] }],
    ['PQ4.com', 'Q4a.x', { via: [[21, 25], [23, 25], [23, 33], [24, 33]] }],
    ['PQ8.com', 'Q8a.y', { via: [[20, 14], [22, 14], [22, 2], [23, 2]] }],
    ['PM1.com', 'M1.y', { via: [[41, 11], [43, 11], [43, 5], [44, 5]] }],
    ['PM2.com', 'M2.x', { via: [[42, 27], [44, 27], [44, 33], [45, 33]] }],
    ['PM4.com', 'M4.x', { via: [[28, 27], [30, 27], [30, 33], [31, 33]] }],
    ['PM8.com', 'M8.y', { via: [[27, 13], [29, 13], [29, 5], [30, 5]] }],
    ['Q1d.y', 'Q1f.x', { via: [[7, 3], [3, 3]] }],
    ['Q8a.x', 'Q8b.x', { via: [[25, 5], [6, 5]] }],
    ['Q1c.y', 'Q1d.x', { via: [[10, 3], [9, 3]] }],
    ['Q1e.y', 'Q1c.x', { via: [[13, 3], [12, 3]] }],
    ['Q1b.y', 'Q1e.x', { via: [[16, 3], [15, 3]] }],
    ['Q1a.x', 'Q1b.x', { via: [[39, 1], [18, 1]] }],
    ['PM8.y', 'PQ8.x', { via: [[26, 3], [21, 3]] }],
    ['PQ1.y', 'PM8.x', { via: [[33, 3], [28, 3]] }],
    ['PM1.y', 'PQ1.x', { via: [[40, 5], [35, 5]] }],
    ['Q2f.x', 'Q2e.y', { via: [[5, 33], [1, 33]] }],
    ['Q4b.x', 'Q4c.y', { via: [[8, 34], [4, 34]] }],
    ['Q2d.x', 'Q2f.y', { via: [[11, 33], [7, 33]] }],
    ['Q4a.y', 'Q4b.y', { via: [[26, 35], [10, 35]] }],
    ['Q2c.x', 'Q2d.y', { via: [[14, 33], [13, 33]] }],
    ['Q2b.x', 'Q2c.y', { via: [[17, 33], [16, 33]] }],
    ['Q2a.y', 'Q2b.y', { via: [[40, 36], [19, 36]] }],
    ['PM4.x', 'PQ4.y', { via: [[27, 37], [22, 37]] }],
    ['PQ2.x', 'PM4.y', { via: [[34, 35], [29, 35]] }],
    ['PM2.x', 'PQ2.y', { via: [[41, 33], [36, 33]] }],
    ['Q1f.y', 'Q8b.y', { via: [[1, 5], [4, 5]] }],
    ['Q8b.y', 'PQ8.y', { via: [[4, 4], [19, 4]] }],
    ['PQ8.y', 'M8.x', { via: [[19, 4], [32, 4]] }],
    ['M8.x', 'M1.x', { via: [[32, 2], [46, 2]] }],
    ['Q2e.x', 'Q4c.x', { via: [[-1, 34], [2, 34]] }],
    ['Q4c.x', 'PQ4.x', { via: [[2, 37], [20, 37]] }],
    ['PQ4.x', 'M4.y', { via: [[20, 34], [33, 34]] }],
    ['M4.y', 'M2.y', { via: [[33, 37], [47, 37]] }],
    ['PM1.x', 'PM2.y', { via: [[42, 4], [49, 4], [49, 34], [43, 34]] }],
    ['M1.x', 'M2.y', { via: [[46, 5], [48, 5], [48, 33], [47, 33]] }],
  ],
  pins: [
    ['+', 'M2.com', 'l'],
    ['按', 'PM1.x', 'l'],
    ['1', 'Q1a.no', 'r'],
    ['2', 'Q2a.no', 'r'],
    ['4', 'Q4a.no', 'r'],
    ['8', 'Q8a.no', 'r'],
    ['−', 'M1.x', 'b'],
  ],
});

// —— 闪烁器：第 46 关 flasherPreset（第 45 关「自己闪的灯」的闪光电路），去掉电池。——
// 正极 → com，nc → 电阻 → 电容∥线圈：线圈吸合后 nc 断开，电容放电撑一会儿再释放，周而复始。
// 关卡用 0.5 F；2 节电池下 30 s 只翻 3 次，这里换成 0.1 F：灭约 0.85 s、亮约 2.2 s。
// 引脚 → 原关卡里连到的全部内部接线点：
//   +  ← B.p：K.com
//   −  ← B.n：C.b（K.y 已经由内部导线 K.y → C.b 连在同一网络）
//   出 = K.no（继电器吸合时接正极）
const FLASHER = builtinDef({
  id: 'bFlasher', name: '闪烁器', icon: 4, color: 1, note: NOTE_2,
  parts: [
    ['K', 'relay', 24, 12],
    ['R', 'resistor', 34, 13, { ohms: 47 }],
    ['C', 'capacitor', 18, 12, { farads: 0.1 }, { rot: 1 }],
  ],
  wires: [
    ['K.nc', 'R.a'],
    ['R.b', 'C.a', { via: [[38, 13], [38, 8], [18, 8]] }],
    ['K.x', 'C.a', { via: [[20, 11], [20, 10]] }],
    ['K.y', 'C.b', { via: [[20, 13], [20, 14]] }],
  ],
  pins: [
    ['+', 'K.com', 'l'],
    ['出', 'K.no', 'r'],
    ['−', 'C.b', 'b'],
  ],
});

// —— 延时器：第 44 关「延时关灯」（关卡没有预置电路，照 test/tasks-ch7.test.js 的 delayCircuit 搭）。——
// 电容并在线圈上：「入」断开后电容放电，线圈还能吸住几秒。
// 引脚 → 原关卡里连到的全部内部接线点：
//   入 ← 开关那头：K.x、C.a（由内部导线连成一个网络）
//   −  ← B.n：K.y、C.b（同上）
//   +  ← B.p：K.com
//   出 = K.no
const DELAY = builtinDef({
  id: 'bDelay', name: '延时器', icon: 8, color: 6, note: NOTE_2,
  parts: [
    ['K', 'relay', 24, 12, {}, { tag: '延时' }],
    ['C', 'capacitor', 18, 12, { farads: 0.1 }, { rot: 1 }],
  ],
  wires: [
    ['K.x', 'C.a', { via: [[20, 11], [20, 10]] }],
    ['K.y', 'C.b', { via: [[20, 13], [20, 14]] }],
  ],
  pins: [
    ['+', 'K.com', 'l'],
    ['入', 'K.x', 'l'],
    ['出', 'K.no', 'r'],
    ['−', 'K.y', 'b'],
  ],
});

const ALL = [LATCH, TOGGLE, COUNT3, COUNTER, FLASHER, DELAY];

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
