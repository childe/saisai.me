// 芯片的画法：本体、图标、「芯片 N」、引脚和编号；只读查看芯片里面的电路。实物、符号两种画法相同。
import { chipShape, CHIP_ICONS, CHIP_COLORS, chipName, escapeText } from './chip-shape.js';
import { GRID, wirePoints, terminalPoint } from './geometry.js';
import { drawPart } from './drawings.js';

const INK = '#3a2e25';
const r1 = v => Math.round(v * 10) / 10;

// 文字绕 (x, y) 转回正向：元件组整体按 rot 转了。
const upright = (x, y, rot) => (rot % 4 ? ` transform="rotate(${-(rot % 4) * 90} ${r1(x)} ${r1(y)})"` : '');

// 名字超过 4 个字就把字缩小，别出芯片本体。
const nameSize = def => {
  const n = [...chipName(def)].length;
  return n > 4 ? ` style="font-size:${Math.max(9, Math.floor(72 / n))}px"` : '';
};

// 引脚旁写的字：自带模块用定义里的标签，玩家模块用编号。
const pinText = (def, i) => def?.labels?.[i] ?? String(i + 1);

export function drawChip(part, def, style) {
  void style;
  const rot = part.rot ?? 0;
  if (!def) {
    return '<g class="part-art chip missing"><rect x="-64" y="-64" width="128" height="128" rx="10" fill="#ddd" stroke="#3a2e25" stroke-width="4"/>' +
      `<text x="0" y="12" text-anchor="middle" class="chip-name"${upright(0, 0, rot)}>?</text></g>`;
  }
  const { terms, termPos, body } = chipShape(def);
  const x0 = body.x0 * GRID, y0 = body.y0 * GRID, w = (body.x1 - body.x0) * GRID, h = (body.y1 - body.y0) * GRID;
  const fill = CHIP_COLORS[def.color] ?? CHIP_COLORS[0];
  let out = `<g class="part-art chip">`;
  // 引脚：从本体边画到接线点，旁边小编号。
  for (const t of terms) {
    const [px, py] = termPos[t];
    const X = px * GRID, Y = py * GRID;
    const ex = Math.max(x0, Math.min(x0 + w, X)), ey = Math.max(y0, Math.min(y0 + h, Y));
    out += `<line x1="${r1(ex)}" y1="${r1(ey)}" x2="${r1(X)}" y2="${r1(Y)}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
  }
  out += `<rect class="chip-body" x="${r1(x0)}" y="${r1(y0)}" width="${r1(w)}" height="${r1(h)}" rx="10" fill="${fill}" stroke="${INK}" stroke-width="4"/>`;
  const icon = CHIP_ICONS[def.icon] ?? CHIP_ICONS[0];
  out += `<g${upright(0, 0, rot)}><text x="0" y="-4" text-anchor="middle" class="chip-icon">${icon}</text>` +
    `<text x="0" y="22" text-anchor="middle" class="chip-name"${nameSize(def)}>${escapeText(chipName(def))}</text></g>`;
  for (const [i, t] of terms.entries()) {
    const [px, py] = termPos[t];
    // 编号放在引脚内侧一点、本体上。
    const nx = px * GRID - Math.sign(px) * (Math.abs(px) === chipShape(def).half ? 26 : 0);
    const ny = py * GRID - Math.sign(py) * (Math.abs(py) === chipShape(def).half ? 22 : 0);
    out += `<text x="${r1(nx)}" y="${r1(ny + 5)}" text-anchor="middle" class="pin-no"${upright(nx, ny, rot)}>${escapeText(pinText(def, i))}</text>`;
  }
  for (const t of terms) {
    const [px, py] = termPos[t];
    out += `<circle class="term" data-term="${t}" cx="${px * GRID}" cy="${py * GRID}" r="7"/>`;
  }
  return out + '</g>';
}

export function chipMiniArt(def) {
  const half = def ? chipShape(def).half : 2;
  const s = (half + 0.4) * GRID;
  const art = drawChip({ id: 'mini', type: 'chip', x: 0, y: 0, rot: 0, params: { ref: def?.id } }, def, 'cartoon');
  return `<svg viewBox="${-s} ${-s} ${2 * s} ${2 * s}" aria-hidden="true">${art}</svg>`;
}

const blankVisual = () => ({ glow: 0, burnt: false, alarm: false, spin: 0, volume: 0, charge: 0, text: '--', stale: false, on: false });

// 只读的内部电路：导线、零件、引脚编号；内部的芯片可以点开（data-peek）。
export function chipViewSvg(def, chips, style) {
  const c = { parts: def.circuit.parts, wires: def.circuit.wires, chips };
  const xs = [0], ys = [0];
  const grow = ([x, y]) => { xs.push(x); ys.push(y); };
  for (const p of c.parts) {
    grow([p.x, p.y]);
    const half = p.type === 'chip' && chips?.[p.params.ref] ? chipShape(chips[p.params.ref]).half : 2;
    grow([p.x - half, p.y - half]);
    grow([p.x + half, p.y + half]);
  }
  const lines = [];
  for (const w of c.wires) {
    const pts = wirePoints(c, w);
    if (!pts) continue;
    pts.forEach(grow);
    lines.push(`<polyline class="wire" points="${pts.map(([x, y]) => `${x * GRID},${y * GRID}`).join(' ')}"/>`);
  }
  const parts = c.parts.map(p => {
    const tf = `transform="translate(${p.x * GRID} ${p.y * GRID}) rotate(${p.rot * 90})"`;
    if (p.type === 'chip') {
      return `<g class="part chip peekable" data-peek="${p.params.ref}" ${tf}>${drawChip(p, chips?.[p.params.ref], style)}</g>`;
    }
    return `<g class="part ${p.type}" ${tf}>${drawPart(p, style, blankVisual())}</g>`;
  });
  const labels = def.pins.map((pin, k) => {
    const q = c.parts.find(p => p.id === pin.part);
    if (!q) return '';
    const [x, y] = terminalPoint(q, pin.term, chips);
    // 圆角牌子：一个字时是圆，两个字（如「出1」）时横向加宽。
    const text = pinText(def, k);
    const w = Math.max(28, 15 * [...text].length + 12);
    return `<g class="pin-tag"><rect x="${r1(x * GRID - w / 2)}" y="${y * GRID - 40}" width="${w}" height="28" rx="14"/>` +
      `<text x="${x * GRID}" y="${y * GRID - 20}" text-anchor="middle" class="pin-no">${escapeText(text)}</text></g>`;
  });
  const pad = 1.5;
  const minX = (Math.min(...xs) - pad) * GRID, minY = (Math.min(...ys) - pad - 1) * GRID;
  const W = (Math.max(...xs) - Math.min(...xs) + 2 * pad) * GRID, H = (Math.max(...ys) - Math.min(...ys) + 2 * pad + 1) * GRID;
  return `<svg class="chip-view-svg" viewBox="${r1(minX)} ${r1(minY)} ${r1(W)} ${r1(H)}">` +
    `<g class="wires">${lines.join('')}</g><g class="parts">${parts.join('')}</g>${labels.join('')}</svg>`;
}
