// 模块的「输出」：把模块里灯、LED、蜂鸣器的求解结果汇总到顶层模块实例上（光、声、坏）。
// 求解在展开后的电路上做，模块里零件的 id 是「<实例 id>/<内部 id>」，嵌套时继续往下拼。
import { expand } from './chips.js';
import { partVisual } from './viewmodel.js';
import { LED_COLORS } from './drawings.js';

const LAMP_COLOR = '#ffd84d';

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hex2 = v => Math.round(v).toString(16).padStart(2, '0');

// 加法混色：权重 min(glow, 1)，各通道加起来再整体放大到最亮通道 255；亮度取最大的 glow。
export function mixGlow(items) {
  const sum = [0, 0, 0];
  let glow = 0;
  for (const { glow: g, color } of items) {
    if (!(g > 0)) continue;
    glow = Math.max(glow, g);
    const w = Math.min(g, 1);
    rgb(color).forEach((c, k) => { sum[k] += w * c; });
  }
  const top = Math.max(...sum);
  if (!(glow > 0) || !(top > 0)) return { glow: 0, color: null };
  return { glow, color: `#${sum.map(c => hex2((c / top) * 255)).join('')}` };
}

// 每个顶层模块实例一项：{ glow, color, volume, broken }；broken 是坏掉的展开 id（含保险丝），按字典序。
export function chipOutputs(circuit, result, damage) {
  const out = new Map();
  const tops = circuit.parts.filter(p => p.type === 'chip');
  if (!tops.length) return out;
  const lights = new Map(tops.map(p => [p.id, []]));
  for (const p of tops) out.set(p.id, { glow: 0, color: null, volume: 0, broken: [] });
  const ok = !!result?.ok;
  for (const q of expand(circuit).parts) {
    const slash = q.id.indexOf('/');
    if (slash < 0) continue;
    const o = out.get(q.id.slice(0, slash));
    if (!o) continue;
    if (damage?.broken?.[q.id]) o.broken.push(q.id);
    if (q.type !== 'lamp' && q.type !== 'led' && q.type !== 'buzzer') continue;
    const vis = partVisual(q, ok ? result.parts[q.id] : undefined, damage, ok);
    if (q.type === 'buzzer') o.volume = Math.max(o.volume, vis.volume);
    else lights.get(q.id.slice(0, slash)).push({ glow: vis.glow, color: q.type === 'lamp' ? LAMP_COLOR : LED_COLORS[q.params.color] ?? LED_COLORS.red });
  }
  for (const [id, o] of out) {
    Object.assign(o, mixGlow(lights.get(id)));
    o.broken.sort();
  }
  return out;
}
