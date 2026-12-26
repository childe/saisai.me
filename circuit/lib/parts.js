// 元件目录：端点、端点本地网格坐标、参数定义、物理常数。

export const PHYS = Object.freeze({
  V_CELL: 1.5,
  R_CELL: 0.1,
  R_WIRE: 1e-3,
  R_CLOSED: 1e-3,
  GMIN: 1e-9,
  LAMP_R: 10,
  LAMP_P_RATED: 0.9,
  LAMP_BURN_P: 1.8,
  LAMP_LIT_P: 0.045,
  HOLD_S: 0.6,
  SHORT_A: 3,
  LED_IS: 1e-12,
  LED_VN: 0.0869,
  LED_BURN_A: 0.030,
  LED_LIT_A: 0.001,
  MOTOR_R: 5,
  BUZZER_R: 50,
  RHEO_R: 50,
  AMMETER_R: 0.01,
  VOLTMETER_R: 1e7,
  RELAY_R: 30,
  RELAY_PULL_A: 0.02,
  RELAY_RELEASE_A: 0.01,
  RELAY_DELAY: 0.05,
  DISPLAY_R: 1000,
  DISPLAY_ON_V: 0.75,
  CAP_H: 1e-3,
  CAP_REST_A: 1e-6,
  CAP_FULL_V: 3,
  // 机械层：距离单位是格（元件中心之间的欧氏距离）。
  REED_ON_D: 1.5,
  REED_OFF_D: 2,
  WHEEL_DRIVE_D: 3,
  MAGNET_STICK_D: 2,
  WHEEL_V_PER_REV: 5,
  WHEEL_MAX_REV: 1,
  WHEEL_STEP_DEG: 10,
  // 风扇端电压低于它按 0 算：吸收 GMIN 残余（100 节电池断路约 1.5e-6V）和电容静止时的残余（CAP_REST_A × MOTOR_R = 5e-6V）。
  WHEEL_V_EPS: 1e-4,
});

// 元件栏按这个顺序排，同类放一起：电源｜开关｜用电器｜电阻和保护｜电表｜磁和机械。
export const PART_TYPES = Object.freeze([
  'battery',
  'switch', 'button', 'spdt', 'dpdt', 'relay',
  'lamp', 'led', 'motor', 'buzzer', 'display',
  'resistor', 'rheostat', 'capacitor', 'fuse',
  'ammeter', 'voltmeter',
  'magnet', 'reed', 'compass', 'wheel',
]);

const two = (t0, t1) => ({ terms: [t0, t1], termPos: { [t0]: [-2, 0], [t1]: [2, 0] } });

export const PARTS = Object.freeze({
  // presets：面板上的快捷档；节数本身是 min–max 的整数，用加减按钮调。
  battery: {
    label: '电池', ...two('p', 'n'),
    params: { cells: { default: 1, min: 1, max: 100, int: true, presets: [1, 2, 4, 10, 50, 100] } }, lever: false,
  },
  lamp: { label: '小灯泡', ...two('a', 'b'), params: {}, lever: false },
  switch: { label: '开关', ...two('a', 'b'), params: { closed: { default: false, options: [false, true] } }, lever: true },
  led: { label: 'LED', ...two('a', 'k'), params: { color: { default: 'red', options: ['red', 'green', 'blue', 'yellow'] } }, lever: false },
  resistor: { label: '电阻', ...two('a', 'b'), params: { ohms: { default: 220, options: [10, 47, 100, 220, 470, 1000] } }, lever: false },
  motor: { label: '小风扇', ...two('a', 'b'), params: {}, lever: false },
  buzzer: { label: '蜂鸣器', ...two('p', 'n'), params: { sound: { default: 'beep', options: ['beep', 'moto', 'siren', 'bird'] } }, lever: false },
  rheostat: {
    label: '滑动变阻器', terms: ['a', 'b', 'w'], termPos: { a: [-2, 0], b: [2, 0], w: [0, -2] },
    params: { pos: { default: 0.5, min: 0, max: 1 } }, lever: false,
  },
  spdt: {
    label: '单刀双掷开关', terms: ['c', 'a', 'b'], termPos: { c: [-2, 0], a: [2, -1], b: [2, 1] },
    params: { to: { default: 'a', options: ['a', 'b'] } }, lever: true,
  },
  ammeter: { label: '电流表', ...two('p', 'n'), params: {}, lever: false },
  voltmeter: { label: '电压表', ...two('p', 'n'), params: {}, lever: false },
  fuse: { label: '保险丝', ...two('a', 'b'), params: { rating: { default: 1, options: [0.5, 1, 2] } }, lever: false },
  // groups：元件内部互相连通的端点分组；没写就是全部端点一组。
  // body、leverRect：比通用触控区大或位置不同的元件自己的本体、拨片矩形（本地网格坐标）。
  relay: {
    label: '继电器', terms: ['x', 'y', 'com', 'no', 'nc'],
    termPos: { x: [-2, -1], y: [-2, 1], com: [2, 0], no: [2, -1], nc: [2, 1] },
    groups: [['x', 'y'], ['com', 'no', 'nc']], params: {}, lever: false,
    body: { x0: -1.6, x1: 1.6, y0: -1.35, y1: 1.35 },
  },
  button: { label: '按钮', ...two('a', 'b'), params: { pressed: { default: false, options: [false, true] } }, lever: true },
  dpdt: {
    label: '双刀双掷开关', terms: ['c1', 'a1', 'b1', 'c2', 'a2', 'b2'],
    termPos: { c1: [-2, -1], a1: [2, -2], b1: [2, -1], c2: [-2, 1], a2: [2, 1], b2: [2, 2] },
    groups: [['c1', 'a1', 'b1'], ['c2', 'a2', 'b2']],
    params: { to: { default: 'a', options: ['a', 'b'] } }, lever: true,
    body: { x0: -1.5, x1: 1.3, y0: -2.3, y1: 2.3 }, leverRect: { x0: -0.6, x1: 0.6, y0: -0.6, y1: 0.6 },
  },
  display: {
    label: '数字显示器', terms: ['i1', 'i2', 'i4', 'i8', 'g'],
    termPos: { i1: [-2, -2], i2: [-2, -1], i4: [-2, 0], i8: [-2, 1], g: [0, 2] }, params: {}, lever: false,
    body: { x0: -1.1, x1: 1.1, y0: -2.3, y1: 1.45 },
  },
  capacitor: { label: '电容', ...two('a', 'b'), params: { farads: { default: 0.5, options: [0.1, 0.5, 1] } }, lever: false },
  // 磁和机械：mech 元件没有端点、不参与求解，靠画布上的距离起作用。
  // 磁铁粘在转轮上时：wheel 是转轮 id，r 是绑定半径，ang 是相对转轮的角度（度）；自由磁铁 wheel 为空。
  magnet: {
    label: '磁铁', terms: [], termPos: {}, groups: [],
    params: {
      wheel: { default: '', pattern: /^(p\d+)?$/ },
      r: { default: 2, options: [1, 2] },
      ang: { default: 0, min: 0, max: 359, int: true },
    },
    lever: false, mech: true, body: { x0: -1, x1: 1, y0: -0.4, y1: 0.4 },
  },
  reed: { label: '干簧管', ...two('a', 'b'), params: {}, lever: false },
  compass: {
    label: '指南针', terms: [], termPos: {}, groups: [], params: {}, lever: false, mech: true,
    body: { x0: -1, x1: 1, y0: -1, y1: 1 },
  },
  wheel: {
    label: '转轮', terms: [], termPos: {}, groups: [], params: {}, lever: false, mech: true,
    body: { x0: -2.2, x1: 2.2, y0: -2.2, y1: 2.2 },
  },
  // 连接点：只有一个端点、没有本体，不出现在元件栏里。
  node: { label: '连接点', terms: ['o'], termPos: { o: [0, 0] }, params: {}, lever: false },
});

// 导线电阻：分割、合并出来的导线带 r，其余用默认值。
export function wireR(w) {
  return w.r ?? PHYS.R_WIRE;
}

export function defaultParams(type) {
  const def = PARTS[type];
  if (!def) return {};
  const out = {};
  for (const [k, d] of Object.entries(def.params)) out[k] = d.default;
  return out;
}

export function isValidParam(type, key, value) {
  const def = PARTS[type]?.params?.[key];
  if (!def) return false;
  if (def.pattern) return typeof value === 'string' && def.pattern.test(value);
  if (def.options) return def.options.includes(value);
  return typeof value === 'number' && Number.isFinite(value) && value >= def.min && value <= def.max &&
    (!def.int || Number.isInteger(value));
}
