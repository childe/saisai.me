// 芯片的画法：本体、图标、「芯片 N」、引脚和编号；只读查看芯片里面的电路。实物、符号两种画法相同。
import { chipShape, CHIP_ICONS, CHIP_COLORS, chipName, escapeText } from './chip-shape.js';
import { GRID, wirePoints, terminalPoint } from './geometry.js';
import { drawPart, drawBelt, fanBadge, isSpinning } from './drawings.js';
import { mechPose } from './pose.js';
import { driverOf } from './mech.js';

const INK = '#3a2e25';
const r1 = v => Math.round(v * 10) / 10;

// 文字绕 (x, y) 转回正向：元件组整体按 rot 转了。
const upright = (x, y, rot) => (rot % 4 ? ` transform="rotate(${-(rot % 4) * 90} ${r1(x)} ${r1(y)})"` : '');

// 名字超过 4 个字就把字缩小，别出芯片本体。
const nameSize = def => {
  const n = [...chipName(def)].length;
  return n > 4 ? ` style="font-size:${Math.max(9, Math.floor(72 / n))}px"` : '';
};

// output：模块里灯、LED、蜂鸣器、小风扇的汇总（chip-output.js 的一项），null 表示不画光、声、转、坏。
export function drawChip(part, def, style, output = null) {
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
  const lit = !!output && output.glow > 0 && !!output.color;
  // 光晕：引脚线和本体后面大一圈的混色圆角矩形，越亮越不透明。
  if (lit) {
    const g = 14, a = Math.min(0.85, 0.3 + output.glow * 0.35);
    out += `<rect class="chip-glow" x="${r1(x0 - g)}" y="${r1(y0 - g)}" width="${r1(w + 2 * g)}" height="${r1(h + 2 * g)}" rx="${10 + g}" fill="${output.color}" opacity="${r1(a * 100) / 100}"/>`;
  }
  // 引脚：从本体边画到接线点，旁边小编号。
  for (const t of terms) {
    const [px, py] = termPos[t];
    const X = px * GRID, Y = py * GRID;
    const ex = Math.max(x0, Math.min(x0 + w, X)), ey = Math.max(y0, Math.min(y0 + h, Y));
    out += `<line x1="${r1(ex)}" y1="${r1(ey)}" x2="${r1(X)}" y2="${r1(Y)}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
  }
  out += `<rect class="chip-body" x="${r1(x0)}" y="${r1(y0)}" width="${r1(w)}" height="${r1(h)}" rx="10" fill="${fill}" stroke="${INK}" stroke-width="4"/>`;
  // 本体上再叠一层很淡的同色，像里面透出来的光。
  if (lit) out += `<rect x="${r1(x0)}" y="${r1(y0)}" width="${r1(w)}" height="${r1(h)}" rx="10" fill="${output.color}" opacity="0.25" pointer-events="none"/>`;
  const icon = CHIP_ICONS[def.icon] ?? CHIP_ICONS[0];
  out += `<g${upright(0, 0, rot)}><text x="0" y="-4" text-anchor="middle" class="chip-icon">${icon}</text>` +
    `<text x="0" y="22" text-anchor="middle" class="chip-name"${nameSize(def)}>${escapeText(chipName(def))}</text></g>`;
  for (const t of terms) {
    const [px, py] = termPos[t];
    // 编号放在引脚内侧一点、本体上。
    const nx = px * GRID - Math.sign(px) * (Math.abs(px) === chipShape(def).half ? 26 : 0);
    const ny = py * GRID - Math.sign(py) * (Math.abs(py) === chipShape(def).half ? 22 : 0);
    out += `<text x="${r1(nx)}" y="${r1(ny + 5)}" text-anchor="middle" class="pin-no"${upright(nx, ny, rot)}>${t}</text>`;
  }
  // 里面的蜂鸣器在响：右上角外侧画声波（和蜂鸣器零件同样的线）。
  if (output && output.volume > 0) {
    out += `<g transform="translate(${r1(x0 + w - 18)} ${r1(y0 + 14)})"><path class="waves" d="M24 -26 q8 8 0 16 M32 -32 q12 14 0 28" fill="none" stroke="${INK}" stroke-width="2" opacity="${r1((0.3 + output.volume * 0.7) * 100) / 100}"/></g>`;
  }
  // 里面有风扇在转：本体右下角外侧一个转着的小风扇。
  if (output && isSpinning(output.spin)) {
    out += `<g class="chip-fan" transform="translate(${r1(x0 + w + 8)} ${r1(y0 + h + 8)})">${fanBadge(output.spin)}</g>`;
  }
  // 里面有零件烧坏：本体左上角外侧一个红点加「!」，不压住引脚线和编号。
  if (output && output.broken.length) {
    const bx = x0 - 8, by = y0 - 8;
    out += `<g class="chip-burnt"><circle cx="${r1(bx)}" cy="${r1(by)}" r="15" fill="#b3402c" stroke="#fff" stroke-width="3"/>` +
      `<text x="${r1(bx)}" y="${r1(by + 8)}" text-anchor="middle" class="chip-burnt-text"${upright(bx, by, rot)}>!</text></g>`;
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
  const draw = p => {
    // 静态图：转轮按转角 0 画，粘住的磁铁画在轮边上。
    const pose = mechPose(c, null, p);
    const tf = `transform="translate(${r1(pose.x * GRID)} ${r1(pose.y * GRID)}) rotate(${pose.deg})"`;
    if (p.type === 'chip') {
      return `<g class="part chip peekable" data-peek="${p.params.ref}" ${tf}>${drawChip(p, chips?.[p.params.ref], style)}</g>`;
    }
    return `<g class="part ${p.type}" ${tf}>${drawPart(p, style, blankVisual())}</g>`;
  };
  // 和画布同一层次：转轮、传动带、其他零件。
  const wheels = c.parts.filter(p => p.type === 'wheel');
  const belts = wheels.map(p => {
    const m = driverOf(c, p);
    return m ? drawBelt([m.x, m.y], [p.x, p.y], style) : '';
  });
  const parts = [...wheels.map(draw), ...belts, ...c.parts.filter(p => p.type !== 'wheel').map(draw)];
  const labels = def.pins.map((pin, k) => {
    const q = c.parts.find(p => p.id === pin.part);
    if (!q) return '';
    const [x, y] = terminalPoint(q, pin.term, chips);
    return `<g class="pin-tag"><circle cx="${x * GRID}" cy="${y * GRID - 26}" r="14"/>` +
      `<text x="${x * GRID}" y="${y * GRID - 20}" text-anchor="middle" class="pin-no">${k + 1}</text></g>`;
  });
  const pad = 1.5;
  const minX = (Math.min(...xs) - pad) * GRID, minY = (Math.min(...ys) - pad - 1) * GRID;
  const W = (Math.max(...xs) - Math.min(...xs) + 2 * pad) * GRID, H = (Math.max(...ys) - Math.min(...ys) + 2 * pad + 1) * GRID;
  return `<svg class="chip-view-svg" viewBox="${r1(minX)} ${r1(minY)} ${r1(W)} ${r1(H)}">` +
    `<g class="wires">${lines.join('')}</g><g class="parts">${parts.join('')}</g>${labels.join('')}</svg>`;
}
