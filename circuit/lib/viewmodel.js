// 求解结果 → 视觉参数（光晕、转速、音量、电流点速度、读数文字、色环）。
import { PHYS } from './parts.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fin = v => (Number.isFinite(v) ? v : 0);

export function formatReading(x, unit) {
  if (!Number.isFinite(x)) return '--';
  let s = x.toFixed(2);
  if (s === '-0.00') s = '0.00';
  return `${s} ${unit}`;
}

// relays：工作区的继电器状态，只用来画铁片位置（vis.on）；mech：机械状态，干簧管接通时 vis.on。
export function partVisual(part, reading, damage, ok, relays, mech) {
  const burnt = !!damage?.broken?.[part.id];
  const alarm = !!damage?.alarm?.[part.id];
  const on = part.type === 'reed' ? !!mech?.reed?.[part.id] : !!relays?.on?.[part.id];
  const vis = { glow: 0, burnt, alarm, spin: 0, volume: 0, charge: 0, text: null, stale: !ok, on };
  const isMeter = part.type === 'ammeter' || part.type === 'voltmeter';
  if (!ok || !reading) {
    if (isMeter) vis.text = '--';
    if (part.type === 'display') vis.text = '-';
    return vis;
  }
  const v = fin(reading.v), i = fin(reading.i), p = fin(reading.p);
  switch (part.type) {
    case 'lamp':
      vis.glow = burnt || p < PHYS.LAMP_LIT_P ? 0 : clamp(p / PHYS.LAMP_P_RATED, 0, 2);
      break;
    case 'led':
      vis.glow = burnt || i < PHYS.LED_LIT_A ? 0 : clamp(i / 0.02, 0, 1.5);
      break;
    case 'battery': // 能量箱通电时抖动
      vis.energized = Math.abs(i) >= 0.001;
      break;
    case 'motor': // 封顶：电压太高时转一圈不到一帧，风扇看着像停了
      vis.spin = clamp(v, -12, 12);
      break;
    case 'buzzer':
    case 'note':
      vis.volume = v > 0 && i >= 0.001 ? clamp(i / 0.03, 0, 1) : 0;
      // 油门：音量 30mA 就封顶了（1 节电池），发动机声要再按电流往上提转速，4 节电池（120mA）踩到底。
      vis.drive = vis.volume > 0 ? clamp(i / 0.12, 0, 1) : 0;
      break;
    case 'ammeter':
      vis.text = formatReading(reading.i, 'A');
      break;
    case 'voltmeter':
      vis.text = formatReading(reading.v, 'V');
      break;
    case 'capacitor': // 竖条：电压到 CAP_FULL_V 算满
      vis.charge = clamp(Math.abs(v) / PHYS.CAP_FULL_V, 0, 1);
      break;
    case 'display': // 0–15 显示数字
      vis.text = !Number.isFinite(reading.value) ? '-' : String(reading.value);
      break;
    default:
  }
  return vis;
}

// 电流小点的速度只取这几档：电容充放电时电流每帧都在变，连续的速度会让导线每帧重建、小点停住。
const FLOW_SPEEDS = [20, 30, 45, 70, 100, 150, 250, 400];

export function wireFlow(reading, ok) {
  if (!ok || !reading || !Number.isFinite(reading.i) || Math.abs(reading.i) < 0.001) return null;
  const raw = clamp(Math.abs(reading.i) * 200, 20, 400);
  const speed = FLOW_SPEEDS.reduce((a, b) => (Math.abs(Math.log(b / raw)) < Math.abs(Math.log(a / raw)) ? b : a));
  return { speed, dir: reading.i > 0 ? 1 : -1 };
}

const BAND_COLORS = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'];

export function resistorBands(ohms) {
  let mult = 0;
  let n = Math.round(ohms);
  while (n >= 100) { n = Math.round(n / 10); mult++; }
  if (n < 10) return [BAND_COLORS[0], BAND_COLORS[n], BAND_COLORS[0]];
  return [BAND_COLORS[Math.floor(n / 10)], BAND_COLORS[n % 10], BAND_COLORS[mult]];
}
