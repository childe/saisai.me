// 转速表示例（也是测试用的参考摆法）：第 42 关的计数器，按钮换成干簧管，旁边一个被风扇带动、粘着磁铁的转轮。
//
// 干簧管在 K 原来的位置 (77, 5)；转轮在它正下方 3 格 (77, 8)；磁铁粘在半径 2 格处，转角 0 时在背向干簧管的一侧
// （轮心正下方，离干簧管 5 格），所以打开时干簧管是断开的。风扇在转轮左边 3 格，由单独的 5 节电池直接驱动，
// 和计数器不共用任何节点；风扇、电池竖着放在计数器右上角的空地里，两根导线都是横线。
import { counterPreset } from './tasks/counter-preset.js';
import { addPart, addWire } from './circuit.js';

const REED_AT = [77, 5];
const WHEEL_AT = [77, 8];
const FAN_AT = [74, 8];
const FAN_BAT_AT = [70, 8];

function add(c, type, [x, y], fields = {}) {
  const r = addPart(c, type, x, y);
  const circuit = { ...r.circuit, parts: r.circuit.parts.map(p => (p.id === r.id ? { ...p, ...fields, params: { ...p.params, ...fields.params } } : p)) };
  return { circuit, id: r.id };
}

function wire(c, a, b) {
  const r = addWire(c, a, b);
  if (!r) throw new Error(`tachometerPreset: 导线 ${a.part}.${a.term} - ${b.part}.${b.term} 加不上`);
  return r.circuit;
}

export function tachometerPreset() {
  const base = counterPreset();
  const strip = ({ preset, ...rest }) => rest;
  let c = {
    ...base,
    parts: base.parts.map(p => {
      const q = strip(p);
      return q.type === 'button' ? { ...q, type: 'reed', params: {} } : q;
    }),
    wires: base.wires.map(strip),
  };
  const reed = c.parts.find(p => p.type === 'reed');
  if (!reed || reed.x !== REED_AT[0] || reed.y !== REED_AT[1]) throw new Error('tachometerPreset: 按钮不在预期位置');

  let r = add(c, 'wheel', WHEEL_AT);
  c = r.circuit;
  const wheel = r.id;
  // 干簧管在轮心正上方（270°），磁铁放在 90°，N 极朝外。
  r = add(c, 'magnet', WHEEL_AT, { rot: 1, params: { wheel, r: 2, ang: 90 } });
  c = r.circuit;
  r = add(c, 'motor', FAN_AT, { rot: 1 });
  c = r.circuit;
  const fan = r.id;
  r = add(c, 'battery', FAN_BAT_AT, { rot: 1, params: { cells: 5 } });
  c = r.circuit;
  const bat = r.id;
  c = wire(c, { part: bat, term: 'p' }, { part: fan, term: 'a' });
  c = wire(c, { part: fan, term: 'b' }, { part: bat, term: 'n' });
  return c;
}
