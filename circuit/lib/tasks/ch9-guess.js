// 第 9 章：猜模块。三个外观一样的模块，里面各藏一块真实电路，用给的工具测一测，再从候选里选。
// 候选两两之间都能用本关的工具测出区别（见 tasks-ch9.test.js）。
import { guessTask } from '../task-kit.js';

// 只有两个连接点：w 为真时中间有导线。
const link = (name, w) => ({ name, parts: [['a', 'node', -2, 0], ['b', 'node', 2, 0]], wires: w ? [['a.o', 'b.o']] : [], pins: ['a.o', 'b.o'] });
const one = (name, type, params, [a, b]) => ({ name, parts: [['P', type, 0, 0, params]], wires: [], pins: [`P.${a}`, `P.${b}`] });

const WIRE = link('一根导线', true);
const OPEN = link('没连上', false);
const RES = one('电阻', 'resistor', { ohms: 10 }, ['a', 'b']);
const LAMP = one('小灯泡', 'lamp', {}, ['a', 'b']);
const cells = n => one(`${n} 节电池`, 'battery', { cells: n }, ['p', 'n']);

// 两个线圈端点在左（1、2），两个触点在右（3、4）。
const relay = (name, contact) => ({ name, parts: [['K', 'relay', 0, 0]], wires: [], pins: ['K.x', 'K.y', 'K.com', `K.${contact}`] });

export const CH9 = [
  guessTask({
    id: 56, name: '通不通', goal: '三个模块里面各是什么？接上电池和灯试一试',
    how: '让电流从电池出来，穿过模块，再穿过灯，回到电池。看灯有多亮。',
    palette: { battery: 1, lamp: 1 }, star: 'res',
    modules: { wire: WIRE, res: RES, open: OPEN, lamp: LAMP },
  }),
  guessTask({
    id: 57, name: '正着反着', goal: '三个模块里面各是什么？正着接一次，再反着接一次',
    how: '看模块自己会不会发光、出声。把电池两头对调，再看一次。',
    palette: { battery: 1, lamp: 1 }, star: 'led',
    modules: {
      led: {
        name: '一个 LED', parts: [['D', 'led', -3, 0, { color: 'red' }], ['R', 'resistor', 3, 0, { ohms: 100 }]],
        wires: [['D.k', 'R.a']], pins: ['D.a', 'R.b'],
      },
      leds: {
        name: '两个反着接的 LED',
        parts: [['D', 'led', -3, 0, { color: 'red' }], ['E', 'led', -3, 3, { color: 'green' }, { rot: 2 }], ['R', 'resistor', 3, 0, { ohms: 100 }]],
        wires: [['D.k', 'R.a'], ['D.a', 'E.k'], ['D.k', 'E.a']], pins: ['D.a', 'R.b'],
      },
      lamp: LAMP,
      buzzer: one('蜂鸣器', 'buzzer', {}, ['p', 'n']),
    },
  }),
  guessTask({
    id: 58, name: '谁有电', goal: '三个模块里面各是什么？这次没有电池给你用',
    how: '电压表的两头接在模块的 1 和 2 上，读数就是它的电压。一节电池是 1.5 V。',
    palette: { lamp: 1, voltmeter: 1 }, star: 'bat1',
    modules: { bat1: cells(1), bat2: cells(2), bat3: cells(3), res: RES },
  }),
  guessTask({
    id: 59, name: '慢慢变', goal: '三个模块里面各是什么？接好以后别急，多看一会儿',
    how: '让电流穿过模块再穿过灯，盯着灯看几秒钟。',
    palette: { battery: 1, lamp: 1 }, star: 'cap',
    modules: { cap: one('电容', 'capacitor', { farads: 0.5 }, ['a', 'b']), res: RES, wire: WIRE, open: OPEN },
  }),
  guessTask({
    id: 60, name: '怕磁铁', goal: '三个模块里面各是什么？把磁铁放到模块上试试',
    how: '先接好电池和灯，再把磁铁拖到模块正中间，看灯有没有变。',
    palette: { battery: 1, lamp: 1, magnet: 1 }, star: 'reed',
    modules: {
      reed: one('干簧管', 'reed', {}, ['a', 'b']),
      reedRes: {
        name: '干簧管加电阻', parts: [['Q', 'reed', 0, 0], ['R', 'resistor', 6, 0, { ohms: 10 }]],
        wires: [['Q.b', 'R.a']], pins: ['Q.a', 'R.b'],
      },
      open: OPEN, wire: WIRE,
    },
  }),
  guessTask({
    id: 61, name: '四只脚', goal: '按钮能让 3 和 4 之间发生什么？猜猜三个模块里面是什么',
    how: '灯：电池正极接 3，4 接灯，灯的另一头接负极。按钮：正极接按钮，按钮另一头接 1，2 接负极。按一下、松开，看灯怎么变。',
    palette: { battery: 1, lamp: 1, button: 1 }, star: 'latch',
    modules: {
      no: relay('通电才接通的继电器', 'no'),
      nc: relay('通电就断开的继电器', 'nc'),
      // K 吸合后把 3 的电接回自己的线圈，松开按钮也不放；M 跟着 K 一起动，负责接通 3 和 4。
      latch: {
        name: '通一下就一直通的继电器', parts: [['K', 'relay', 0, 0], ['M', 'relay', 0, 6]],
        wires: [['K.no', 'K.x', { via: [[2, -3], [-2, -3]] }], ['K.x', 'M.x', { via: [[-4, -1], [-4, 5]] }], ['K.y', 'M.y', { via: [[-3, 1], [-3, 7]] }],
          ['K.com', 'M.com', { via: [[4, 0], [4, 6]] }]],
        pins: ['K.x', 'K.y', 'K.com', 'M.no'],
      },
      always: {
        name: '3 和 4 一直连着', parts: [['R', 'resistor', 0, -2, { ohms: 47 }], ['a', 'node', -2, 2], ['b', 'node', 2, 2]],
        wires: [['a.o', 'b.o']], pins: ['R.a', 'R.b', 'a.o', 'b.o'],
      },
    },
  }),
];
