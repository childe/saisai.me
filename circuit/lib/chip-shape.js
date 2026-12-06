// 芯片外形：按定义的引脚算出接线点、本体尺寸。也是「零件信息」的统一入口（普通零件查 PARTS）。
import { PARTS } from './parts.js';

export const CHIP_ICONS = Object.freeze(['⭐', '🔔', '🚦', '🔁', '⚡', '🧠', '🎲', '🔒', '⏱️', '🌈', '🐢', '🚀']);
export const CHIP_COLORS = Object.freeze(['#ffd166', '#ef8a62', '#7bc8a4', '#6fa8dc', '#c39bd3', '#f4a6c1', '#b5c99a', '#bfbfbf']);

// 芯片名：玩家自己起，最多 8 个字；没起名字就显示「芯片 N」。
export const CHIP_NAME_MAX = 8;
export function cleanName(s) {
  if (typeof s !== 'string') return '';
  // 去掉控制字符（含换行），再去首尾空白，按字（码点）截到上限。
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  return [...t].slice(0, CHIP_NAME_MAX).join('').trim();
}
export const chipName = def => (def?.name ? def.name : `芯片 ${def?.n ?? ''}`.trim());
// 插进 HTML / SVG 文本前转义。
export const escapeText = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const SIDES = ['l', 'r', 't', 'b'];
const memo = new WeakMap();

// 一边 k 个引脚：沿边坐标 -floor((k-1)/2) + i。左右边沿 y，上下边沿 x。
export function chipShape(def) {
  const hit = memo.get(def);
  if (hit) return hit;
  const pins = Array.isArray(def?.pins) ? def.pins : [];
  const count = Object.fromEntries(SIDES.map(s => [s, 0]));
  for (const p of pins) if (Object.hasOwn(count, p.side)) count[p.side] += 1;
  const n = Math.max(0, ...Object.values(count));
  const half = Math.max(2, Math.ceil((n + 1) / 2));
  const seen = Object.fromEntries(SIDES.map(s => [s, 0]));
  const terms = [];
  const termPos = {};
  pins.forEach((p, j) => {
    const term = String(j + 1);
    terms.push(term);
    const side = Object.hasOwn(count, p.side) ? p.side : 'l';
    const k = count[side] || 1;
    const along = -Math.floor((k - 1) / 2) + seen[side]++;
    termPos[term] = side === 'l' ? [-half, along] : side === 'r' ? [half, along] : side === 't' ? [along, -half] : [along, half];
  });
  const body = { x0: -half + 0.4, x1: half - 0.4, y0: -half + 0.4, y1: half - 0.4 };
  const out = Object.freeze({ terms, termPos, body, half });
  if (def && typeof def === 'object') memo.set(def, out);
  return out;
}

const MISSING = Object.freeze({ terms: [], termPos: {}, lever: false, label: '芯片' });
const infoMemo = new WeakMap();

export function partInfo(part, chips) {
  if (part.type !== 'chip') return PARTS[part.type];
  const def = chips?.[part.params?.ref];
  if (!def || typeof def !== 'object') return MISSING;
  let info = infoMemo.get(def);
  if (!info) { info = Object.freeze({ ...chipShape(def), lever: false, label: '芯片' }); infoMemo.set(def, info); }
  return info;
}
