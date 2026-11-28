// 找一找：用 three.js 搭房间。每个房间返回家具、可点的东西和能藏铅笔的地方。
// 约定：每件家具在自己的坐标里正面朝 +z，原点在地面中心；y 向上，单位米。
import * as THREE from '../maze-3d/vendor/three.module.js';

// 铅笔：比真铅笔大 1.25 倍，小朋友好认
export const PENCIL_SCALE = 1.25;
export const PENCIL_R = 0.0078 * PENCIL_SCALE;
const PR = PENCIL_R;

const mats = new Map();
export function mat(color, opts) {
  const key = opts ? `${color}|${JSON.stringify(opts)}` : color;
  if (!mats.has(key)) mats.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return mats.get(key);
}

function mesh(geo, color, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function box(parent, w, h, d, color, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), color, parent, x, y, z);
}
function cyl(parent, rt, rb, h, color, x, y, z, seg = 20) {
  return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), color, parent, x, y, z);
}
function ball(parent, r, color, x, y, z) {
  return mesh(new THREE.SphereGeometry(r, 20, 14), color, parent, x, y, z);
}
function group(parent, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  return g;
}

// 点一下开、再点一下关：抽屉、柜门、盖子、窗帘、被子、枕头
function toggle(obj, { move = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], sound = 'open' } = {}) {
  obj.userData.act = { type: 'toggle', move, rot, scale, sound, open: false };
  obj.userData.base = {
    pos: obj.position.clone(),
    quat: obj.quaternion.clone(),
    scale: obj.scale.clone(),
  };
  return obj;
}
// 点一下拿出来，放到家具前面的地上。lay 是放平时绕 x、z 转的角度
function takeable(obj, lay = [0, 0]) {
  obj.userData.act = { type: 'take', lay };
  return obj;
}
function decoy(obj, text) {
  obj.userData.act = { type: 'decoy', text };
  return obj;
}

function furniture(ctx, key, name, x, z, ry, pile = [0, 0.8]) {
  const g = group(ctx.group, x, 0, z, ry);
  g.userData.furniture = key;
  g.userData.name = name;
  g.userData.pile = new THREE.Vector3(pile[0], 0, pile[1]);
  ctx.furniture[key] = g;
  return g;
}

// pos 是铅笔中心在 host 坐标里的位置；铅笔默认平躺，笔尖朝 +x
function spot(ctx, id, furnitureKey, host, pos, rot = [0, 0, 0]) {
  ctx.spots.push({ id, furniture: furnitureKey, host, pos, rot });
}

function shade(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

// 空心柜体：两侧板、背板、底板、顶板。返回内部尺寸
function carcass(parent, w, h, d, color, { t = 0.025, plinth = 0.06, top = true } = {}) {
  box(parent, t, h, d, color, -w / 2 + t / 2, h / 2, 0);
  box(parent, t, h, d, color, w / 2 - t / 2, h / 2, 0);
  box(parent, w - 2 * t, h, t, color, 0, h / 2, -d / 2 + t / 2);
  box(parent, w - 2 * t, t, d - t, color, 0, plinth + t / 2, t / 2);
  if (plinth > 0) box(parent, w - 2 * t, plinth, t, shade(color, 0.85), 0, plinth / 2, d / 2 - t / 2);
  if (top) box(parent, w, t, d, color, 0, h - t / 2, 0);
  return { inW: w - 2 * t, floorY: plinth + t, topY: top ? h - t : h, backZ: -d / 2 + t, frontZ: d / 2 };
}

// 抽屉：组的原点在抽屉中心，正面贴在 frontZ。返回组和抽屉内底的 y
// 内底做得浅：相机站在房间中间往下看，深抽屉会被自己的面板挡住
const DRAWER_DEPTH = 0.05;
function drawer(parent, w, h, d, color, frontColor, y, frontZ, open = 0.8) {
  const g = group(parent, 0, y, frontZ - d / 2);
  const t = 0.012;
  const bw = w - 0.03;
  const floorY = h / 2 - 0.01 - DRAWER_DEPTH;
  const wallY = (floorY + h / 2 - 0.01) / 2;
  box(g, w - 0.006, h - 0.006, 0.02, frontColor, 0, 0, d / 2 - 0.01);
  ball(g, 0.02, '#fff7e6', 0, 0, d / 2 + 0.014);
  box(g, t, DRAWER_DEPTH, d - 0.02, color, -bw / 2 + t / 2, wallY, -0.01);
  box(g, t, DRAWER_DEPTH, d - 0.02, color, bw / 2 - t / 2, wallY, -0.01);
  box(g, bw, DRAWER_DEPTH, t, color, 0, wallY, -d / 2 + t / 2);
  box(g, bw, h * 0.5, d - 0.02, color, 0, floorY - h * 0.25, -0.01);
  toggle(g, { move: [0, 0, d * open] });
  // 同一件家具一次只开一个抽屉，免得上面的抽屉挡住下面的
  g.userData.act.group = parent.uuid;
  return { g, floorY };
}

// 柜门：组的原点在合页上。left 门板向 +x 伸，往外开
function door(parent, w, h, hingeX, yc, z, side, color, knob = '#ffffff') {
  const p = group(parent, hingeX, yc, z);
  const sx = side === 'left' ? 1 : -1;
  box(p, w - 0.004, h, 0.022, color, (sx * w) / 2, 0, 0.011);
  ball(p, 0.022, knob, sx * (w - 0.07), 0, 0.035);
  toggle(p, { rot: [0, side === 'left' ? -1.9 : 1.9, 0] });
  return p;
}

// 叠好的衣服、毛巾、书本这类扁盒子。y 是底面高度
function folded(parent, color, x, y, z, ry = 0, w = 0.3, h = 0.05, d = 0.25) {
  const g = group(parent, x, y + h / 2, z, ry);
  box(g, w, h, d, color);
  box(g, w * 0.96, h * 0.3, 0.012, shade(color, 0.8), 0, h * 0.2, d / 2);
  g.userData.h = h;
  return takeable(g);
}

// 一摞：上面一件是下面一件的子物体，拿下面的会连上面一起拿走
function pile(parent, x, y, z, items, ry = 0) {
  let host = parent;
  let at = [x, y, z];
  let r = ry;
  const out = [];
  items.forEach((it, i) => {
    const g = folded(host, it.color, at[0], at[1], at[2], r, it.w, it.h, it.d);
    out.push(g);
    host = g;
    at = [((i * 37) % 5) * 0.004 - 0.008, g.userData.h / 2, ((i * 53) % 5) * 0.004 - 0.008];
    r = (((i * 29) % 7) - 3) * 0.03;
  });
  return out;
}

function hangingShirt(parent, color, x, rodY, z) {
  const g = group(parent, x, rodY, z, Math.PI / 2);
  mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 12, Math.PI * 1.4), '#8d99ae', g, 0, 0.02, 0);
  box(g, 0.4, 0.015, 0.015, '#8d99ae', 0, -0.05, 0);
  box(g, 0.38, 0.56, 0.03, color, 0, -0.34, 0);
  box(g, 0.13, 0.12, 0.031, shade(color, 0.85), 0, -0.1, 0.002);
  const l = box(g, 0.11, 0.3, 0.028, color, -0.22, -0.2, 0);
  l.rotation.z = -0.35;
  const r = box(g, 0.11, 0.3, 0.028, color, 0.22, -0.2, 0);
  r.rotation.z = 0.35;
  return takeable(g, [-Math.PI / 2, 0]);
}

function book(parent, x, y, z, w, h, d, color) {
  const g = group(parent, x, y + h / 2, z);
  box(g, w, h, d, color);
  box(g, w + 0.002, 0.012, d * 0.9, '#ffffff', 0, h * 0.3, 0);
  return takeable(g, [0, Math.PI / 2]);
}

function bottle(parent, x, y, z, h, color, cap = '#ffffff') {
  const g = group(parent, x, y, z);
  cyl(g, 0.035, 0.04, h, color, 0, h / 2, 0, 16);
  cyl(g, 0.015, 0.02, 0.04, cap, 0, h + 0.02, 0, 12);
  return takeable(g, [0, Math.PI / 2]);
}

export function makePencil() {
  const g = new THREE.Group();
  const s = PENCIL_SCALE;
  const r = 0.0078 * s;
  const body = 0.14 * s;
  const cone = 0.026 * s;
  const ferrule = 0.012 * s;
  const eraser = 0.016 * s;
  const along = (obj, cx) => {
    obj.rotation.z = -Math.PI / 2;
    obj.position.x = cx;
    g.add(obj);
  };
  // 总长居中：从 -L/2 的橡皮到 +L/2 的笔尖
  const L = body + cone + ferrule + eraser;
  let x = -L / 2;
  along(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 0.95, eraser, 12), mat('#ff8fab')), x + eraser / 2);
  x += eraser;
  along(new THREE.Mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, ferrule, 12), mat('#c0c7cf')), x + ferrule / 2);
  x += ferrule;
  along(new THREE.Mesh(new THREE.CylinderGeometry(r, r, body, 6), mat('#ffc61a')), x + body / 2);
  x += body;
  along(new THREE.Mesh(new THREE.CylinderGeometry(0, r, cone, 6), mat('#f2c79a')), x + cone / 2);
  along(new THREE.Mesh(new THREE.CylinderGeometry(0, r * 0.35, cone * 0.35, 6), mat('#3a3a3a')), x + cone - (cone * 0.35) / 2 + 0.0005);
  // 点击判定区：比铅笔粗一点，但不能比遮住它的东西厚
  const hit = new THREE.Mesh(new THREE.BoxGeometry(L + 0.02, r * 2, r * 5), mat('#ffffff'));
  hit.visible = false;
  hit.userData.hitProxy = true;
  g.add(hit);
  return g;
}

// ---------- 贴图 ----------

function canvasTexture(draw, repeatX, repeatY) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function woodTexture(W, D) {
  return canvasTexture(
    (g) => {
      const tones = ['#e2b07a', '#d9a36b', '#e8ba86', '#dcaa72'];
      for (let i = 0; i < 4; i++) {
        g.fillStyle = tones[i];
        g.fillRect(0, i * 64, 256, 64);
        g.fillStyle = 'rgba(120,70,30,0.35)';
        g.fillRect(0, i * 64, 256, 2);
        g.fillRect(((i * 97) % 200) + 20, i * 64, 2, 64);
      }
    },
    W / 1.6,
    D / 0.8,
  );
}

function tileTexture(W, H, base, line, size) {
  return canvasTexture(
    (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = line;
      for (let i = 0; i < 2; i++) {
        g.fillRect(0, i * 128, 256, 4);
        g.fillRect(i * 128, 0, 4, 256);
      }
    },
    W / (size * 2),
    H / (size * 2),
  );
}

function shell(ctx, { W, D, H, floor, walls, ceiling = '#ffffff', skirting = '#ffffff' }) {
  const g = ctx.group;
  const f = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({ map: floor }));
  f.rotation.x = -Math.PI / 2;
  g.add(f);
  const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(ceiling));
  c.rotation.x = Math.PI / 2;
  c.position.y = H;
  g.add(c);
  const wallDefs = [
    [0, -D / 2, 0, W],
    [0, D / 2, Math.PI, W],
    [-W / 2, 0, Math.PI / 2, D],
    [W / 2, 0, -Math.PI / 2, D],
  ];
  wallDefs.forEach(([x, z, ry, len], i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), walls[i]);
    m.position.set(x, H / 2, z);
    m.rotation.y = ry;
    g.add(m);
    box(group(g, x, 0, z, ry), len, 0.08, 0.02, skirting, 0, 0.04, 0.01);
  });
  const hemi = new THREE.HemisphereLight(0xffffff, 0xc8b49a, 2.2);
  g.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.3);
  sun.position.set(1.5, 3, 2);
  g.add(sun);
  const lamp = new THREE.PointLight(0xfff1d6, 6, 0, 1.6);
  lamp.position.set(0, H - 0.3, 0);
  g.add(lamp);
  ball(g, 0.16, '#fff8e1', 0, H - 0.18, 0);
  cyl(g, 0.02, 0.02, 0.1, '#cccccc', 0, H - 0.04, 0);
}

function wallDoor(parent, x, z, ry, color) {
  const g = group(parent, x, 0, z, ry);
  box(g, 0.98, 2.08, 0.03, '#ffffff', 0, 1.04, 0.015);
  box(g, 0.88, 2.0, 0.04, color, 0, 1.0, 0.03);
  box(g, 0.66, 0.7, 0.01, shade(color, 1.1), 0, 1.45, 0.055);
  box(g, 0.66, 0.6, 0.01, shade(color, 1.1), 0, 0.55, 0.055);
  ball(g, 0.035, '#ffd166', 0.34, 1.0, 0.08);
  return g;
}

// ---------- 卧室 ----------

function buildBedroom(ctx) {
  const W = 6;
  const D = 5;
  const H = 2.7;
  shell(ctx, {
    W,
    D,
    H,
    floor: woodTexture(W, D),
    walls: [
      new THREE.MeshLambertMaterial({ color: '#fde2c8' }),
      mat('#dff3e4'),
      mat('#dff3e4'),
      mat('#dff3e4'),
    ],
  });
  ctx.camera = { pos: [0, 1.5, 0.3], yaw: 0.25, pitch: -0.2 };

  // 地毯、门、墙上的画
  cyl(ctx.group, 1.1, 1.1, 0.012, '#ffc9de', 0, 0.006, 0.4, 40);
  cyl(ctx.group, 0.8, 0.8, 0.013, '#ffe3ee', 0, 0.007, 0.4, 40);
  wallDoor(ctx.group, -2.4, D / 2, Math.PI, '#f4a261');
  const art = group(ctx.group, -W / 2, 1.65, 1.0, Math.PI / 2);
  box(art, 0.7, 0.5, 0.02, '#ffffff', 0, 0, 0.01);
  box(art, 0.62, 0.42, 0.01, '#bde0fe', 0, 0, 0.025);
  ball(art, 0.07, '#ffd166', 0.18, 0.1, 0.03);
  box(art, 0.62, 0.12, 0.012, '#95d5b2', 0, -0.15, 0.03);

  // 床：床头靠后墙
  const bed = furniture(ctx, 'bed', '床', -1.9, -1.5, 0, [1.1, 0.4]);
  for (const [lx, lz] of [[-0.6, -0.95], [0.6, -0.95], [-0.6, 0.95], [0.6, 0.95]])
    cyl(bed, 0.04, 0.04, 0.12, '#8d5a3b', lx, 0.06, lz, 10);
  box(bed, 1.3, 0.3, 2.0, '#c98b5a', 0, 0.27, 0);
  box(bed, 1.24, 0.18, 1.94, '#fffaf0', 0, 0.51, 0.02);
  box(bed, 1.4, 1.0, 0.08, '#c98b5a', 0, 0.62, -1.0);
  ball(bed, 0.12, '#ffd166', 0, 1.0, -0.95).scale.set(1, 1, 0.3);
  box(bed, 1.4, 0.55, 0.06, '#c98b5a', 0, 0.395, 1.0);
  const blanket = group(bed, 0, 0.63, 0.3);
  box(blanket, 1.3, 0.06, 1.3, '#7fb3e6');
  box(blanket, 1.305, 0.062, 0.1, '#ffd166', 0, 0, -0.5);
  box(blanket, 1.305, 0.062, 0.1, '#ffd166', 0, 0, 0.3);
  toggle(blanket, { move: [0, 0.03, 0.42], scale: [1, 2, 0.35] });
  for (const sx of [-1, 1]) {
    const p = group(bed, sx * 0.3, 0.665, -0.72);
    ball(p, 1, '#ffffff', 0, 0, 0).scale.set(0.3, 0.085, 0.19);
    ball(p, 1, '#ffe0ec', 0, 0.002, 0).scale.set(0.24, 0.084, 0.15);
    // 立起来靠在床头上，不挡另一个枕头下面
    toggle(p, { move: [0, 0.125, -0.15], rot: [-1.35, 0, 0] });
  }
  spot(ctx, 'bed-pillow', 'bed', bed, [-0.3, 0.6 + PR, -0.72], [0, 0.08, 0]);
  spot(ctx, 'bed-blanket', 'bed', bed, [0.15, 0.6 + PR, 0.15], [0, 0.6, 0]);

  // 床头柜
  const ns = furniture(ctx, 'nightstand', '床头柜', -0.85, -2.5 + 0.21, 0);
  const nc = carcass(ns, 0.46, 0.56, 0.42, '#f4c7a1', { plinth: 0.05 });
  box(ns, nc.inW, 0.02, 0.4, '#f4c7a1', 0, 0.32, 0.01);
  folded(ns, '#e76f51', -0.05, 0.075, 0.02, 0.1, 0.24, 0.04, 0.18);
  const nd = drawer(ns, nc.inW, 0.2, 0.385, '#f4c7a1', '#ff9f80', 0.43, 0.21, 0.95);
  folded(nd.g, '#4cc9f0', 0, nd.floorY, 0.0, 0.03, 0.3, 0.035, 0.22);
  takeable(ball(nd.g, 0.035, '#f15bb5', -0.13, nd.floorY + 0.035, -0.08));
  spot(ctx, 'nightstand-drawer', 'nightstand', nd.g, [0, nd.floorY + PR, 0.0], [0, 0.03, 0]);
  cyl(ns, 0.08, 0.1, 0.03, '#ffffff', 0.08, 0.575, 0, 16);
  cyl(ns, 0.012, 0.012, 0.25, '#ffffff', 0.08, 0.715, 0, 8);
  cyl(ns, 0.07, 0.13, 0.14, '#ffe066', 0.08, 0.86, 0, 20);

  // 窗户和窗帘：窗台上能藏铅笔
  const win = furniture(ctx, 'window', '窗户', 0.9, -D / 2, 0);
  box(win, 1.3, 1.2, 0.02, '#ffffff', 0, 1.55, 0.01);
  box(win, 1.2, 1.1, 0.022, '#bfe6ff', 0, 1.55, 0.012);
  box(win, 0.04, 1.1, 0.03, '#ffffff', 0, 1.55, 0.02);
  box(win, 1.2, 0.04, 0.03, '#ffffff', 0, 1.55, 0.02);
  ball(win, 0.1, '#ffe066', 0.35, 1.85, 0.025).scale.set(1, 1, 0.1);
  box(win, 1.4, 0.04, 0.2, '#ffffff', 0, 0.93, 0.1);
  const pot = group(win, -0.45, 0.95, 0.1);
  cyl(pot, 0.06, 0.045, 0.1, '#e07a5f', 0, 0.05, 0, 14);
  ball(pot, 0.08, '#52b788', 0, 0.16, 0);
  box(win, 1.8, 0.03, 0.03, '#b08968', 0, 2.27, 0.26);
  for (const sx of [-1, 1]) {
    const c = group(win, sx * 0.375, 1.45, 0.25);
    box(c, 0.78, 1.6, 0.03, '#f78fb3');
    for (let i = -2; i <= 2; i++) box(c, 0.03, 1.6, 0.034, '#e56b97', i * 0.15, 0, 0);
    toggle(c, { move: [sx * 0.45, 0, 0], scale: [0.45, 1, 1] });
  }
  spot(ctx, 'window-sill', 'window', win, [0.2, 0.95 + PR, 0.1], [0, 0.15, 0]);

  // 书桌：靠左墙
  const desk = furniture(ctx, 'desk', '书桌', -W / 2 + 0.3, 1.0, Math.PI / 2, [0.1, 0.95]);
  box(desk, 1.1, 0.04, 0.6, '#ffd8a8', 0, 0.73, 0);
  for (const lz of [-0.26, 0.26]) box(desk, 0.04, 0.71, 0.04, '#e9b783', -0.52, 0.355, lz);
  const unit = group(desk, 0.33, 0, 0);
  const uc = carcass(unit, 0.4, 0.71, 0.58, '#ffd8a8', { top: false, plinth: 0.04 });
  const d1 = drawer(unit, uc.inW, 0.31, 0.55, '#ffe8cc', '#ffa94d', 0.55, 0.29);
  const d2 = drawer(unit, uc.inW, 0.31, 0.55, '#ffe8cc', '#ffa94d', 0.225, 0.29);
  pile(d1.g, 0, d1.floorY, 0.06, [
    { color: '#ffffff', w: 0.3, h: 0.03, d: 0.22 },
    { color: '#e9ecef', w: 0.28, h: 0.025, d: 0.2 },
  ]);
  folded(d1.g, '#ff6b6b', -0.08, d1.floorY, -0.15, 0.2, 0.08, 0.03, 0.05);
  spot(ctx, 'desk-drawer', 'desk', d1.g, [0, d1.floorY + PR, 0.06], [0, 0.05, 0]);
  const car = group(d2.g, 0, d2.floorY, 0.05);
  box(car, 0.16, 0.05, 0.08, '#e63946', 0, 0.045, 0);
  box(car, 0.08, 0.04, 0.07, '#a8dadc', -0.01, 0.09, 0);
  for (const [wx, wz] of [[-0.05, 0.045], [0.05, 0.045], [-0.05, -0.045], [0.05, -0.045]]) {
    const w = cyl(car, 0.022, 0.022, 0.015, '#222222', wx, 0.022, wz, 12);
    w.rotation.x = Math.PI / 2;
  }
  takeable(car);
  // 笔筒里是蜡笔，不是铅笔
  const cup = group(desk, -0.3, 0.75, -0.12);
  cyl(cup, 0.045, 0.045, 0.1, '#4361ee', 0, 0.05, 0, 16);
  ['#ef476f', '#06d6a0', '#ffd166', '#118ab2'].forEach((c, i) => {
    const a = (i / 4) * Math.PI * 2;
    const cr = group(cup, Math.cos(a) * 0.02, 0.1, Math.sin(a) * 0.02);
    cr.rotation.set(Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15);
    cyl(cr, 0.009, 0.009, 0.07, c, 0, 0.02, 0, 10);
    cyl(cr, 0, 0.009, 0.02, c, 0, 0.065, 0, 10);
  });
  decoy(cup, '笔筒里是蜡笔，不是铅笔哦');
  pile(desk, -0.05, 0.75, 0.05, [
    { color: '#2a9d8f', w: 0.22, h: 0.04, d: 0.3 },
    { color: '#e9c46a', w: 0.2, h: 0.035, d: 0.28 },
  ], 0.3);
  const lamp = group(desk, -0.42, 0.75, -0.18);
  cyl(lamp, 0.07, 0.08, 0.02, '#06d6a0', 0, 0.01, 0, 16);
  const arm = cyl(lamp, 0.01, 0.01, 0.35, '#06d6a0', 0.04, 0.18, 0.04, 8);
  arm.rotation.x = 0.25;
  cyl(lamp, 0.03, 0.08, 0.1, '#06d6a0', 0.05, 0.36, 0.1, 16).rotation.x = 0.6;
  const chair = group(desk, -0.15, 0, 0.45);
  box(chair, 0.42, 0.04, 0.4, '#90be6d', 0, 0.45, 0);
  box(chair, 0.42, 0.42, 0.04, '#90be6d', 0, 0.68, 0.2);
  for (const [cx, cz] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]])
    box(chair, 0.035, 0.43, 0.035, '#6a994e', cx, 0.215, cz);

  // 衣柜：靠右墙，两扇门
  const wd = furniture(ctx, 'wardrobe', '衣柜', W / 2 - 0.31, -0.65, -Math.PI / 2, [0, 1.05]);
  const wc = carcass(wd, 1.4, 2.1, 0.62, '#fff3e0', { plinth: 0.08 });
  door(wd, 0.7, 2.0, -0.7, 1.06, wc.frontZ, 'left', '#ffb38a');
  door(wd, 0.7, 2.0, 0.7, 1.06, wc.frontZ, 'right', '#ffb38a');
  const rod = cyl(wd, 0.012, 0.012, wc.inW, '#adb5bd', 0, 1.82, 0, 10);
  rod.rotation.z = Math.PI / 2;
  ['#ef476f', '#118ab2', '#ffd166', '#06d6a0', '#9b5de5'].forEach((c, i) => hangingShirt(wd, c, -0.48 + i * 0.22, 1.82, 0));
  box(wd, wc.inW, 0.025, 0.58, '#fff3e0', 0, 0.6, 0.01);
  pile(wd, -0.35, 0.6125, 0.05, [
    { color: '#f28482', w: 0.32, h: 0.05, d: 0.26 },
    { color: '#84a59d', w: 0.32, h: 0.05, d: 0.26 },
    { color: '#f6bd60', w: 0.32, h: 0.05, d: 0.26 },
  ]);
  pile(wd, 0.33, 0.6125, 0.04, [
    { color: '#8ecae6', w: 0.34, h: 0.07, d: 0.28 },
    { color: '#cdb4db', w: 0.34, h: 0.07, d: 0.28 },
  ]);
  spot(ctx, 'wardrobe-shelf', 'wardrobe', wd, [-0.35, 0.6125 + PR, 0.05], [0, 0.04, 0]);
  folded(wd, '#ffafcc', 0.3, wc.floorY, 0.05, 0, 0.46, 0.1, 0.36);
  const shoes = group(wd, -0.32, wc.floorY, 0.02);
  box(shoes, 0.36, 0.14, 0.24, '#bc6c25', 0, 0.07, 0);
  box(shoes, 0.37, 0.03, 0.25, '#dda15e', 0, 0.14, 0);
  takeable(shoes);
  spot(ctx, 'wardrobe-bottom', 'wardrobe', wd, [0.3, wc.floorY + PR, 0.05], [0, -0.05, 0]);

  // 五斗柜：靠前墙，三个抽屉
  const dr = furniture(ctx, 'dresser', '五斗柜', -1.2, D / 2 - 0.23, Math.PI, [0, 0.85]);
  const dc = carcass(dr, 1.0, 0.9, 0.46, '#a5d8ff', { plinth: 0.07 });
  const fronts = ['#74c0fc', '#ffd43b', '#ff8787'];
  const drawers = [0.225, 0.485, 0.745].map((y, i) => drawer(dr, dc.inW, 0.255, 0.425, '#e7f5ff', fronts[i], y, dc.frontZ));
  const [db, dm, dt] = drawers;
  folded(db.g, '#3a86ff', -0.22, db.floorY, 0.03, 0, 0.36, 0.06, 0.3);
  folded(db.g, '#6c757d', 0.22, db.floorY, 0.03, 0.04, 0.36, 0.06, 0.3);
  spot(ctx, 'dresser-bottom', 'dresser', db.g, [0.22, db.floorY + PR, 0.03], [0, 0.1, 0]);
  ['#ff006e', '#8338ec', '#fb5607'].forEach((c, i) => folded(dm.g, c, -0.3 + i * 0.3, dm.floorY, 0.02, (i - 1) * 0.05, 0.28, 0.05, 0.25));
  spot(ctx, 'dresser-mid', 'dresser', dm.g, [-0.3, dm.floorY + PR, 0.02], [0, -0.03, 0]);
  folded(dt.g, '#2ec4b6', 0.15, dt.floorY, 0.03, 0, 0.32, 0.04, 0.16);
  ['#ffbe0b', '#ff006e', '#3a86ff', '#8ac926'].forEach((c, i) => {
    const s = group(dt.g, -0.33 + (i % 2) * 0.12, dt.floorY + 0.03, -0.05 + Math.floor(i / 2) * 0.12);
    ball(s, 0.045, c, 0, 0, 0).scale.set(1, 0.65, 1);
    takeable(s);
  });
  spot(ctx, 'dresser-top', 'dresser', dt.g, [0.15, dt.floorY + PR, 0.03], [0, 0, 0]);
  const frame = group(dr, 0.25, 0.9, -0.05);
  const fp = box(frame, 0.22, 0.28, 0.02, '#ffffff', 0, 0.14, 0);
  fp.rotation.x = -0.15;
  const piggy = group(dr, -0.25, 0.9, 0);
  ball(piggy, 1, '#ffafcc', 0, 0.08, 0).scale.set(0.11, 0.08, 0.08);
  ball(piggy, 0.03, '#ff8fab', 0.1, 0.09, 0);
  decoy(piggy, '这是小猪存钱罐');

  // 玩具箱：靠前墙，盖子能掀开
  const tb = furniture(ctx, 'toybox', '玩具箱', 1.0, D / 2 - 0.26, Math.PI, [0, 0.8]);
  const tbc = '#b197fc';
  box(tb, 0.8, 0.34, 0.03, tbc, 0, 0.17, 0.235);
  box(tb, 0.8, 0.34, 0.03, tbc, 0, 0.17, -0.235);
  box(tb, 0.03, 0.34, 0.44, tbc, -0.385, 0.17, 0);
  box(tb, 0.03, 0.34, 0.44, tbc, 0.385, 0.17, 0);
  box(tb, 0.74, 0.18, 0.44, '#9775fa', 0, 0.09, 0);
  ball(tb, 0.05, '#ffd43b', -0.2, 0.18, 0.252).scale.set(1, 1, 0.2);
  ball(tb, 0.05, '#ff8787', 0.2, 0.18, 0.252).scale.set(1, 1, 0.2);
  const lid = group(tb, 0, 0.34, -0.25);
  box(lid, 0.82, 0.03, 0.52, '#d0bfff', 0, 0.015, 0.26);
  toggle(lid, { rot: [-1.45, 0, 0] });
  const plank = folded(tb, '#ff922b', 0.05, 0.18, -0.08, 0, 0.3, 0.05, 0.1);
  folded(plank, '#4dabf7', 0.06, 0.025, 0, 0.5, 0.1, 0.1, 0.1);
  const toyBall = group(tb, -0.22, 0.18 + 0.09, 0.05);
  ball(toyBall, 0.09, '#ff6b6b');
  takeable(toyBall);
  folded(tb, '#69db7c', 0.25, 0.18, 0.08, 0.3, 0.1, 0.1, 0.1);
  spot(ctx, 'toybox', 'toybox', tb, [0.05, 0.18 + PR, -0.08], [0, 0, 0]);

  // 书架：靠前墙右边
  const bs = furniture(ctx, 'bookshelf', '书架', 2.3, D / 2 - 0.16, Math.PI, [0, 0.75]);
  const bsc = carcass(bs, 0.8, 1.5, 0.32, '#ffe066', { plinth: 0.05 });
  for (const y of [0.43, 0.79, 1.15]) box(bs, bsc.inW, 0.025, 0.3, '#ffe066', 0, y, 0.01);
  const bookColors = ['#e63946', '#457b9d', '#2a9d8f', '#f4a261', '#9d4edd', '#ffb703', '#06d6a0', '#ef476f'];
  let k = 0;
  const shelfRow = (y, from, to) => {
    let x = from;
    while (x < to) {
      const w = 0.03 + ((k * 7) % 3) * 0.01;
      const h = 0.21 + ((k * 5) % 4) * 0.02;
      book(bs, x + w / 2, y, 0.02, w, h, 0.2, bookColors[k % bookColors.length]);
      x += w + 0.002;
      k++;
    }
  };
  shelfRow(bsc.floorY, -0.36, 0.35);
  shelfRow(0.4425, -0.36, 0.1);
  shelfRow(0.8025, -0.36, 0.08);
  shelfRow(1.1625, -0.36, 0.35);
  const robot = group(bs, 0.22, 0.4425, 0);
  box(robot, 0.12, 0.14, 0.08, '#adb5bd', 0, 0.07, 0);
  box(robot, 0.09, 0.08, 0.07, '#ced4da', 0, 0.18, 0);
  ball(robot, 0.012, '#ff006e', -0.02, 0.19, 0.036);
  ball(robot, 0.012, '#ff006e', 0.02, 0.19, 0.036);
  takeable(robot);
  const globe = group(bs, 0.22, 0.8025, 0);
  cyl(globe, 0.05, 0.06, 0.02, '#495057', 0, 0.01, 0, 12);
  ball(globe, 0.09, '#4dabf7', 0, 0.12, 0);
  takeable(globe);
  spot(ctx, 'bookshelf', 'bookshelf', bs, [-0.15, 0.8025 + PR, -0.11], [0, 0, 0]);
}

// ---------- 卫生间 ----------

function buildBathroom(ctx) {
  const W = 4.4;
  const D = 4;
  const H = 2.6;
  const wallTile = new THREE.MeshLambertMaterial({ map: tileTexture(W, H, '#e3f4f4', '#c4e1e1', 0.3) });
  const wallTileSide = new THREE.MeshLambertMaterial({ map: tileTexture(D, H, '#e3f4f4', '#c4e1e1', 0.3) });
  shell(ctx, {
    W,
    D,
    H,
    floor: tileTexture(W, D, '#d6e6f2', '#aac4d8', 0.4),
    walls: [wallTile, wallTile, wallTileSide, wallTileSide],
  });
  ctx.camera = { pos: [0, 1.5, 0.25], yaw: 0.2, pitch: -0.22 };
  wallDoor(ctx.group, -1.3, D / 2, Math.PI, '#90e0ef');

  // 洗手台：两扇门
  const v = furniture(ctx, 'vanity', '洗手台', -0.6, -D / 2 + 0.25, 0, [0, 0.85]);
  const vc = carcass(v, 1.0, 0.82, 0.5, '#8ecae6', { plinth: 0.08, top: false });
  box(v, 1.04, 0.05, 0.54, '#ffffff', 0, 0.845, 0.02);
  cyl(v, 0.2, 0.2, 0.012, '#d7e9ef', 0, 0.866, 0.03, 32);
  cyl(v, 0.025, 0.025, 0.013, '#7a8a91', 0, 0.867, 0.03, 12);
  cyl(v, 0.018, 0.018, 0.16, '#ced4da', 0, 0.95, -0.2, 12);
  box(v, 0.03, 0.03, 0.14, '#ced4da', 0, 1.02, -0.14);
  door(v, 0.5, 0.72, -0.5, 0.44, vc.frontZ, 'left', '#219ebc');
  door(v, 0.5, 0.72, 0.5, 0.44, vc.frontZ, 'right', '#219ebc');
  [-0.36, -0.24].forEach((x) => {
    const r = group(v, x, vc.floorY, 0.05);
    cyl(r, 0.055, 0.055, 0.1, '#ffffff', 0, 0.05, 0, 16);
    cyl(r, 0.02, 0.02, 0.101, '#d9c8a9', 0, 0.05, 0, 10);
    takeable(r, [Math.PI / 2, 0]);
  });
  bottle(v, -0.3, vc.floorY, -0.12, 0.2, '#ff70a6');
  folded(v, '#ffd670', 0.2, vc.floorY, 0.0, 0, 0.32, 0.06, 0.24);
  spot(ctx, 'vanity-in', 'vanity', v, [0.2, vc.floorY + PR, 0.0], [0, 0, 0]);
  const tcup = group(v, 0.35, 0.87, -0.12);
  cyl(tcup, 0.035, 0.03, 0.1, '#ffafcc', 0, 0.05, 0, 14);
  ['#4cc9f0', '#80ed99'].forEach((c, i) => {
    const t = group(tcup, (i - 0.5) * 0.02, 0.05, 0);
    t.rotation.z = (i - 0.5) * 0.3;
    cyl(t, 0.006, 0.006, 0.17, c, 0, 0.08, 0, 8);
    box(t, 0.012, 0.03, 0.014, '#ffffff', 0, 0.16, 0.008);
  });
  decoy(tcup, '这是牙刷，不是铅笔');
  const soap = group(v, -0.35, 0.87, -0.1);
  box(soap, 0.09, 0.03, 0.06, '#caffbf', 0, 0.015, 0);
  takeable(soap);

  // 镜柜：在洗手台上方
  const m = furniture(ctx, 'mirror', '镜柜', -0.6, -D / 2 + 0.08, 0, [0.6, 0.9]);
  m.position.y = 1.15;
  const mc = carcass(m, 0.7, 0.6, 0.16, '#ffffff', { plinth: 0, t: 0.02 });
  box(m, mc.inW, 0.015, 0.14, '#ffffff', 0, 0.3, 0.005);
  const md = door(m, 0.7, 0.6, -0.35, 0.3, mc.frontZ, 'left', '#ffffff', '#adb5bd');
  box(md, 0.64, 0.54, 0.005, '#cde7f0', 0.35, 0, 0.024);
  const mcup = group(m, 0.15, mc.floorY, 0);
  cyl(mcup, 0.04, 0.035, 0.1, '#bde0fe', 0, 0.05, 0, 14);
  const comb = box(mcup, 0.012, 0.16, 0.03, '#ff8fab', -0.015, 0.1, 0);
  comb.rotation.z = 0.2;
  decoy(mcup, '杯子里有一把梳子');
  bottle(m, -0.18, mc.floorY, 0, 0.14, '#9bf6ff');
  bottle(m, -0.05, mc.floorY, 0, 0.12, '#ffc6ff');
  bottle(m, -0.15, 0.3075, 0, 0.12, '#fdffb6');
  const jar = group(m, 0.1, 0.3075, 0);
  cyl(jar, 0.05, 0.05, 0.06, '#ffadad', 0, 0.03, 0, 16);
  takeable(jar);
  spot(ctx, 'mirror-cup', 'mirror', m, [0.165, mc.floorY + 0.124, 0.005], [0, 0, -Math.PI / 2 + 0.12]);

  // 浴缸：靠右墙，挂着浴帘
  const tub = furniture(ctx, 'tub', '浴缸', W / 2 - 0.38, -1.15, -Math.PI / 2, [0.3, 1.0]);
  box(tub, 1.6, 0.55, 0.08, '#ffffff', 0, 0.275, 0.34);
  box(tub, 1.6, 0.55, 0.14, '#ffffff', 0, 0.275, -0.31);
  box(tub, 0.08, 0.55, 0.48, '#ffffff', -0.76, 0.275, 0.03);
  box(tub, 0.08, 0.55, 0.48, '#ffffff', 0.76, 0.275, 0.03);
  box(tub, 1.44, 0.06, 0.48, '#ffffff', 0, 0.03, 0.03);
  box(tub, 1.62, 0.44, 0.01, '#a2d2ff', 0, 0.24, 0.385);
  box(tub, 1.44, 0.01, 0.48, mat('#9bd3f0', { transparent: true, opacity: 0.75 }), 0, 0.36, 0.03);
  const duck = group(tub, 0.35, 0.37, 0.05, 0.6);
  ball(duck, 1, '#ffd60a', 0, 0.04, 0).scale.set(0.07, 0.05, 0.05);
  ball(duck, 0.035, '#ffd60a', 0.05, 0.1, 0);
  const beak = cyl(duck, 0, 0.015, 0.03, '#fb8500', 0.095, 0.1, 0, 8);
  beak.rotation.z = -Math.PI / 2;
  decoy(duck, '嘎嘎！我是小黄鸭');
  bottle(tub, -0.25, 0.55, -0.3, 0.2, '#ff99c8');
  bottle(tub, -0.12, 0.55, -0.3, 0.16, '#a9def9');
  folded(tub, '#fcf6bd', 0.25, 0.55, -0.31, 0, 0.3, 0.035, 0.12);
  spot(ctx, 'tub-rim', 'tub', tub, [0.25, 0.55 + PR, -0.31], [0, 0, 0]);
  const crod = cyl(tub, 0.012, 0.012, 1.62, '#adb5bd', 0, 2.0, 0.39, 10);
  crod.rotation.z = Math.PI / 2;
  const curtain = group(tub, 0, 1.25, 0.4);
  box(curtain, 1.6, 1.5, 0.02, '#a0e7e5');
  for (let i = 0; i < 12; i++) ball(curtain, 0.04, '#ffffff', -0.65 + (i % 6) * 0.26, 0.45 - Math.floor(i / 6) * 0.7 - (i % 2) * 0.2, 0.012).scale.set(1, 1, 0.2);
  toggle(curtain, { move: [-0.6, 0, 0], scale: [0.25, 1, 1] });

  // 马桶：靠左墙
  const toilet = furniture(ctx, 'toilet', '马桶', -W / 2 + 0.35, -1.2, Math.PI / 2);
  box(toilet, 0.4, 0.4, 0.18, '#ffffff', 0, 0.62, -0.26);
  cyl(toilet, 0.19, 0.15, 0.4, '#ffffff', 0, 0.2, 0, 24).scale.set(1, 1, 1.25);
  box(toilet, 0.06, 0.02, 0.03, '#adb5bd', 0.12, 0.8, -0.2);
  const tl = group(toilet, 0, 0.41, -0.17);
  cyl(tl, 0.19, 0.19, 0.03, '#f1f3f5', 0, 0.015, 0.22, 24).scale.set(1, 1, 1.2);
  toggle(tl, { rot: [-1.4, 0, 0] });
  const holder = group(ctx.group, -W / 2, 0.75, -0.6, Math.PI / 2);
  box(holder, 0.02, 0.02, 0.08, '#adb5bd', 0, 0.06, 0.04);
  const tp = cyl(holder, 0.055, 0.055, 0.1, '#ffffff', 0, 0, 0.08, 16);
  tp.rotation.z = Math.PI / 2;

  // 脏衣篮：盖子能掀开
  const bk = furniture(ctx, 'basket', '脏衣篮', -W / 2 + 0.3, 0.7, Math.PI / 2, [0, 0.75]);
  mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.55, 24, 1, true), mat('#e9c46a', { side: THREE.DoubleSide }), bk, 0, 0.275, 0);
  for (const y of [0.12, 0.27, 0.42]) {
    const ring = mesh(new THREE.TorusGeometry(0.22 + y * 0.075, 0.008, 6, 32), '#d4a373', bk, 0, y, 0);
    ring.rotation.x = Math.PI / 2;
  }
  cyl(bk, 0.24, 0.22, 0.46, '#577590', 0, 0.24, 0, 20);
  const blid = group(bk, 0, 0.55, -0.26);
  cyl(blid, 0.275, 0.275, 0.03, '#d4a373', 0, 0.015, 0.26, 24);
  toggle(blid, { rot: [-1.5, 0, 0] });
  pile(bk, 0, 0.47, 0, [
    { color: '#ef476f', w: 0.34, h: 0.06, d: 0.28 },
    { color: '#ffd166', w: 0.3, h: 0.06, d: 0.26 },
    { color: '#118ab2', w: 0.28, h: 0.05, d: 0.24 },
  ], 0.5);
  spot(ctx, 'basket-in', 'basket', bk, [0, 0.47 + PR, 0], [0, 0.5, 0]);

  // 毛巾架：靠前墙
  const sh = furniture(ctx, 'shelf', '毛巾架', 1.2, D / 2 - 0.18, Math.PI, [0, 0.8]);
  const shc = carcass(sh, 0.8, 1.4, 0.36, '#ffffff', { plinth: 0.05 });
  for (const y of [0.45, 0.85]) box(sh, shc.inW, 0.025, 0.34, '#ffffff', 0, y, 0.01);
  pile(sh, -0.18, 0.8625, 0.0, [
    { color: '#90dbf4', w: 0.36, h: 0.07, d: 0.28 },
    { color: '#f1c0e8', w: 0.36, h: 0.07, d: 0.28 },
    { color: '#b9fbc0', w: 0.36, h: 0.07, d: 0.28 },
  ]);
  spot(ctx, 'shelf-towels', 'shelf', sh, [-0.18, 0.8625 + PR, 0.0], [0, 0, 0]);
  pile(sh, 0.0, 0.4625, 0.0, [
    { color: '#ffcfd2', w: 0.4, h: 0.08, d: 0.3 },
    { color: '#fde4cf', w: 0.4, h: 0.08, d: 0.3 },
  ]);
  const tbasket = group(sh, 0.2, 0.8625, 0);
  box(tbasket, 0.24, 0.12, 0.22, '#d4a373', 0, 0.06, 0);
  ball(tbasket, 0.04, '#ffd60a', -0.04, 0.13, 0);
  ball(tbasket, 0.035, '#ff70a6', 0.05, 0.13, 0.03);
  takeable(tbasket);
  const plant = group(sh, 0.15, 1.4, 0);
  cyl(plant, 0.07, 0.05, 0.12, '#ffffff', 0, 0.06, 0, 14);
  ball(plant, 0.1, '#52b788', 0, 0.19, 0);
  bottle(sh, shc.inW / 2 - 0.08, shc.floorY, 0, 0.18, '#cdb4db');

  // 毛巾杆：挂一条毛巾
  const rack = group(ctx.group, -W / 2, 1.15, 1.6, Math.PI / 2);
  const bar = cyl(rack, 0.012, 0.012, 0.6, '#adb5bd', 0, 0, 0.06, 10);
  bar.rotation.z = Math.PI / 2;
  const towel = group(rack, 0, 0, 0.06);
  box(towel, 0.5, 0.6, 0.02, '#ff8fab', 0, -0.29, 0.02);
  box(towel, 0.5, 0.06, 0.022, '#ffffff', 0, -0.5, 0.02);
  takeable(towel, [-Math.PI / 2, 0]);
  towel.userData.pileAt = new THREE.Vector3(-W / 2 + 0.7, 0, 1.6);
  box(ctx.group, 0.7, 0.015, 0.45, '#ffc8dd', 1.2, 0.0075, -1.15);
}

const BUILDERS = { bedroom: buildBedroom, bathroom: buildBathroom };

export function buildRoom(key) {
  const ctx = { group: new THREE.Group(), spots: [], furniture: {}, camera: null };
  BUILDERS[key](ctx);
  return ctx;
}
