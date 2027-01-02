// 入口：指针事件 → action，state → render。
import { createEditor, reduce, activeSpace } from './lib/editor.js';
import {
  hitTest, dropHit, terminalPoint, snap, GRID, wirePoints, nearestOnRoute, startTrace, stepTrace, tracePath, dragSegment,
} from './lib/geometry.js';
import { render, miniArt, miniBox, buzzerVolumes } from './view.js';
import { mechPose, boundWheel } from './lib/pose.js';
import { tachometerPreset } from './lib/tachometer.js';
import { createBuzzer } from './sound.js';
import { taskListHtml, parseAnswer } from './lib/taskbar.js';
import { encodeCircuit, decodeCircuit, shareUrl, codeFromHash, copyLink, canShare, shortLink, SHORTLINK_MAX } from './lib/share.js';
import { loadLibrary, saveLibrary, libraryDefs } from './lib/library.js';
import { chipMiniArt } from './lib/chip-art.js';
import { pinCandidates } from './lib/pack.js';
import { isTextEntry } from './lib/keys.js';
import { createFullscreen } from './lib/fullscreen.js';
import { HOME, fitView, clampView, viewBox, zoomAt, panBy, contentRect } from './lib/viewport.js';

const $ = sel => document.querySelector(sel);
const board = $('#board');
const dom = {
  board,
  wires: $('#wires'),
  parts: $('#parts'),
  overlay: $('#overlay'),
  palette: $('#palette'),
  panel: $('#panel'),
  banner: $('#banner'),
  confirm: $('#confirm'),
  confirmText: $('#confirm p'),
  confirmYes: $('#confirm [data-confirm="yes"]'),
  clearBtn: $('#clearBtn'),
  taskbar: $('#taskbar'),
  tasklist: $('#tasklist'),
  modeButtons: [...document.querySelectorAll('#modeSeg [data-mode]')],
  styleButtons: [...document.querySelectorAll('#styleSeg [data-style]')],
  muteBtn: $('#muteBtn'),
  undoBtn: $('#undoBtn'),
  shareBtn: $('#shareBtn'),
  toast: $('#toast'),
  shareBox: $('#shareBox'),
  chipBtn: $('#chipBtn'),
  packBox: $('#packBox'),
  chipView: $('#chipView'),
  // 打包面板上选中的图标、颜色（下标）。
  packPick: { icon: 0, color: 0, name: '' },
  packPins: () => pinPicks().filter(p => p.on).length,
};
const ghost = $('#ghost');

let state = createEditor();

// 「我的芯片」存在浏览器里；访问 localStorage 本身也可能抛异常（禁用存储的无痕窗口）。
const storage = (() => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
})();

export function dispatch(action) {
  const next = reduce(state, action);
  if (next === state) return;
  const prev = state;
  state = next;
  render(dom, state);
  // 启动时读出来的库不用马上写回去。
  if (state.library !== prev.library && action.type !== 'setLibrary') saveLibrary(storage, state.library);
  if (state.notice && state.notice.seq !== prev.notice?.seq) showToast(state.notice.text);
  board.closest('.stage')?.classList.toggle('boxing', !!state.boxing);
  if (!state.boxing && gesture?.box) { gesture = null; setOverlay(''); }
  if (state.packDraft !== prev.packDraft) drawPinPicker();
  // 换模式、换关、重来一关：视野回到能看全电路的位置。
  const key = spaceKey(state);
  if (key !== lastSpaceKey) { lastSpaceKey = key; fitContent(); }
}

// ---------- 视野 ----------
let view = null;
const boardSize = () => {
  const r = board.getBoundingClientRect();
  return { w: r.width, h: r.height };
};
const spaceKey = s => (s.mode === 'task' ? `task:${s.task.index}:${s.task.variantIndex}` : s.mode);
let lastSpaceKey = spaceKey(state);

function setView(v) {
  const size = boardSize();
  if (!size.w || !size.h) return;
  view = clampView(v, size);
  board.setAttribute('viewBox', viewBox(view, size).join(' '));
}

function fitContent() {
  const size = boardSize();
  if (!size.w || !size.h) return;
  const c = activeSpace(state).circuit;
  const pts = [...c.parts.map(p => [p.x, p.y]), ...c.wires.flatMap(w => wirePoints(c, w) ?? [])];
  setView(fitView(contentRect(pts), size));
}

// 相对画板左上角的屏幕像素。
function localPt(x, y) {
  const r = board.getBoundingClientRect();
  return [x - r.left, y - r.top];
}

// 进出全屏后画布尺寸会随系统动画变几次，这段时间里每次都重新看全电路。
const REFIT_MS = 1000;
let refitUntil = 0;

new ResizeObserver(() => {
  if (performance.now() < refitUntil) fitContent();
  else if (view) setView(view);
  else setView(fitView(HOME, boardSize()));
}).observe(board);

board.addEventListener('wheel', e => {
  e.preventDefault();
  if (!view) return;
  // 触控板捏合带 ctrlKey，步子小，放大倍数给足；普通滚轮一格约 100。
  const d = Math.max(-100, Math.min(100, e.deltaY));
  setView(zoomAt(view, Math.exp(-d * (e.ctrlKey ? 0.01 : 0.002)), localPt(e.clientX, e.clientY), boardSize()));
}, { passive: false });

// 画板上按着的手指；两根手指时进入捏合缩放。
const pointers = new Map();
let pinch = null;
const pinchInfo = () => {
  const [a, b] = [...pointers.values()];
  return { mid: localPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) };
};

const DRAG_PX = 8;

function toGrid(e) {
  const pt = board.createSVGPoint();
  pt.x = e.clientX;
  pt.y = e.clientY;
  const p = pt.matrixTransform(board.getScreenCTM().inverse());
  return [p.x / GRID, p.y / GRID];
}
const scale = () => board.getScreenCTM()?.a || 1;
const circuit = () => activeSpace(state).circuit;
const mech = () => activeSpace(state).mech;

// ---------- 画布 ----------
// 手势在按下时锁定命中类型（gesture.hit.kind），移动中不改判。
let gesture = null;

// 清空叠加层时，打包面板还开着就留下引脚圆圈。
function setOverlay(html) {
  dom.overlay.innerHTML = html || pinPickerHtml();
}

// 打包面板打开时：画出框，框里的接线点画成圆圈。实心的是引脚（自动的不能取消），空心的点一下变成引脚。
const PIN_PICK_R = 0.6;
function pinPicks() {
  const d = state.packDraft;
  if (!d) return [];
  const extra = new Set(d.extra.map(p => `${p.part}.${p.term}`));
  return pinCandidates(circuit(), d.rect).map(p => ({ ...p, on: p.auto || extra.has(`${p.part}.${p.term}`) }));
}
function drawPinPicker() {
  setOverlay('');
}
function pinPickerHtml() {
  const d = state.packDraft;
  if (!d) return '';
  const { x0, y0, x1, y1 } = d.rect;
  let html = `<rect class="box-rect" x="${Math.min(x0, x1) * GRID}" y="${Math.min(y0, y1) * GRID}" ` +
    `width="${Math.abs(x1 - x0) * GRID}" height="${Math.abs(y1 - y0) * GRID}" rx="8"/>`;
  for (const p of pinPicks()) {
    const cls = p.auto ? 'pin-pick auto' : p.on ? 'pin-pick on' : 'pin-pick';
    html += `<circle class="${cls}" cx="${p.at[0] * GRID}" cy="${p.at[1] * GRID}" r="${0.42 * GRID}"/>`;
  }
  return html;
}
function pickPinAt(g) {
  let best = null, bestD = PIN_PICK_R;
  for (const p of pinPicks()) {
    const d = Math.hypot(p.at[0] - g[0], p.at[1] - g[1]);
    if (d <= bestD) { best = p; bestD = d; }
  }
  return best;
}

const toPts = pts => pts.map(([x, y]) => `${x * GRID},${y * GRID}`).join(' ');
const partById = id => circuit().parts.find(x => x.id === id);
const wireById = id => circuit().wires.find(w => w.id === id);
const sameEnd = (a, b) => a.part !== undefined && a.part === b.part && a.term === b.term;

// 拉线的落点：别的端点、另一根导线上的点，或者只是手指位置（end 为 null）。
function dropTarget(g, from) {
  const target = dropHit(circuit(), g, scale(), mech());
  if (target?.kind === 'terminal' && !sameEnd(from, target)) {
    const pt = terminalPoint(partById(target.part), target.term, circuit().chips);
    return {
      end: { part: target.part, term: target.term },
      pt,
      mark: `<circle cx="${pt[0] * GRID}" cy="${pt[1] * GRID}" r="16" fill="none" stroke="#0ea5b7" stroke-width="4"/>`,
    };
  }
  if (target?.kind === 'wire' && target.id !== from.wire) {
    const pts = wirePoints(circuit(), wireById(target.id));
    if (pts) {
      const { P } = nearestOnRoute(pts, g);
      return { end: { wire: target.id, at: P }, pt: P, mark: `<circle cx="${P[0] * GRID}" cy="${P[1] * GRID}" r="10" fill="#0ea5b7"/>` };
    }
  }
  return { end: null, pt: g, mark: '' };
}

// 松手时按落点连线；路线取手指轨迹。
function finishWire(gs, g) {
  const d = dropTarget(g, gs.from);
  if (!d.end) return;
  dispatch({ type: 'connect', from: gs.from, to: d.end, via: tracePath(gs.trace, d.pt).slice(1, -1) });
}

board.addEventListener('pointerdown', e => {
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    // 第二根手指落下：放弃第一根手指正在做的事，改成捏合。
    if (gesture) {
      releaseButton(gesture);
      gesture = null;
      setOverlay('');
    }
    pinch = pinchInfo();
    try { board.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    e.preventDefault();
    return;
  }
  if (gesture || pinch || pointers.size > 2) return;
  const g = toGrid(e);
  if (state.packDraft) {
    // 打包面板打开时：点框里的接线点加或去掉引脚，别的点击不动电路。
    const p = pickPinAt(g);
    if (p && !p.auto) dispatch({ type: 'togglePin', part: p.part, term: p.term });
    e.preventDefault();
    return;
  }
  if (state.boxing) {
    // 框选：按下记起点，移动时画虚线框，松开交给 boxDrawn。
    gesture = { id: e.pointerId, box: true, start: g, end: g, hit: null };
    try { board.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    e.preventDefault();
    return;
  }
  const c = circuit();
  const selWire = state.selection?.kind === 'wire' ? state.selection.id : null;
  const hit = hitTest(c, g, scale(), selWire, mech());
  gesture = { id: e.pointerId, hit, selWire, sx: e.clientX, sy: e.clientY, px: e.clientX, py: e.clientY, moved: false, dragging: false };
  if (hit?.kind === 'lever' && c.parts.find(x => x.id === hit.id)?.type === 'button') {
    // 按钮：按下就接通，松手时在 endGesture 里松开。
    gesture.pressed = hit.id;
    dispatch({ type: 'press', id: hit.id });
  } else if (hit?.kind === 'part') {
    // 拖动偏移按实际姿态算：粘在转轮上的磁铁存的 x, y 是轮心，不是它画出来的位置。
    const p = c.parts.find(x => x.id === hit.id);
    const pose = mechPose(c, mech(), p);
    gesture.offset = [pose.x - g[0], pose.y - g[1]];
    // 粘住的磁铁：第一次移动一定要派发 move（把它解绑），哪怕落在同一个格点上。
    gesture.last = boundWheel(c, p) ? null : [p.x, p.y];
  } else if (hit?.kind === 'terminal') {
    gesture.from = { part: hit.part, term: hit.term };
    gesture.trace = startTrace(terminalPoint(c.parts.find(x => x.id === hit.part), hit.term, c.chips));
  } else if (hit?.kind === 'handle') {
    const w = c.wires.find(x => x.id === hit.wire);
    gesture.base = wirePoints(c, w);
    gesture.seg = hit.seg;
    gesture.down = g;
    gesture.lastVia = JSON.stringify(Array.isArray(w.via) ? w.via : gesture.base.slice(1, -1));
  } else if (hit?.kind === 'wire') {
    const { P } = nearestOnRoute(wirePoints(c, c.wires.find(x => x.id === hit.id)), g);
    gesture.from = { wire: hit.id, at: P };
    gesture.trace = startTrace(P);
  }
  try { board.setPointerCapture(e.pointerId); } catch { /* 指针已结束时忽略 */ }
  e.preventDefault();
});

// 按住按钮时手指移出画板也算松手。
function releaseButton(gs) {
  if (!gs.pressed) return;
  dispatch({ type: 'release', id: gs.pressed });
  gs.pressed = null;
}

board.addEventListener('pointermove', e => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch) {
    if (pointers.size < 2 || !view) return;
    const now = pinchInfo();
    const size = boardSize();
    const zoomed = zoomAt(view, now.dist / pinch.dist, now.mid, size);
    setView(panBy(zoomed, now.mid[0] - pinch.mid[0], now.mid[1] - pinch.mid[1], size));
    pinch = now;
    return;
  }
  if (!gesture || e.pointerId !== gesture.id) return;
  if (gesture.box) {
    gesture.end = toGrid(e);
    const [x0, y0] = gesture.start, [x1, y1] = gesture.end;
    setOverlay(`<rect class="box-rect" x="${Math.min(x0, x1) * GRID}" y="${Math.min(y0, y1) * GRID}" ` +
      `width="${Math.abs(x1 - x0) * GRID}" height="${Math.abs(y1 - y0) * GRID}" rx="8"/>`);
    return;
  }
  if (gesture.pressed) {
    const r = board.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) releaseButton(gesture);
    return;
  }
  const dist = Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy);
  if (dist > DRAG_PX) gesture.moved = true;
  const { hit } = gesture;
  if (!hit) {
    // 拖空白处：移动画面。
    if (gesture.moved && view) {
      setView(panBy(view, e.clientX - gesture.px, e.clientY - gesture.py, boardSize()));
      board.classList.add('panning');
    }
    gesture.px = e.clientX;
    gesture.py = e.clientY;
    return;
  }
  const g = toGrid(e);
  if (hit?.kind === 'terminal' || (hit?.kind === 'wire' && gesture.moved)) {
    const samples = e.getCoalescedEvents?.() ?? [];
    for (const ev of samples.length ? samples : [e]) gesture.trace = stepTrace(gesture.trace, toGrid(ev));
    const d = dropTarget(g, gesture.from);
    setOverlay(`<polyline class="preview" points="${toPts(tracePath(gesture.trace, d.pt))}"/>${d.mark}`);
  } else if (hit?.kind === 'handle' && gesture.moved) {
    // 传相对按下位置的位移，不传指针绝对坐标。
    const via = dragSegment(gesture.base, gesture.seg, [g[0] - gesture.down[0], g[1] - gesture.down[1]]);
    const key = JSON.stringify(via);
    if (key !== gesture.lastVia) {
      dispatch({ type: 'setWireVia', id: hit.wire, via, coalesce: gesture.dragging });
      gesture.dragging = true;
      gesture.lastVia = key;
    }
  } else if (hit?.kind === 'part' && gesture.moved) {
    const [x, y] = snap([g[0] + gesture.offset[0], g[1] + gesture.offset[1]]);
    if (!gesture.last || x !== gesture.last[0] || y !== gesture.last[1]) {
      dispatch({ type: 'move', id: hit.id, x, y, coalesce: gesture.dragging });
      gesture.dragging = true;
      gesture.last = [x, y];
    }
  }
});

function endGesture(e, cancelled) {
  pointers.delete(e.pointerId);
  if (pinch) {
    if (pointers.size < 2) pinch = null;
    return;
  }
  if (!gesture || e.pointerId !== gesture.id) return;
  const gs = gesture;
  const { hit, moved } = gs;
  gesture = null;
  setOverlay('');
  board.classList.remove('panning');
  // 按钮不论抬起还是取消都松开，也不再切换。
  if (gs.pressed !== undefined) { releaseButton(gs); return; }
  if (cancelled) return;
  const g = toGrid(e);
  if (gs.box) {
    const [x0, y0] = gs.start;
    if (Math.hypot(g[0] - x0, g[1] - y0) < 0.5) return; // 只是点了一下，不算框
    dispatch({ type: 'boxDrawn', rect: { x0, y0, x1: g[0], y1: g[1] } });
    return;
  }
  if (!hit) {
    if (!moved) dispatch({ type: 'select', target: null });
    return;
  }
  switch (hit.kind) {
    case 'terminal':
      if (!moved && partById(hit.part)?.type === 'node') {
        dispatch({ type: 'select', target: { kind: 'part', id: hit.part } });
        break;
      }
      finishWire(gs, g);
      break;
    case 'handle':
      if (!moved) dispatch({ type: 'splitWire', id: hit.wire, at: g });
      break;
    case 'lever':
      if (!moved) dispatch({ type: 'toggle', id: hit.id });
      break;
    case 'part':
      if (!moved) dispatch({ type: 'select', target: { kind: 'part', id: hit.id } });
      // 拖完磁铁松手：落在转轮边上就粘上，和这次拖动合成一条撤销记录。
      else if (gs.dragging && partById(hit.id)?.type === 'magnet') dispatch({ type: 'drop', id: hit.id, coalesce: true });
      break;
    case 'wire':
      if (moved) finishWire(gs, g);
      else if (gs.selWire === hit.id) dispatch({ type: 'splitWire', id: hit.id, at: g });
      else dispatch({ type: 'select', target: { kind: 'wire', id: hit.id } });
      break;
    default:
  }
}
board.addEventListener('pointerup', e => endGesture(e, false));
board.addEventListener('pointercancel', e => endGesture(e, true));
// 指针捕获丢失（系统手势、切后台等）也当作取消，保证按住的按钮会松开。
board.addEventListener('lostpointercapture', e => endGesture(e, true));

// ---------- 元件栏 ----------
let palDrag = null;
const paletteEl = dom.palette;

paletteEl.addEventListener('pointerdown', e => {
  const del = e.target.closest('[data-chip-del]');
  if (del) { e.preventDefault(); dispatch({ type: 'deleteLibraryChip', id: del.dataset.chipDel }); return; }
  const item = e.target.closest('.pal-item');
  if (!item || item.classList.contains('empty') || palDrag) return;
  palDrag = { id: e.pointerId, type: item.dataset.type, chip: item.dataset.chip, sx: e.clientX, sy: e.clientY, active: false };
  try { paletteEl.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
});

// 移动、松手挂在 window 上：指针第一次移动就可能已经离开元件栏。
window.addEventListener('pointermove', e => {
  if (!palDrag || e.pointerId !== palDrag.id) return;
  if (!palDrag.active) {
    const dx = e.clientX - palDrag.sx, dy = e.clientY - palDrag.sy;
    if (Math.hypot(dx, dy) < DRAG_PX) return;
    palDrag.active = true;
    ghost.innerHTML = palDrag.chip ? chipMiniArt(libraryDefs(state.library)[palDrag.chip]) : miniArt(palDrag.type, state.style);
    ghost.hidden = false;
  }
  e.preventDefault();
  placeGhost(e);
});

// 拖动中的小图按画板当前缩放显示，和落下后一样大；在画板上时对齐到落点格子。
function placeGhost(e) {
  const ctm = board.getScreenCTM();
  if (!ctm) return;
  const k = ctm.a;
  const [bx, by, bw, bh] = miniBox(palDrag.type);
  let ox = e.clientX, oy = e.clientY;
  const r = board.getBoundingClientRect();
  if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
    const [gx, gy] = snap(toGrid(e));
    const pt = board.createSVGPoint();
    pt.x = gx * GRID;
    pt.y = gy * GRID;
    ({ x: ox, y: oy } = pt.matrixTransform(ctm));
  }
  Object.assign(ghost.style, {
    left: `${ox + bx * k}px`, top: `${oy + by * k}px`, width: `${bw * k}px`, height: `${bh * k}px`,
  });
}

function endPalette(e, cancelled) {
  if (!palDrag || e.pointerId !== palDrag.id) return;
  const { type, chip, active } = palDrag;
  palDrag = null;
  ghost.hidden = true;
  ghost.innerHTML = '';
  if (cancelled || !active) return;
  const r = board.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  const [x, y] = snap(toGrid(e));
  if (chip) dispatch({ type: 'placeChip', ref: chip, x, y });
  else dispatch({ type: 'place', partType: type, x, y });
}
window.addEventListener('pointerup', e => endPalette(e, false));
window.addEventListener('pointercancel', e => endPalette(e, true));

// ---------- 参数面板 ----------
let sliding = false;
dom.panel.addEventListener('click', e => {
  const btn = e.target.closest('[data-action]');
  const sel = state.selection;
  if (!btn || !sel) return;
  const id = sel.id;
  switch (btn.dataset.action) {
    case 'param':
      dispatch({ type: 'setParam', id, key: btn.dataset.key, value: JSON.parse(btn.dataset.value) });
      break;
    case 'toggle': dispatch({ type: 'toggle', id }); break;
    case 'repair': dispatch({ type: 'repair', id }); break;
    case 'repairChip': dispatch({ type: 'repairChip', id }); break;
    case 'rotate': dispatch({ type: 'rotate', id }); break;
    case 'deletePart': dispatch({ type: 'deletePart', id }); break;
    case 'deleteWire': dispatch({ type: 'deleteWire', id }); break;
    case 'peek': {
      const ref = partById(id)?.params?.ref;
      if (ref) dispatch({ type: 'peekChip', ref });
      break;
    }
    case 'unpack': dispatch({ type: 'unpack', id }); break;
    case 'collect': dispatch({ type: 'collectChip', id }); break;
    case 'tachometer':
      dispatch({ type: 'openExample', circuit: tachometerPreset() });
      // 直接载入了（没有弹确认框）才对准示例；要确认的在点「打开」之后对准。
      if (!state.pendingLoad) fitContent();
      break;
    default:
  }
});
dom.panel.addEventListener('input', e => {
  const input = e.target;
  if (input.type !== 'range' || state.selection?.kind !== 'part') return;
  dispatch({ type: 'setParam', id: state.selection.id, key: input.dataset.key, value: Number(input.value), coalesce: sliding });
  sliding = true;
});
dom.panel.addEventListener('change', () => { sliding = false; });
dom.panel.addEventListener('pointerup', () => { sliding = false; });

// ---------- 顶栏与确认 ----------
for (const b of dom.modeButtons) b.addEventListener('click', () => dispatch({ type: 'setMode', mode: b.dataset.mode }));
for (const b of dom.styleButtons) b.addEventListener('click', () => dispatch({ type: 'setStyle', style: b.dataset.style }));
dom.undoBtn.addEventListener('click', () => dispatch({ type: 'undo' }));
dom.clearBtn.addEventListener('click', () => dispatch({ type: 'askClear' }));
dom.muteBtn.addEventListener('click', () => dispatch({ type: 'toggleMute' }));
// ---------- 全屏 ----------
const fullBtn = $('#fullBtn');
const fullscreen = createFullscreen(document, on => {
  document.body.classList.toggle('fullscreen', on);
  fullBtn.textContent = on ? '✕ 退出全屏' : '⛶ 全屏';
  refitUntil = performance.now() + REFIT_MS;
  fitContent();
});
fullBtn.addEventListener('click', () => fullscreen.toggle());
// ---------- 芯片 ----------
dom.chipBtn.addEventListener('click', () => dispatch({ type: state.boxing || state.packDraft ? 'cancelBox' : 'startBox' }));
dom.packBox.addEventListener('click', e => {
  const icon = e.target.closest('[data-icon]'), color = e.target.closest('[data-color]'), act = e.target.closest('[data-pack]');
  if (icon || color) {
    const key = icon ? 'icon' : 'color';
    const el = icon ?? color;
    dom.packPick[key] = Number(el.dataset[key]);
    for (const b of dom.packBox.querySelectorAll(`[data-${key}]`)) b.classList.toggle('on', b === el);
    return;
  }
  if (!act) return;
  if (act.dataset.pack === 'cancel') { dom.packPick.name = ''; dispatch({ type: 'cancelBox' }); return; }
  const id = `k${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`;
  dispatch({ type: 'pack', id, icon: dom.packPick.icon, color: dom.packPick.color, name: dom.packPick.name });
  dom.packPick.name = '';
});
// 面板标题就是模块名字：回车或点别处就改名，Esc 放弃。
dom.panel.addEventListener('keydown', e => {
  if (!e.target.matches('.chip-title')) return;
  if (e.key === 'Enter') e.target.blur();
  if (e.key === 'Escape') { e.target.value = e.target.defaultValue; e.target.blur(); }
});
dom.panel.addEventListener('change', e => {
  if (!e.target.matches('.chip-title')) return;
  const ref = state.selection?.kind === 'part' ? partById(state.selection.id)?.params?.ref : null;
  if (ref) dispatch({ type: 'renameChip', id: ref, name: e.target.value });
});
// 打包面板里打的名字记下来：点引脚会重画面板，名字不能丢。
dom.packBox.addEventListener('input', e => {
  if (e.target.matches('[data-pack-name]')) dom.packPick.name = e.target.value;
});
dom.chipView.addEventListener('click', e => {
  if (e.target.closest('[data-peek-close]')) { dispatch({ type: 'peekClose' }); return; }
  if (e.target.closest('[data-peek-back]')) { dispatch({ type: 'peekBack' }); return; }
  const g = e.target.closest('[data-peek]');
  if (g) { dispatch({ type: 'peekChip', ref: g.dataset.peek }); return; }
  if (e.target === dom.chipView) dispatch({ type: 'peekClose' });
});

dom.confirm.addEventListener('click', e => {
  const b = e.target.closest('[data-confirm]');
  if (!b) return;
  const loading = b.dataset.confirm === 'yes' && !!state.pendingLoad && state.mode === 'free';
  dispatch({ type: b.dataset.confirm === 'yes' ? 'confirmClear' : 'cancelClear' });
  if (loading) fitContent();
});

// ---------- 分享 ----------
// 提示条停留时间按字数算：3 秒起，每个字加 0.25 秒，最长 10 秒；点一下提前关掉。
let toastTimer = null;
const toastMs = text => Math.min(10000, 3000 + 250 * [...text].length);
function hideToast() {
  clearTimeout(toastTimer);
  dom.toast.hidden = true;
}
function showToast(text) {
  dom.toast.textContent = text;
  dom.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, toastMs(text));
}
dom.toast.addEventListener('click', hideToast);

// 链接只记录点分享那一刻的电路，地址栏不动。优先用短链，短链服务不可用时退回把电路写在 # 后面的长链接。copyLink 要在点击回调里同步发起（Safari 的剪贴板限制）。
dom.shareBtn.addEventListener('click', () => {
  const c = state.free.circuit;
  if (!c.parts.length) { showToast('先搭一个电路再分享'); return; }
  if (!canShare()) { showToast('这个浏览器太旧，不能分享'); return; }
  // 短链服务一条最多收 SHORTLINK_MAX 个字符：作品太大就不去请求，直接用长链接。
  let tooBig = false;
  const urlPromise = encodeCircuit(c).then(async code => {
    if (code.length > SHORTLINK_MAX) {
      tooBig = true;
      showToast('作品太大，没法生成短链接');
      return shareUrl(location.href, code);
    }
    return (await shortLink(location.origin, code)) ?? shareUrl(location.href, code);
  });
  copyLink({ clipboard: navigator.clipboard, ClipboardItem: window.ClipboardItem }, urlPromise).then(async ok => {
    if (ok) { showToast(tooBig ? '作品太大，没法生成短链接，已复制长链接' : '链接已复制，发给朋友吧'); return; }
    // 剪贴板不可用：弹框让人手动复制。
    const input = dom.shareBox.querySelector('input');
    input.value = await urlPromise;
    dom.shareBox.hidden = false;
    input.select();
    input.setSelectionRange(0, input.value.length); // iOS 上 select() 对只读框常常选不中
  });
});
dom.shareBox.addEventListener('click', e => {
  if (e.target.closest('[data-share="close"]')) dom.shareBox.hidden = true;
});

// ---------- 防干扰 ----------
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('keydown', e => {
  if (isTextEntry(e.target)) return; // 文字输入框里的按键（含退格）不当作编辑快捷键
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); dispatch({ type: 'undo' }); return; }
  if (e.key === 'Escape') {
    if (state.peek.length) dispatch({ type: 'peekClose' });
    else if (state.boxing || state.packDraft) dispatch({ type: 'cancelBox' });
    else if (fullscreen.active) fullscreen.exit();
    return;
  }
  const sel = state.selection;
  if (sel && (e.key === 'Delete' || e.key === 'Backspace')) {
    dispatch({ type: sel.kind === 'part' ? 'deletePart' : 'deleteWire', id: sel.id });
  }
});

// ---------- 小任务 ----------
dom.tasklist.querySelector('.tasklist-body').innerHTML = taskListHtml();
function onTaskClick(e) {
  const pick = e.target.closest('[data-task]');
  if (pick) {
    dom.tasklist.hidden = true;
    dispatch({ type: 'chooseTask', index: Number(pick.dataset.task) });
    return;
  }
  const g = e.target.closest('[data-guess-key]');
  if (g) { dispatch({ type: 'guessPick', slot: Number(g.dataset.guessSlot), key: g.dataset.guessKey }); return; }
  const b = e.target.closest('[data-task-action]');
  if (!b) return;
  if (b.dataset.taskAction === 'list') dom.tasklist.hidden = false;
  else if (b.dataset.taskAction === 'close') dom.tasklist.hidden = true;
  else if (b.dataset.taskAction === 'next') dispatch({ type: 'nextTask' });
  else if (b.dataset.taskAction === 'guess') dispatch({ type: 'guessSubmit' });
  else if (b.dataset.taskAction === 'submit') {
    const value = parseAnswer($('#answerInput')?.value);
    if (value !== null) dispatch({ type: 'submitAnswer', value });
  } else if (b.dataset.taskAction === 'accuse') {
    if (state.selection) dispatch({ type: 'accuse', target: state.selection });
  }
}
dom.taskbar.addEventListener('click', onTaskClick);
dom.tasklist.addEventListener('click', onTaskClick);

// ---------- 声音与定时循环 ----------
const buzzer = createBuzzer();
// iOS 不把 pointerdown（touchstart）算作能解锁音频的手势，要 touchend / click。
for (const ev of ['pointerdown', 'touchend', 'click']) {
  window.addEventListener(ev, () => buzzer.unlock(), { capture: true });
}

let lastT = null;
// 继电器翻转次数：活动工作区的 relays.flips 变大就咔哒一声；换模式时只重记基数。
let lastFlips = 0, lastMode = null;
function frame(t) {
  const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, (t - lastT) / 1000));
  lastT = t;
  if (dt > 0) dispatch({ type: 'tick', dt });
  buzzer.update(buzzerVolumes(state), state.muted);
  const flips = activeSpace(state).relays?.flips ?? 0;
  if (state.mode === lastMode && flips > lastFlips) buzzer.click(state.muted);
  lastFlips = flips;
  lastMode = state.mode;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

render(dom, state);
dispatch({ type: 'setLibrary', library: loadLibrary(storage) });

// 打开分享链接：载入链接里的电路。页面已开着时把链接粘进地址栏只触发 hashchange，也要载入。
async function loadFromHash() {
  const code = codeFromHash(location.hash);
  if (!code) return;
  if (!canShare()) { showToast('这个浏览器太旧，打不开分享的电路'); return; }
  const c = await decodeCircuit(code);
  if (!c) { showToast('链接里的电路打不开'); return; }
  dispatch({ type: 'loadShared', circuit: c });
  fitContent();
}
window.addEventListener('hashchange', loadFromHash);
loadFromHash();
