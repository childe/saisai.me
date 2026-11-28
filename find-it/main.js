// 找一找：相机、点击、动画和界面。房间怎么搭在 scene.js，纯逻辑在 logic.js。
import * as THREE from '../maze-3d/vendor/three.module.js';
import {
  ROOMS,
  ROOM_NAMES,
  PENCIL_COUNT,
  parseRoom,
  mulberry32,
  createRound,
  formatTime,
  isClick,
  clamp,
  shortestAngle,
} from './logic.js';
import { buildRoom, makePencil } from './scene.js';
import { createSfx } from './sound.js';
import { createView, pickQuality } from './render.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const sfx = createSfx();

function supportsWebGL() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

if (!supportsWebGL()) {
  $('no-webgl').hidden = false;
  $('intro').hidden = true;
  throw new Error('no webgl');
}

const scene = new THREE.Scene();
scene.background = new THREE.Color('#fff8ec');
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 30);
camera.rotation.order = 'YXZ';
const gfx = createView(stage, scene, camera, pickQuality(location.search));
const renderer = gfx.renderer;

const FOV_MIN = 22;
const FOV_MAX = 70;
const PITCH_MIN = -1.25;
const PITCH_MAX = 0.7;
const view = { yaw: 0, pitch: 0, fov: 50 };
const LENS_SHIFT = 0.16;

function resize() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  gfx.setSize(w, h);
  camera.aspect = w / h;
  // 竖屏时把横向视野放宽一点，不然只能看到一小条
  camera.fov = w < h ? Math.min(FOV_MAX + 10, view.fov * 1.25) : view.fov;
  // 镜头平移：画面往下移，平视也能看到地上的东西，墙角和柜子的竖线不会歪
  camera.setViewOffset(w, h, 0, h * LENS_SHIFT, w, h);
  camera.updateProjectionMatrix();
  dirty = true;
}

function applyView() {
  camera.rotation.set(view.pitch, view.yaw, 0);
  resize();
}

// ---------- 动画 ----------

const tweens = new Map();
let dirty = true;

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function tween(obj, to, dur = 0.35, done) {
  tweens.set(obj, {
    obj,
    t: 0,
    dur,
    from: { pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone() },
    to,
    done,
  });
}

const effects = [];

function stepAnimations(dt) {
  for (const [obj, tw] of tweens) {
    tw.t = Math.min(1, tw.t + dt / tw.dur);
    const k = ease(tw.t);
    if (tw.to.pos) obj.position.lerpVectors(tw.from.pos, tw.to.pos, k);
    if (tw.to.quat) obj.quaternion.slerpQuaternions(tw.from.quat, tw.to.quat, k);
    if (tw.to.scale) obj.scale.lerpVectors(tw.from.scale, tw.to.scale, k);
    if (tw.t >= 1) {
      tweens.delete(obj);
      if (tw.done) tw.done();
    }
    dirty = true;
  }
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.t += dt;
    const k = Math.min(1, e.t / e.dur);
    e.step(k);
    if (k >= 1) effects.splice(i, 1);
    dirty = true;
  }
}

function effect(dur, step) {
  effects.push({ t: 0, dur, step });
}

// ---------- 一局 ----------

let room = null;
let round = null;
let roomKey = parseRoom(location.search);
let startAt = 0;
let hints = 0;
let piles = new Map();
let busy = false;

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed') ? Number(params.get('seed')) : null;

function disposeRoom() {
  if (!room) return;
  scene.remove(room.group);
  // 材质和贴图在 materials.js 里缓存，两个房间共用，这里只释放几何体
  room.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && o.material.envMap) o.material.envMap.dispose();
  });
  room = null;
}

function placePencil(s) {
  const p = makePencil();
  p.position.set(...s.pos);
  p.rotation.set(...s.rot);
  p.userData.act = { type: 'pencil', spotId: s.id };
  s.host.add(p);
  return p;
}

function newRound(key, seed) {
  disposeRoom();
  tweens.clear();
  effects.length = 0;
  roomKey = key;
  room = buildRoom(key);
  scene.add(room.group);
  gfx.setupRoom(room);
  const rng = mulberry32(seed ?? (Math.random() * 2 ** 32) >>> 0);
  round = createRound(room.spots, rng);
  // ?all=1 在每个藏点都放一支，检查藏点用
  const show = params.get('all') === '1' ? room.spots : round.hidden;
  room.pencils = show.map(placePencil);
  gfx.bakeMirrors(room);
  piles = new Map();
  hints = 0;
  busy = false;
  startAt = performance.now();
  view.yaw = room.camera.yaw;
  view.pitch = room.camera.pitch;
  view.fov = 50;
  camera.position.set(...room.camera.pos);
  applyView();
  for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed', String(b.dataset.room === key));
  updateFound();
  $('win').hidden = true;
  const url = new URL(location.href);
  url.searchParams.set('room', key);
  history.replaceState(null, '', url);
  dirty = true;
}

function updateFound() {
  const n = round.found.size;
  $('found-count').textContent = `${n} / ${PENCIL_COUNT}`;
  document.querySelectorAll('.found-pencil').forEach((el, i) => el.classList.toggle('got', i < n));
}

let toastTimer = 0;
function toast(text, ms = 2200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- 点击 ----------

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function ancestorWith(obj, test) {
  for (let o = obj; o; o = o.parent) if (test(o)) return o;
  return null;
}

// 返回第一个挡住视线的东西上能点的那一层；被拿走的东西不挡视线
function pick(clientX, clientY) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  for (const hit of raycaster.intersectObject(room.group, true)) {
    if (ancestorWith(hit.object, (o) => o.userData.taken)) continue;
    return ancestorWith(hit.object, (o) => o.userData.act);
  }
  return null;
}

function furnitureOf(obj) {
  return ancestorWith(obj, (o) => o.userData.furniture);
}

function nameOf(obj) {
  const f = furnitureOf(obj);
  return f ? f.userData.name : '';
}

const tmpQ = new THREE.Quaternion();
const box3 = new THREE.Box3();

// 拿出来的东西在家具前面的地上排开：4 列 3 排，满了往上叠
const PILE_COLS = 4;
const PILE_ROWS = 3;
function pileTarget(obj, anchorObj, lay) {
  let anchor;
  let key;
  if (anchorObj.userData.pileAt) {
    anchor = anchorObj.userData.pileAt.clone();
    key = anchorObj.uuid;
  } else {
    anchor = anchorObj.localToWorld(anchorObj.userData.pile.clone());
    key = anchorObj.userData.furniture;
  }
  room.group.worldToLocal(anchor);
  if (!piles.has(key)) piles.set(key, { n: 0, heights: new Array(PILE_COLS * PILE_ROWS).fill(0) });
  const pile = piles.get(key);
  const i = pile.n++;
  const slot = i % pile.heights.length;
  const col = (slot % PILE_COLS) - (PILE_COLS - 1) / 2;
  const row = Math.floor(slot / PILE_COLS);
  const fy = anchorObj.userData.furniture ? anchorObj.rotation.y : 0;
  const right = new THREE.Vector3(Math.cos(fy), 0, -Math.sin(fy));
  const fwd = new THREE.Vector3(Math.sin(fy), 0, Math.cos(fy));
  const pos = anchor.add(right.multiplyScalar(col * 0.3)).add(fwd.multiplyScalar(row * 0.3));
  const ry = fy + ((i * 47) % 9) * 0.07 - 0.3;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
  q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(lay[0], 0, lay[1])));
  // 放平后量一下高度，叠在这一格已有的东西上面。obj 已经挂在 room.group 下
  const saveQ = obj.quaternion.clone();
  const saveP = obj.position.clone();
  obj.quaternion.copy(q);
  obj.position.set(0, 0, 0);
  obj.updateMatrixWorld(true);
  box3.setFromObject(obj);
  obj.quaternion.copy(saveQ);
  obj.position.copy(saveP);
  obj.updateMatrixWorld(true);
  pos.y = pile.heights[slot] - box3.min.y;
  pile.heights[slot] += box3.max.y - box3.min.y;
  return { pos, quat: q };
}

function setOpen(obj, open) {
  const a = obj.userData.act;
  a.open = open;
  const b = obj.userData.base;
  const [mx, my, mz] = open ? a.move : [0, 0, 0];
  const [rx, ry, rz] = open ? a.rot : [0, 0, 0];
  const s = open ? a.scale : [1, 1, 1];
  tween(obj, {
    pos: b.pos.clone().add(new THREE.Vector3(mx, my, mz)),
    quat: b.quat.clone().multiply(tmpQ.setFromEuler(new THREE.Euler(rx, ry, rz))),
    scale: b.scale.clone().multiply(new THREE.Vector3(...s)),
  });
}

function act(obj) {
  const a = obj.userData.act;
  if (a.type === 'toggle') {
    if (!a.open && a.group) {
      for (const o of obj.parent.children) {
        const oa = o.userData.act;
        if (o !== obj && oa && oa.group === a.group && oa.open) setOpen(o, false);
      }
    }
    setOpen(obj, !a.open);
    sfx.play(a.open ? a.sound : 'close');
  } else if (a.type === 'take') {
    const anchor = ancestorWith(obj, (o) => o.userData.pileAt || o.userData.furniture);
    room.group.attach(obj);
    const target = pileTarget(obj, anchor, a.lay);
    obj.userData.taken = true;
    obj.userData.act = null;
    const lift = obj.position.clone();
    lift.y += 0.25;
    tween(obj, { pos: lift }, 0.18, () => tween(obj, target, 0.4));
    sfx.play('take');
  } else if (a.type === 'decoy') {
    toast(a.text);
    sfx.play('nope');
    wiggle(obj, 0.12);
  } else if (a.type === 'pencil') {
    foundPencil(obj, a.spotId);
  }
}

function foundPencil(p, spotId) {
  const res = round.find(spotId);
  if (!res.added) return;
  p.userData.act = null;
  sfx.play('found');
  updateFound();
  const where = nameOf(p);
  toast(res.done ? '两支铅笔都找到啦！' : `在${where}里找到 1 支铅笔！还有 1 支`);
  // 铅笔飞到眼前转一圈再消失
  scene.attach(p);
  const front = camera.localToWorld(new THREE.Vector3(0, -0.11, -0.45));
  const q = camera.quaternion.clone().multiply(tmpQ.setFromEuler(new THREE.Euler(0, 0, 0.3)));
  tween(p, { pos: front, quat: q, scale: new THREE.Vector3(1.2, 1.2, 1.2) }, 0.6, () => {
    const base = p.quaternion.clone();
    effect(0.8, (k) => {
      p.quaternion.copy(base).multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), k * Math.PI * 2));
      if (k >= 1) {
        p.removeFromParent();
        if (res.done) win();
      }
    });
  });
  if (res.done) busy = true;
}

function wiggle(obj, amp = 0.05) {
  const base = obj.rotation.y;
  effect(0.7, (k) => {
    obj.rotation.y = base + Math.sin(k * Math.PI * 6) * amp * (1 - k);
  });
}

const BEST_KEY = 'find-it-best';
function readBest() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY)) || {};
  } catch {
    return {};
  }
}

function win() {
  const ms = performance.now() - startAt;
  sfx.play('win');
  $('win-time').textContent = `用时 ${formatTime(ms)}${hints ? `，用了 ${hints} 次提示` : ''}`;
  const best = readBest();
  const record = !hints && (!best[roomKey] || ms < best[roomKey]);
  if (record) {
    best[roomKey] = ms;
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(best));
    } catch {}
  }
  $('win-best').hidden = !best[roomKey];
  $('win-best').textContent = record ? '新纪录！' : `${ROOM_NAMES[roomKey]}最快：${formatTime(best[roomKey] || 0)}`;
  $('win').hidden = false;
}

// 相机转向下一支没找到的铅笔所在的家具，家具晃一晃
function hint() {
  if (busy) return;
  const key = round.nextHint();
  if (!key) return;
  hints++;
  const f = room.furniture[key];
  const c = new THREE.Box3().setFromObject(f).getCenter(new THREE.Vector3());
  const d = c.sub(camera.position);
  const yaw = view.yaw + shortestAngle(view.yaw, Math.atan2(-d.x, -d.z));
  // 有镜头平移时，画面中心比相机朝向低一点，补回这个角度让家具落在画面中间
  const shift = Math.atan(2 * LENS_SHIFT * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)) + shift, PITCH_MIN, PITCH_MAX);
  const y0 = view.yaw;
  const p0 = view.pitch;
  effect(0.6, (k) => {
    const e = ease(k);
    view.yaw = y0 + (yaw - y0) * e;
    view.pitch = p0 + (pitch - p0) * e;
    camera.rotation.set(view.pitch, view.yaw, 0);
    if (k >= 1) wiggle(f, 0.04);
  });
  toast(`看看${f.userData.name}`);
}

// ---------- 指针：拖动转头，双指或滚轮拉近，轻点是点击 ----------

const pointers = new Map();
let gesture = null;

function lookBy(dx, dy) {
  const k = 0.005 * (camera.fov / 60);
  view.yaw += dx * k;
  view.pitch = clamp(view.pitch + dy * k, PITCH_MIN, PITCH_MAX);
  camera.rotation.set(view.pitch, view.yaw, 0);
  dirty = true;
}

function zoomTo(fov) {
  view.fov = clamp(fov, FOV_MIN, FOV_MAX);
  resize();
}

const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    gesture = { pinch: Math.hypot(a.x - b.x, a.y - b.y), fov: view.fov };
  } else if (pointers.size === 1) {
    gesture = { moved: false };
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pointers.size === 2 && gesture && gesture.pinch) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomTo(gesture.fov * (gesture.pinch / Math.max(d, 1)));
    return;
  }
  if (pointers.size === 1 && gesture) {
    if (!gesture.moved && !isClick(e.clientX - p.sx, e.clientY - p.sy)) gesture.moved = true;
    if (gesture.moved) lookBy(dx, dy);
  }
});
function endPointer(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  if (gesture && !gesture.pinch && !gesture.moved && e.type === 'pointerup' && !busy) {
    const obj = pick(e.clientX, e.clientY);
    if (obj) act(obj);
  }
  if (pointers.size === 0) gesture = null;
  else if (gesture && gesture.pinch) gesture = { moved: true };
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    zoomTo(view.fov + e.deltaY * 0.03);
  },
  { passive: false },
);
window.addEventListener('keydown', (e) => {
  const step = 30;
  if (e.key === 'ArrowLeft') lookBy(step, 0);
  else if (e.key === 'ArrowRight') lookBy(-step, 0);
  else if (e.key === 'ArrowUp') lookBy(0, step);
  else if (e.key === 'ArrowDown') lookBy(0, -step);
  else if (e.key === '+' || e.key === '=') zoomTo(view.fov - 6);
  else if (e.key === '-') zoomTo(view.fov + 6);
});

$('zoom-in').addEventListener('click', () => zoomTo(view.fov - 8));
$('zoom-out').addEventListener('click', () => zoomTo(view.fov + 8));
$('hint').addEventListener('click', hint);
$('again').addEventListener('click', () => newRound(roomKey, fixedSeed));
$('win-again').addEventListener('click', () => newRound(roomKey));
$('win-next').addEventListener('click', () => newRound(ROOMS[(ROOMS.indexOf(roomKey) + 1) % ROOMS.length]));
for (const b of document.querySelectorAll('[data-room]')) {
  b.addEventListener('click', () => newRound(b.dataset.room, fixedSeed));
}
$('start').addEventListener('click', () => {
  sfx.unlock();
  $('intro').hidden = true;
  startAt = performance.now();
});

window.addEventListener('resize', resize);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  stepAnimations(dt);
  if (dirty) {
    gfx.render();
    dirty = false;
  }
  requestAnimationFrame(frame);
}

newRound(roomKey, fixedSeed);
requestAnimationFrame(frame);

// 浏览器验收用：查藏点、开关所有东西、检查每支铅笔能不能被看见
window.__findit = {
  THREE,
  camera,
  get room() {
    return room;
  },
  get round() {
    return round;
  },
  get animating() {
    return tweens.size + effects.length;
  },
  view,
  applyView,
  act,
  pick,
  newRound,
  render() {
    gfx.render();
  },
};
