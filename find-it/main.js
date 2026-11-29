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
let useless = 0;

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
  sfx.setRoom(key);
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

// 拿出来的东西放在家具前面的地上：在半米内随机找空地，朝向随机，落在下面真实的表面上（地板、地毯或别的东西），不压住铅笔
const down = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
function topAt(x, z, skip) {
  down.set(new THREE.Vector3(x, 2.5, z), DOWN);
  for (const h of down.intersectObject(room.group, true)) {
    if (h.object.userData.hitProxy || ancestorWith(h.object, (o) => o === skip)) continue;
    return h;
  }
  return null;
}
function surfaceUnder(obj) {
  const p = obj.getWorldPosition(new THREE.Vector3());
  const h = topAt(p.x, p.z, obj);
  return h ? h.object.material.userData.kind : null;
}
function pileTarget(obj, anchorObj, lay) {
  let anchor;
  let key;
  let fy = 0;
  if (!anchorObj) {
    anchor = obj.getWorldPosition(new THREE.Vector3());
    anchor.y = 0;
    const toCenter = new THREE.Vector3(-anchor.x, 0, -anchor.z);
    if (toCenter.length() > 0.5) anchor.add(toCenter.setLength(0.4));
    key = `floor:${Math.round(anchor.x * 1.5)},${Math.round(anchor.z * 1.5)}`;
  } else if (anchorObj.userData.pileAt) {
    anchor = anchorObj.userData.pileAt.clone();
    key = anchorObj.uuid;
  } else {
    anchor = anchorObj.localToWorld(anchorObj.userData.pile.clone());
    key = anchorObj.userData.furniture;
    fy = anchorObj.rotation.y;
  }
  room.group.worldToLocal(anchor);
  if (!piles.has(key)) piles.set(key, []);
  const placed = piles.get(key);
  const ry = Math.random() * Math.PI * 2;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
  q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(lay[0], 0, lay[1])));
  // 放平后量一下大小。obj 已经挂在 room.group 下
  const saveQ = obj.quaternion.clone();
  const saveP = obj.position.clone();
  obj.quaternion.copy(q);
  obj.position.set(0, 0, 0);
  obj.updateMatrixWorld(true);
  box3.setFromObject(obj);
  obj.quaternion.copy(saveQ);
  obj.position.copy(saveP);
  obj.updateMatrixWorld(true);
  const hx = (box3.max.x - box3.min.x) / 2;
  const hz = (box3.max.z - box3.min.z) / 2;
  const rad = Math.max(hx, hz);
  const pencils = room.pencils.filter((p) => p.userData.act && p.parent).map((p) => p.getWorldPosition(new THREE.Vector3()));
  const floorY = room.floorAt ? room.floorAt(anchor.x, anchor.z) : 0;
  let best = null;
  for (let tries = 0; tries < 40 && !best; tries++) {
    const a = fy + (Math.random() - 0.5) * Math.PI * 1.1;
    const r = 0.08 + Math.random() * (tries < 25 ? 0.45 : 0.7);
    const x = anchor.x + Math.sin(a) * r;
    const z = anchor.z + Math.cos(a) * r;
    if (Math.abs(x) > 2.9 || Math.abs(z) > 2.4) continue;
    if (pencils.some((p) => Math.hypot(p.x - x, p.z - z) < rad + 0.18)) continue;
    if (tries < 30 && placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < (pr + rad) * 0.8)) continue;
    // 脚下五个点取最高的表面，最多叠到离地 25cm
    let top = -1;
    for (const [dx, dz] of [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]]) {
      const h = topAt(x + dx * 0.8, z + dz * 0.8, obj);
      if (h) top = Math.max(top, h.point.y);
    }
    if (top < 0 || top - floorY > 0.25) continue;
    best = new THREE.Vector3(x, top - box3.min.y + 0.002, z);
  }
  best ??= new THREE.Vector3(anchor.x, floorY - box3.min.y, anchor.z);
  placed.push([best.x, best.z, rad]);
  return { pos: best, quat: q };
}

function setOpen(obj, open) {
  const a = obj.userData.act;
  a.open = open;
  const b = obj.userData.base;
  const [mx, my, mz] = open ? a.move : [0, 0, 0];
  const [rx, ry, rz] = open ? a.rot : [0, 0, 0];
  const s = open ? a.scale : [1, 1, 1];
  if (a.morph) {
    const inf = a.morph.morphTargetInfluences;
    const from = inf[0];
    const to = open ? 1 : 0;
    effect(a.dur, (k) => {
      inf[0] = from + (to - from) * ease(k);
    });
    // 叠上来的被子会盖住上面的东西，把它们抬起来
    for (const o of a.ride) {
      if (o.userData.taken || !o.parent) continue;
      o.userData.rideY ??= o.position.y;
      tween(o, { pos: o.position.clone().setY(o.userData.rideY + (open ? 0.05 : 0)) }, a.dur);
    }
    return;
  }
  tween(
    obj,
    {
      pos: b.pos.clone().add(new THREE.Vector3(mx, my, mz)),
      quat: b.quat.clone().multiply(tmpQ.setFromEuler(new THREE.Euler(rx, ry, rz))),
      scale: b.scale.clone().multiply(new THREE.Vector3(...s)),
    },
    a.dur,
  );
}

// 声音的左右和远近：物体在相机左边就偏左声道，越远越小声
const tmpV = new THREE.Vector3();
function where(obj) {
  obj.getWorldPosition(tmpV);
  camera.worldToLocal(tmpV);
  const d = Math.max(0.3, tmpV.length());
  return { pan: clamp((tmpV.x / d) * 1.3, -0.85, 0.85), gain: clamp(1.7 / d, 0.4, 1.3) };
}

// 拿起和落地的声音按材质：没指定时看这件东西最大的那块是什么材质
const KIND_SOUND = {
  fabric: 'cloth', terry: 'terry', rug: 'cloth', paper: 'paper', wicker: 'box',
  wood: 'wood', paint: 'wood', plastic: 'plastic', rubber: 'rubber', matte: 'plastic',
  ceramic: 'ceramic', glass: 'glass', water: 'glass', chrome: 'metal', brass: 'metal', brushed: 'metal',
};
function materialOf(obj) {
  let best = null;
  let size = 0;
  obj.traverse((o) => {
    if (!o.isMesh || !o.visible || o.userData.contact) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const r = o.geometry.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z);
    if (r > size) {
      size = r;
      best = o.material.userData.kind;
    }
  });
  return KIND_SOUND[best] || 'plastic';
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
    sfx.play(a.sound, { open: a.open, ...where(obj) });
  } else if (a.type === 'take') {
    const anchor = ancestorWith(obj, (o) => o.userData.pileAt || o.userData.furniture);
    const guess = materialOf(obj);
    const mat = a.mat === 'cloth' && guess === 'terry' ? 'terry' : a.mat || guess;
    const size = box3.setFromObject(obj).getSize(tmpV).length() / 2;
    const at = where(obj);
    obj.traverse((o) => {
      if (o.userData.contact) o.visible = false;
    });
    room.group.attach(obj);
    const target = pileTarget(obj, anchor, a.lay);
    obj.userData.taken = true;
    obj.userData.act = null;
    const lift = obj.position.clone();
    lift.y += 0.25;
    // 空中的小动作：布抖一抖，纸和书扇一下
    if (mat === 'cloth' || mat === 'terry' || mat === 'paper') {
      const s0 = obj.scale.clone();
      effect(0.55, (k) => {
        const w = Math.sin(k * Math.PI * (mat === 'paper' ? 4 : 3)) * (1 - k) * (mat === 'paper' ? 0.12 : 0.18);
        obj.scale.set(s0.x * (1 + w), s0.y * (1 - w * 0.6), s0.z * (1 - w * 0.3));
        if (k >= 1) obj.scale.copy(s0);
      });
    }
    tween(obj, { pos: lift }, 0.18, () =>
      tween(obj, target, 0.4, () => {
        // 每件东西一个固定的音高偏移，同类东西各有各的声音；橡胶球的弹跳时间和动画共用
        obj.userData.seedPitch ??= 0.85 + Math.random() * 0.3;
        // 弹跳时间由这里统一定，动画和声音用同一组
        let bounces = null;
        if (mat === 'rubber') bounces = [0.2, 0.4];
        else if (mat !== 'cloth' && mat !== 'terry' && mat !== 'paper' && mat !== 'box') {
          bounces = [];
          let d = 0.05 + Math.random() * 0.06;
          let at = 0;
          for (let i = 0, n = 2 + Math.floor(Math.random() * 2); i < n; i++) {
            at += d;
            bounces.push(at);
            d *= 0.55 + Math.random() * 0.15;
          }
        }
        settle(obj, mat, bounces);
        sfx.play('land', { mat, size, surface: surfaceUnder(obj), seedPitch: obj.userData.seedPitch, bounces, rolls: ROLLS.has(mat) && size < 0.12, ...where(obj) });
      }),
    );
    sfx.play('take', { mat, size, ...at });
    // 拿了好几样都没找到，提醒一下铅笔常藏的地方
    useless++;
    if (useless === 6 || useless === 14) toast('铅笔常藏在抽屉、柜子、盖子里，或者衣服、毛巾下面哦', 2800);
  } else if (a.type === 'decoy') {
    let line = a.text;
    if (Array.isArray(a.text)) {
      // 同一个东西连点，不重复上一句
      const pool = a.text.filter((t) => t !== a.last);
      line = pool[Math.floor(Math.random() * pool.length)];
      a.last = line;
    }
    toast(line);
    sfx.play(a.sound, where(obj));
    if (SHAKE.has(a.sound)) shakeIt(obj);
    else if (a.sound === 'tick') rollIt(obj);
    else wiggle(obj, 0.12);
  } else if (a.type === 'use') {
    a.on = !a.on;
    if (a.run) a.run(a.on, { effect, wiggle, toast, obj });
    sfx.play(a.sound, { on: a.on, ...where(obj) });
    dirty = true;
  } else if (a.type === 'pencil') {
    foundPencil(obj, a.spotId);
  }
}

function foundPencil(p, spotId) {
  const res = round.find(spotId);
  if (!res.added) return;
  useless = 0;
  p.userData.act = null;
  sfx.play('found', where(p));
  updateFound();
  const f = furnitureOf(p);
  const place = f ? f.userData.at || `${f.userData.name}里` : '这里';
  toast(res.done ? '两支铅笔都找到啦！' : `在${place}找到 1 支铅笔！还有 1 支`);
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

// 罐子、笔筒、水晶球：左右平移 ±3cm、倾斜 ±15°，来回两次，和声音里两下摇晃对齐
const SHAKE = new Set(['coins', 'crayons', 'marbles', 'snowglobe', 'rattle', 'glassrattle']);
function shakeIt(obj) {
  const p0 = obj.position.clone();
  const rz = obj.rotation.z;
  effect(0.42, (k) => {
    const w = Math.sin(k * Math.PI * 4) * (1 - k * 0.4);
    obj.position.x = p0.x + w * 0.03;
    obj.rotation.z = rz + w * 0.26;
    if (k >= 1) {
      obj.position.copy(p0);
      obj.rotation.z = rz;
    }
  });
}
// 蜡笔：横着滚 12cm
function rollIt(obj) {
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.quaternion);
  dir.y = 0;
  dir.normalize();
  const p0 = obj.position.clone();
  const r0 = obj.rotation.x;
  const sign = Math.random() < 0.5 ? -1 : 1;
  sfx.play('roll', where(obj), 0.02);
  effect(0.35, (k) => {
    const d = (1 - (1 - k) ** 2) * 0.12 * sign;
    obj.position.copy(p0).addScaledVector(dir, d);
    obj.rotation.x = r0 + d / 0.0085;
  });
}

const ROLLS = new Set(['ceramic', 'glass', 'plastic']);

// 落地的样子按材质分：布塌下去、球弹两下、硬东西晃一晃、纸往前滑一点
function settle(obj, mat, bounces) {
  const base = obj.scale.clone();
  const p0 = obj.position.clone();
  const q0 = obj.quaternion.clone();
  const axis = new THREE.Vector3(1, 0, 0);
  if (mat === 'cloth' || mat === 'terry') {
    effect(0.45, (k) => {
      const s = Math.sin(k * Math.PI) * 0.18 * (1 - k * 0.5);
      obj.scale.set(base.x * (1 + s * 0.4), base.y * (1 - s), base.z * (1 + s * 0.4));
    });
  } else if (mat === 'rubber') {
    effect(0.6, (k) => {
      obj.position.y = p0.y + Math.abs(Math.sin(k * Math.PI * 3)) * 0.08 * (1 - k) ** 2;
    });
  } else if (mat === 'paper') {
    const slide = new THREE.Vector3((Math.random() - 0.5) * 0.08, 0, (Math.random() - 0.5) * 0.08);
    effect(0.3, (k) => {
      obj.position.copy(p0).addScaledVector(slide, 1 - (1 - k) ** 2);
    });
  } else {
    // 硬东西：按 bounces 的时间点小跳几下（高度 = g·间隔²/8），每次落下带一点晃
    const times = [0, ...(bounces || [])];
    const end = times[times.length - 1] + 0.15;
    effect(end, (k) => {
      const t = k * end;
      let y = 0;
      for (let i = 0; i < times.length - 1; i++) {
        if (t >= times[i] && t < times[i + 1]) {
          const gap = times[i + 1] - times[i];
          const u = (t - times[i]) / gap;
          y = 4 * ((9.8 * gap * gap) / 8) * u * (1 - u) * 0.6;
        }
      }
      obj.position.y = p0.y + y;
      obj.quaternion.copy(q0).multiply(tmpQ.setFromAxisAngle(axis, Math.sin(t * 40) * 0.08 * (1 - k)));
    });
  }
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
