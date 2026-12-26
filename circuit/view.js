// 把编辑器 state 画进 SVG 与面板。state 未变时直接返回；元件、导线按 id 做最小更新。
import { activeSpace } from './lib/editor.js';
import { PARTS, PART_TYPES, wireR } from './lib/parts.js';
import { GRID, wirePoints, LEVER_RECT } from './lib/geometry.js';
import { partVisual, wireFlow } from './lib/viewmodel.js';
import { specRows, readingText, wireReadingText, formatOhms } from './lib/specs.js';
import { drawPart, drawBelt } from './lib/drawings.js';
import { mechPose } from './lib/pose.js';
import { driverOf } from './lib/mech.js';
import { compassTarget, smoothAngle } from './lib/compass.js';
import { TASKS, remainingPalette } from './lib/tasks.js';
import { taskbarHtml, taskbarCacheKey } from './lib/taskbar.js';
import { drawChip, chipMiniArt, chipViewSvg } from './lib/chip-art.js';
import { chipOutputs } from './lib/chip-output.js';
import { expand } from './lib/chips.js';
import { chipShape, CHIP_ICONS, CHIP_COLORS, CHIP_NAME_MAX, chipName, escapeText } from './lib/chip-shape.js';
import { visibleChips } from './lib/library.js';

export { taskListHtml, taskbarHtml, parseAnswer } from './lib/taskbar.js';

let last = null;
const wireCache = new Map();
const partCache = new Map();
let paletteKey = '';
let paletteLib = null;
let panelKey = '';

const PARAM_UI = {
  cells: { name: '电池节数', label: v => `${v} 节` },
  color: { name: '颜色', label: v => ({ red: '红', green: '绿', blue: '蓝', yellow: '黄' })[v] },
  ohms: { name: '阻值', label: v => (v >= 1000 ? `${v / 1000}kΩ` : `${v}Ω`) },
  rating: { name: '额定电流', label: v => `${v}A` },
  farads: { name: '容量', label: v => `${v}F` },
  sound: { name: '声音', label: v => ({ beep: '嘀嘀', moto: '摩托车', siren: '警笛', bird: '小鸟' })[v] },
};

const blankVisual = () => ({ glow: 0, burnt: false, alarm: false, spin: 0, volume: 0, charge: 0, text: '--', stale: false });

// 比一般元件高的元件：选中框和元件栏小图的上下边。
const SEL_Y = { relay: [-66, 72], dpdt: [-100, 104], display: [-100, 92], wheel: [-96, 96] };

// 指南针指针的平滑角度（视图状态，不进编辑器 state）：键是「模式:元件 id」。
const needles = new Map();
const needleKey = (state, id) => `${state.mode}:${id}`;

// 每帧把指南针指针往目标角推一点，离目标不到 0.05° 时直接停在目标上；有指针角度变了返回 true。新出现的指南针直接指向目标。
// 每帧都保存平滑结果：单帧变化再小也要累积，不然小电流下指针永远不动、断电后也回不了正。
export function stepNeedles(state, dt) {
  const space = activeSpace(state);
  const { circuit, result, mech } = space;
  const keep = new Set();
  let moved = false;
  for (const p of circuit.parts) {
    if (p.type !== 'compass') continue;
    const k = needleKey(state, p.id);
    keep.add(k);
    const target = compassTarget(circuit, result, mech, p);
    if (!needles.has(k)) { needles.set(k, target); moved = true; continue; }
    const cur = needles.get(k);
    if (cur === target) continue;
    let next = smoothAngle(cur, target, dt);
    if (Math.abs(((target - next + 540) % 360) - 180) < 0.05) next = target;
    if (next !== cur) { needles.set(k, next); moved = true; }
  }
  for (const k of [...needles.keys()]) if (!keep.has(k)) needles.delete(k);
  return moved;
}

const needleOf = (state, space, p) => needles.get(needleKey(state, p.id)) ?? compassTarget(space.circuit, space.result, space.mech, p);

// 元件小图的 viewBox（SVG 单位，原点是元件中心）：[x, y, w, h]。
export function miniBox(type) {
  const def = PARTS[type];
  const ys = def.terms.map(t => def.termPos[t][1] * GRID);
  const top = Math.min(-50, ...ys.map(y => y - 12), def.lever ? LEVER_RECT.y0 * GRID - 4 : 0, SEL_Y[type]?.[0] ?? 0);
  const bottom = Math.max(50, ...ys.map(y => y + 12), SEL_Y[type]?.[1] ?? 0);
  return [-92, top, 184, bottom - top];
}

export function miniArt(type, style) {
  const def = PARTS[type];
  const params = Object.fromEntries(Object.entries(def.params).map(([k, d]) => [k, d.default]));
  const art = drawPart({ id: 'mini', type, x: 0, y: 0, rot: 0, params }, style, blankVisual());
  return `<svg viewBox="${miniBox(type).join(' ')}" aria-hidden="true">${art}</svg>`;
}

const paramBtn = (key, v, text, cls = '', extra = '') =>
  `<button class="btn${cls}" data-action="param" data-key="${key}" data-value='${JSON.stringify(v)}'${extra}>${text}</button>`;

// 一个参数的面板控件：options 是一排按钮；presets 是「− 值 +」加一排快捷档。
export function paramHtml(key, d, value) {
  const ui = PARAM_UI[key];
  let out = `<div class="param-name">${ui.name}</div>`;
  if (d.options) {
    return out + `<div class="row">${d.options.map(v => paramBtn(key, v, ui.label(v), value === v ? ' on' : '')).join('')}</div>`;
  }
  if (!d.presets) return '';
  const lo = Math.max(d.min, value - 1), hi = Math.min(d.max, value + 1);
  out += `<div class="row stepper">${paramBtn(key, lo, '−', '', lo === value ? ' disabled' : '')}` +
    `<span class="step-value">${ui.label(value)}</span>${paramBtn(key, hi, '+', '', hi === value ? ' disabled' : '')}</div>`;
  return out + `<div class="row presets">${d.presets.map(v => paramBtn(key, v, String(v), value === v ? ' on' : '')).join('')}</div>`;
}

// 按 id 同步一组子元素：只替换内容变化了的元素。
export function sync(group, cache, items) {
  const keep = new Set(items.map(it => it.id));
  for (const [id, entry] of cache) {
    if (!keep.has(id)) { entry.el.remove(); cache.delete(id); }
  }
  let prev = null;
  for (const it of items) {
    let entry = cache.get(it.id);
    if (!entry) {
      const el = document.createElementNS(group.namespaceURI, 'g');
      entry = { el, html: null, attrs: '' };
      cache.set(it.id, entry);
    }
    const attrKey = JSON.stringify(it.attrs);
    if (entry.attrs !== attrKey) {
      for (const [k, v] of Object.entries(it.attrs)) entry.el.setAttribute(k, v);
      entry.attrs = attrKey;
    }
    if (entry.html !== it.html) {
      entry.el.innerHTML = it.html;
      entry.html = it.html;
    }
    // 只在位置不对时才挪：重新插入会让电流小点、风扇的 CSS 动画从头开始。
    const want = prev ? prev.nextSibling : group.firstChild;
    if (entry.el !== want) group.insertBefore(entry.el, want);
    prev = entry.el;
  }
}

export function wireItems(state, space, extra = () => '') {
  const { circuit } = space;
  const sel = state.selection;
  const items = [];
  for (const w of circuit.wires) {
    const pts = wirePoints(circuit, w);
    if (!pts) continue;
    const ptsAttr = pts.map(([x, y]) => `${x * GRID},${y * GRID}`).join(' ');
    const selected = sel?.kind === 'wire' && sel.id === w.id;
    // 选中导线：每段中点画一个把手。
    let handles = '';
    if (selected) {
      for (let i = 0; i + 1 < pts.length; i++) {
        const cx = ((pts[i][0] + pts[i + 1][0]) / 2) * GRID, cy = ((pts[i][1] + pts[i + 1][1]) / 2) * GRID;
        handles += `<circle class="handle" cx="${cx}" cy="${cy}" r="10"/>`;
      }
    }
    items.push({
      id: w.id,
      attrs: { 'data-id': w.id, class: 'wire-g' },
      html: `<polyline class="wire${selected ? ' selected' : ''}" points="${ptsAttr}"/>${extra(w, ptsAttr)}${handles}`,
    });
  }
  return items;
}

// 机械元件的选中框：转轮、指南针是圆，磁铁是贴身的矩形。
const MECH_SEL = {
  wheel: '<circle class="sel" cx="0" cy="0" r="96"/>',
  compass: '<circle class="sel" cx="0" cy="0" r="48"/>',
  magnet: '<rect class="sel" x="-44" y="-24" width="88" height="48" rx="12"/>',
};

// 画板上的元件：先画转轮，再画传动带（盖在轮盘上，不被不透明的轮盘挡住），然后是其他元件（风扇、粘在轮上的磁铁压在传动带上）。
export function partItems(state, space) {
  const { circuit, result, damage, relays, mech } = space;
  const sel = state.selection;
  const outputs = chipOutputs(circuit, result, damage);
  const belts = [];
  for (const w of circuit.parts) {
    if (w.type !== 'wheel') continue;
    const m = driverOf(circuit, w);
    if (!m) continue;
    belts.push({ id: `belt-${w.id}`, attrs: { class: 'belt-g' }, html: drawBelt([m.x, m.y], [w.x, w.y], state.style) });
  }
  const draw = p => {
    const vis = partVisual(p, result.ok ? result.parts[p.id] : undefined, damage, result.ok, relays, mech);
    const selected = sel?.kind === 'part' && sel.id === p.id;
    if (PARTS[p.type]?.mech) {
      if (p.type === 'compass') vis.needle = needleOf(state, space, p);
      const pose = mechPose(circuit, mech, p);
      const r1 = v => Math.round(v * 100) / 100;
      return {
        id: p.id, vis,
        attrs: { 'data-id': p.id, class: `part ${p.type}`, transform: `translate(${r1(pose.x * GRID)} ${r1(pose.y * GRID)}) rotate(${r1(pose.deg)})` },
        html: (selected ? MECH_SEL[p.type] : '') + drawPart(p, state.style, vis),
      };
    }
    if (p.type === 'chip') {
      const def = circuit.chips?.[p.params.ref];
      const s = ((def ? chipShape(def).half : 2) - 0.4) * GRID + 12;
      const selBox = selected ? `<rect class="sel" x="${-s}" y="${-s}" width="${2 * s}" height="${2 * s}" rx="12"/>` : '';
      return {
        id: p.id, vis,
        attrs: { 'data-id': p.id, class: 'part chip', transform: `translate(${p.x * GRID} ${p.y * GRID}) rotate(${p.rot * 90})` },
        html: selBox + drawChip(p, def, state.style, outputs.get(p.id) ?? null),
      };
    }
    let art = drawPart(p, state.style, vis);
    if (p.type === 'motor' && Math.abs(vis.spin) >= 0.05) {
      const period = Math.round((1 / Math.abs(vis.spin)) * 100) / 100;
      art = art.replace('class="fan"', `class="fan spinning" style="animation-duration:${period}s;animation-direction:${vis.spin < 0 ? 'reverse' : 'normal'}"`);
    }
    const [top, bottom] = SEL_Y[p.type] ?? [p.type === 'rheostat' || PARTS[p.type].lever ? -84 : -46, 46];
    const selBox = !selected ? '' : p.type === 'node' ? '<circle class="sel" cx="0" cy="0" r="16"/>' : `<rect class="sel" x="-74" y="${top}" width="148" height="${bottom - top}" rx="12"/>`;
    return {
      id: p.id,
      vis,
      attrs: { 'data-id': p.id, class: `part ${p.type}`, transform: `translate(${p.x * GRID} ${p.y * GRID}) rotate(${p.rot * 90})` },
      html: selBox + art,
    };
  };
  const wheels = circuit.parts.filter(p => p.type === 'wheel').map(draw);
  return [...wheels, ...belts, ...circuit.parts.filter(p => p.type !== 'wheel').map(draw)];
}

function renderToolbar(dom, state, space) {
  for (const b of dom.modeButtons) b.classList.toggle('on', b.dataset.mode === state.mode);
  for (const b of dom.styleButtons) b.classList.toggle('on', b.dataset.style === state.style);
  dom.undoBtn.disabled = space.history.length === 0;
  if (dom.shareBtn) dom.shareBtn.hidden = state.mode === 'task';
  if (dom.chipBtn) {
    dom.chipBtn.hidden = state.mode !== 'free';
    dom.chipBtn.classList.toggle('on', !!state.boxing);
  }
  if (dom.muteBtn) dom.muteBtn.textContent = state.muted ? '🔇' : '🔊';
}

// 元件栏列表的 HTML。自由搭建时在零件后面加「我的芯片」分组。
export function paletteHtml(state, space) {
  const task = state.mode === 'task' ? TASKS[state.task.index] : null;
  const remain = task ? remainingPalette(task, space.circuit) : null;
  const types = task ? PART_TYPES.filter(t => t in task.palette) : PART_TYPES;
  if (!types.length) return `<div class="pal-note">${task?.paletteNote ?? '只需要改导线'}</div>`;
  let html = types.map(t => {
    const n = remain ? remain[t] : null;
    const empty = n === 0;
    return `<div class="pal-item${empty ? ' empty' : ''}" data-type="${t}">` +
      `${n !== null ? `<span class="count">×${n}</span>` : ''}${miniArt(t, state.style)}<div class="name">${PARTS[t].label}</div></div>`;
  }).join('');
  if (state.mode !== 'free') return html;
  html += '<div class="pal-group">我的模块</div>';
  const chips = visibleChips(state.library);
  if (!chips.length) return html + '<div class="pal-note">点顶栏的封装模块，把一块电路打包</div>';
  return html + chips.map(d => `<div class="pal-item chip" data-chip="${d.id}">` +
    `<button class="pal-del" data-chip-del="${d.id}" aria-label="从我的模块里删掉">×</button>` +
    `${chipMiniArt(d)}<div class="name">${CHIP_ICONS[d.icon] ?? ''} ${escapeText(chipName(d))}</div></div>`).join('');
}

function renderPalette(dom, state, space) {
  const task = state.mode === 'task' ? TASKS[state.task.index] : null;
  const remain = task ? remainingPalette(task, space.circuit) : null;
  const key = JSON.stringify([state.style, state.mode, task?.id, remain]);
  if (key === paletteKey && state.library === paletteLib) return;
  paletteKey = key;
  paletteLib = state.library;
  dom.palette.querySelector('.palette-list').innerHTML = paletteHtml(state, space);
}

// 选中芯片时的面板。
// brokenCount：模块里烧坏的零件数，大于 0 时给「换新」。
export function chipPanelHtml(state, p, def, brokenCount = 0) {
  const inLib = visibleChips(state.library).some(d => d.id === p.params.ref);
  // 标题就是名字输入框：点一下直接改，回车或点别处就改好。
  let html = def
    ? `<h2><input class="chip-title" type="text" maxlength="${CHIP_NAME_MAX}" placeholder="模块 ${def.n}" ` +
      `value="${escapeText(def.name ?? '')}" aria-label="模块名字，点一下可以改" title="点一下改名字"><span class="chip-title-pen" aria-hidden="true">✎</span></h2>`
    : '<h2>模块</h2>';
  if (def) {
    html += '<div class="row"><button class="btn" data-action="peek">看里面</button><button class="btn" data-action="unpack">拆开</button></div>';
    if (!inLib) html += '<div class="row"><button class="btn" data-action="collect">收进我的模块</button></div>';
  }
  if (brokenCount > 0) {
    html += `<p class="chip-broken">里面坏了 ${brokenCount} 个零件</p><div class="row"><button class="btn on" data-action="repairChip">换新</button></div>`;
  }
  return html + '<div class="row"><button class="btn" data-action="rotate">旋转 90°</button><button class="btn danger" data-action="deletePart">删除</button></div>';
}

// 打包前选图标、颜色的小面板。
export function packBoxHtml(draft, icon = 0, color = 0, pins = null, name = '') {
  const hint = pins === null ? '' : `<p class="pack-hint">引脚 ${pins} 个。点框里的圆圈可以加上或去掉引脚</p>`;
  return '<div class="confirm-box pack-box">' +
    `<p><input class="chip-name-input" data-pack-name type="text" maxlength="${CHIP_NAME_MAX}" placeholder="模块 ${draft.n}" ` +
    `value="${escapeText(name)}" aria-label="模块名字"></p>${hint}` +
    `<div class="pick-row">${CHIP_ICONS.map((ic, i) => `<button class="btn pick${i === icon ? ' on' : ''}" data-icon="${i}">${ic}</button>`).join('')}</div>` +
    `<div class="pick-row">${CHIP_COLORS.map((c, i) => `<button class="btn pick swatch${i === color ? ' on' : ''}" data-color="${i}" style="background:${c}" aria-label="颜色 ${i + 1}"></button>`).join('')}</div>` +
    '<div class="confirm-actions"><button class="btn on" data-pack="ok">确定</button><button class="btn" data-pack="cancel">取消</button></div></div>';
}

let packKey = null;
function renderPackBox(dom, state) {
  if (!dom.packBox) return;
  const draft = state.packDraft;
  dom.packBox.hidden = !draft;
  if (!draft) { packKey = null; return; }
  if (packKey === draft) return;
  packKey = draft;
  dom.packBox.innerHTML = packBoxHtml(draft, dom.packPick?.icon ?? 0, dom.packPick?.color ?? 0, dom.packPins?.() ?? null, dom.packPick?.name ?? '');
}

let peekKey = '';
function renderChipView(dom, state, space) {
  if (!dom.chipView) return;
  const ref = state.peek.at(-1);
  const def = ref && space.circuit.chips?.[ref];
  dom.chipView.hidden = !def;
  if (!def) { peekKey = ''; return; }
  const key = JSON.stringify([state.peek, state.style]);
  if (key === peekKey) return;
  peekKey = key;
  dom.chipView.innerHTML = '<div class="chip-view-box"><div class="chip-view-head">' +
    `<button class="btn" data-peek-back${state.peek.length > 1 ? '' : ' hidden'}>← 返回</button>` +
    `<h2>${CHIP_ICONS[def.icon] ?? ''} ${escapeText(chipName(def))}</h2><button class="btn" data-peek-close>关闭</button></div>` +
    `<div class="chip-view-body">${chipViewSvg(def, space.circuit.chips, state.style)}</div>` +
    '<p class="chip-view-note">只能看，不能改。点里面的模块可以接着往里看。</p></div>';
}

// 选中普通元件时的面板：标题（自由搭建带读数位）、规格、参数、切换 / 换新、旋转 / 删除。
export function partPanelHtml(state, space, p) {
  const def = PARTS[p.type];
  const task = state.mode === 'task' ? TASKS[state.task.index] : null;
  const locked = task?.locked?.[p.type] ?? [];
  const lockedItem = !!task?.lockPreset && !!p.preset;
  const burnt = !!space.damage.broken[p.id];
  // 规格和读数只在自由搭建里给：小任务里有猜读数、测极限、找故障的关，会被它们泄题。
  const free = state.mode === 'free';
  const hasReading = free && readingText(p, undefined, false) !== null;
  let body = `<h2>${def.label}${hasReading ? '<span class="reading"></span>' : ''}</h2>`;
  if (free) {
    const rows = specRows(p);
    if (rows.length) body += `<dl class="specs">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  }
  for (const [k, d] of Object.entries(def.params)) {
    if (locked.includes(k) || !PARAM_UI[k]) continue;
    body += paramHtml(k, d, p.params[k]);
  }
  if (p.type === 'rheostat') {
    body += `<div class="param-name">滑片位置</div><input type="range" min="0" max="1" step="0.01" value="${p.params.pos}" data-key="pos">`;
  }
  const extra = [];
  // 按钮只能按住，不能切换。
  if (def.lever && p.type !== 'button') extra.push('<button class="btn" data-action="toggle">切换</button>');
  if (burnt) extra.push('<button class="btn on" data-action="repair">换新</button>');
  if (p.type === 'wheel' && free) extra.push('<button class="btn" data-action="tachometer">打开转速表示例</button>');
  if (extra.length) body += `<div class="row">${extra.join('')}</div>`;
  // 转轮、指南针转了也一样，不给旋转按钮。
  const rotatable = p.type !== 'wheel' && p.type !== 'compass';
  if (!lockedItem) body += `<div class="row">${rotatable ? '<button class="btn" data-action="rotate">旋转 90°</button>' : ''}<button class="btn danger" data-action="deletePart">删除</button></div>`;
  return body;
}

function renderPanel(dom, state, space) {
  const sel = state.selection;
  let readingNow = null;
  const { circuit, damage } = space;
  const task = state.mode === 'task' ? TASKS[state.task.index] : null;
  // 锁定关里的预置元件、导线不能删不能转，面板上就不给这两个按钮。
  const lockedItem = item => !!task?.lockPreset && !!item.preset;
  let html = null, key = 'none';
  if (sel?.kind === 'part') {
    const p = circuit.parts.find(x => x.id === sel.id);
    if (p?.type === 'chip') {
      const def = circuit.chips?.[p.params.ref];
      const brokenCount = chipOutputs(circuit, space.result, damage).get(p.id)?.broken.length ?? 0;
      key = JSON.stringify(['chip', p.id, p.params.ref, def?.name ?? '', visibleChips(state.library).some(d => d.id === p.params.ref), brokenCount]);
      if (key !== panelKey) html = chipPanelHtml(state, p, def, brokenCount);
    } else if (p?.type === 'node') {
      key = JSON.stringify(['node', p.id, state.mode, lockedItem(p)]);
      if (key !== panelKey) html = '<h2>连接点</h2>' + (lockedItem(p) ? '' : '<div class="row"><button class="btn danger" data-action="deletePart">删除</button></div>');
    } else if (p) {
      const locked = task?.locked?.[p.type] ?? [];
      const { pos, ...rest } = p.params;
      const burnt = !!damage.broken[p.id];
      key = JSON.stringify(['part', p.id, rest, burnt, locked, state.mode, lockedItem(p)]);
      if (key !== panelKey) html = partPanelHtml(state, space, p);
      readingNow = readingText(p, space.result.ok ? space.result.parts[p.id] : undefined, space.result.ok);
      const range = dom.panel.querySelector('input[type="range"]');
      if (html === null && range && document.activeElement !== range) range.value = String(p.params.pos);
    }
  } else if (sel?.kind === 'wire' && circuit.wires.some(w => w.id === sel.id)) {
    const w = circuit.wires.find(x => x.id === sel.id);
    const free = state.mode === 'free';
    key = JSON.stringify(['wire', sel.id, state.mode, lockedItem(w)]);
    if (key !== panelKey) {
      html = `<h2>导线${free ? '<span class="reading"></span>' : ''}</h2>` +
        (free ? `<dl class="specs"><dt>电阻</dt><dd>${formatOhms(wireR(w))}</dd></dl>` : '') +
        (lockedItem(w) ? '' : '<div class="row"><button class="btn danger" data-action="deleteWire">删除</button></div>');
    }
    // 电流和元件读数一样只在自由搭建里给：小任务里有猜电流表读数的关。
    if (free) readingNow = wireReadingText(space.result.ok ? space.result.wires[w.id] : undefined, space.result.ok);
  }
  if (key === 'none') {
    dom.panel.hidden = true;
    dom.panel.innerHTML = '';
    panelKey = key;
    return;
  }
  if (html !== null) {
    dom.panel.innerHTML = html;
    panelKey = key;
  }
  // 读数每帧都会变，单独更新这一行，不重建面板（重建会打断拖滑块）。
  const readingEl = dom.panel.querySelector('.reading');
  if (readingEl && readingNow !== null && readingEl.textContent !== `(${readingNow})`) readingEl.textContent = `(${readingNow})`;
  dom.panel.hidden = false;
}

// 导线上的电流小点：一个周期 16 单位，时长 16 / speed 秒。
function flowMarkup(space) {
  const { result } = space;
  return (w, ptsAttr) => {
    const f = wireFlow(result.ok ? result.wires[w.id] : undefined, result.ok);
    if (!f) return '';
    const dur = Math.round((16 / f.speed) * 1000) / 1000;
    return `<polyline class="flow" points="${ptsAttr}" style="animation-duration:${dur}s;animation-direction:${f.dir < 0 ? 'reverse' : 'normal'}"/>`;
  };
}

// 当前空间的蜂鸣器（含模块里的）按声音分组，每组取音量、油门的最大值，如 { beep: { volume: 0.8, drive: 0.2 } }。
export function buzzerVolumes(state) {
  const { circuit, result, damage } = activeSpace(state);
  const out = {};
  for (const p of expand(circuit).parts) {
    if (p.type !== 'buzzer') continue;
    const sound = p.params.sound ?? 'beep';
    const { volume, drive } = partVisual(p, result.ok ? result.parts[p.id] : undefined, damage, result.ok);
    const prev = out[sound] ?? { volume: 0, drive: 0 };
    out[sound] = { volume: Math.max(prev.volume, volume), drive: Math.max(prev.drive, drive ?? 0) };
  }
  return out;
}

let taskbarKey = '';
function renderTaskbar(dom, state) {
  if (state.mode !== 'task') {
    dom.taskbar.hidden = true;
    if (dom.tasklist) dom.tasklist.hidden = true;
    taskbarKey = '';
    return;
  }
  const t = state.task;
  const key = taskbarCacheKey(state);
  dom.taskbar.hidden = false;
  if (key === taskbarKey) return;
  taskbarKey = key;
  dom.taskbar.innerHTML = taskbarHtml(state);
  if (dom.tasklist) {
    for (const b of dom.tasklist.querySelectorAll('[data-task]')) b.classList.toggle('on', Number(b.dataset.task) === t.index);
  }
}

// force：state 没变也重画（指南针指针在动）。
export function render(dom, state, force = false) {
  if (state === last && !force) return;
  last = state;
  const space = activeSpace(state);
  renderToolbar(dom, state, space);
  renderTaskbar(dom, state);
  renderPalette(dom, state, space);
  sync(dom.wires, wireCache, wireItems(state, space, flowMarkup(space)));
  sync(dom.parts, partCache, partItems(state, space));
  dom.board.classList.toggle('stale', !space.result.ok);
  dom.banner.hidden = space.result.ok;
  dom.confirm.hidden = !state.confirmClear;
  const task = state.mode === 'task';
  if (dom.clearBtn) dom.clearBtn.textContent = task ? '↺ 重来' : '🗑 清空';
  const loading = !!state.pendingLoad;
  if (dom.confirmText) dom.confirmText.textContent = loading ? '打开转速表示例？现在的电路会被换掉' : task ? '重来这一关？' : '清空画布？';
  if (dom.confirmYes) dom.confirmYes.textContent = loading ? '打开' : task ? '重来' : '清空';
  renderPanel(dom, state, space);
  renderPackBox(dom, state);
  renderChipView(dom, state, space);
}
