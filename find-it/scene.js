// 找一找：用 three.js 搭房间。每个房间返回家具、可点的东西和能藏铅笔的地方。
// 约定：每件家具在自己的坐标里正面朝 +z，原点在地面中心；y 向上，单位米。
// 材质见 materials.js：M(种类, 颜色)。几何体都倒圆角，软的东西（枕头、被子、窗帘、衣服）有自己的形状。
import * as THREE from '../maze-3d/vendor/three.module.js';
import { RoundedBoxGeometry } from './vendor/geometries/RoundedBoxGeometry.js';
import { M, metricUV, skyTexture } from './materials.js';

// 铅笔：比真铅笔大 1.25 倍，小朋友好认
export const PENCIL_SCALE = 1.25;
export const PENCIL_R = 0.0078 * PENCIL_SCALE;
const PR = PENCIL_R;

// ---------- 基本形状 ----------

function mesh(geo, material, parent, x = 0, y = 0, z = 0) {
  if (!geo.userData.keepUV) metricUV(geo);
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
// 圆角盒子；r 不给时按最薄的边自动取
function box(parent, w, h, d, material, x, y, z, r) {
  const rr = r ?? Math.min(0.01, Math.min(w, h, d) * 0.3);
  const geo = rr > 0.0015 ? new RoundedBoxGeometry(w, h, d, 2, rr) : new THREE.BoxGeometry(w, h, d);
  return mesh(geo, material, parent, x, y, z);
}
function cyl(parent, rt, rb, h, material, x, y, z, seg = 28) {
  return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material, parent, x, y, z);
}
function ball(parent, r, material, x, y, z) {
  return mesh(new THREE.SphereGeometry(r, 28, 18), material, parent, x, y, z);
}
// 旋转体：pts 是 [半径, 高度] 的轮廓
function lathe(parent, pts, material, x, y, z, seg = 40) {
  const geo = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  return mesh(geo, material, parent, x, y, z);
}
function tube(parent, pts, radius, material, x, y, z) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return mesh(new THREE.TubeGeometry(curve, 24, radius, 12), material, parent, x, y, z);
}
function group(parent, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  return g;
}

// 枕头：中间鼓、四边压扁的盒子
function pillowGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d, 18, 4, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i) / (w / 2);
    const nz = p.getZ(i) / (d / 2);
    const f = (1 - nx * nx) ** 0.6 * (1 - nz * nz) ** 0.6;
    // 底面保持平的，只把顶面四边压下去，枕头底下不会翘起来露缝
    p.setY(i, (p.getY(i) + h / 2) * (0.3 + 0.7 * f) - h / 2);
    const ny = (p.getY(i) + h / 2) / h;
    p.setX(i, p.getX(i) * (1 - 0.05 * ny * ny));
    p.setZ(i, p.getZ(i) * (1 - 0.07 * ny * ny));
  }
  g.computeVertexNormals();
  return g;
}

// 被子：中间平铺，超出床宽的部分垂下去，表面有起伏和褶皱
function quiltGeo(w, len, drape, seed = 1) {
  const g = new THREE.PlaneGeometry(w + drape * 2, len, 48, 26);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const ax = Math.abs(x);
    const wr = Math.sin(z * 9 + seed) * 0.006 + Math.sin(z * 23 + x * 7 + seed * 2) * 0.003;
    if (ax > w / 2) {
      const dx = ax - w / 2;
      p.setX(i, Math.sign(x) * (w / 2 + 0.045 + Math.sin(dx * 12) * 0.006));
      p.setY(i, -dx + 0.02 + wr * 0.5);
    } else {
      const n = (2 * x) / w;
      const lump = Math.sin(x * 5 + seed) * Math.sin(z * 4 + seed * 1.7) * 0.012;
      p.setY(i, 0.02 + 0.025 * (1 - n ** 6) + wr + lump * (1 - n ** 4));
    }
  }
  g.computeVertexNormals();
  return g;
}

// 窗帘、浴帘：一条条的褶
function pleatGeo(w, h, folds, depth) {
  const g = new THREE.PlaneGeometry(w, h, folds * 10, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const t = (x / w) * folds * Math.PI * 2;
    // 褶的深浅和间距不完全一样，下摆比上面散开一点
    const amp = depth * (0.75 + 0.35 * Math.sin(t * 0.37 + 1.3)) * (1.15 - (y / h) * 0.3);
    p.setZ(i, Math.sin(t + 0.6 * Math.sin(t * 0.5)) * amp);
  }
  g.computeVertexNormals();
  return g;
}

// T 恤的平面轮廓，挤出成有厚度的衣服
function shirtGeo() {
  const s = new THREE.Shape();
  s.moveTo(-0.07, 0);
  s.lineTo(-0.19, -0.02);
  s.lineTo(-0.29, -0.14);
  s.lineTo(-0.23, -0.23);
  s.lineTo(-0.165, -0.17);
  s.lineTo(-0.17, -0.58);
  s.quadraticCurveTo(0, -0.6, 0.17, -0.58);
  s.lineTo(0.165, -0.17);
  s.lineTo(0.23, -0.23);
  s.lineTo(0.29, -0.14);
  s.lineTo(0.19, -0.02);
  s.lineTo(0.07, 0);
  s.quadraticCurveTo(0, -0.07, -0.07, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.008);
  g.computeVertexNormals();
  return g;
}

// ---------- 交互 ----------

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
const hexOf = (mat) => `#${mat.color.getHexString()}`;

// ---------- 家具零件 ----------

// 空心柜体：两侧板、背板、底板、顶板。返回内部尺寸
function carcass(parent, w, h, d, mat, { t = 0.025, plinth = 0.06, top = true } = {}) {
  box(parent, t, h, d, mat, -w / 2 + t / 2, h / 2, 0);
  box(parent, t, h, d, mat, w / 2 - t / 2, h / 2, 0);
  box(parent, w - 2 * t, h, t, mat, 0, h / 2, -d / 2 + t / 2);
  box(parent, w - 2 * t, t, d - t, mat, 0, plinth + t / 2, t / 2);
  if (plinth > 0) box(parent, w - 2 * t, plinth, t, M('paint', '#5b524b'), 0, plinth / 2, d / 2 - t / 2 - 0.012);
  if (top) box(parent, w + 0.01, t, d + 0.01, mat, 0, h - t / 2, 0, 0.008);
  return { inW: w - 2 * t, floorY: plinth + t, topY: top ? h - t : h, backZ: -d / 2 + t, frontZ: d / 2 };
}

const KNOB = M('brass', '#d4a64a');

// 抽屉：组的原点在抽屉中心，正面贴在 frontZ。返回组和抽屉内底的 y
// 内底做得浅：相机站在房间中间往下看，深抽屉会被自己的面板挡住
const DRAWER_DEPTH = 0.05;
function drawer(parent, w, h, d, mat, frontMat, y, frontZ, open = 0.8) {
  const g = group(parent, 0, y, frontZ - d / 2);
  const t = 0.012;
  const bw = w - 0.03;
  const floorY = h / 2 - 0.01 - DRAWER_DEPTH;
  const wallY = (floorY + h / 2 - 0.01) / 2;
  box(g, w - 0.008, h - 0.008, 0.022, frontMat, 0, 0, d / 2 - 0.011, 0.006);
  const k = group(g, 0, 0, d / 2);
  cyl(k, 0.008, 0.008, 0.02, KNOB, 0, 0, 0.01, 12).rotation.x = Math.PI / 2;
  ball(k, 0.017, KNOB, 0, 0, 0.026).scale.set(1, 1, 0.6);
  box(g, t, DRAWER_DEPTH, d - 0.02, mat, -bw / 2 + t / 2, wallY, -0.01);
  box(g, t, DRAWER_DEPTH, d - 0.02, mat, bw / 2 - t / 2, wallY, -0.01);
  box(g, bw, DRAWER_DEPTH, t, mat, 0, wallY, -d / 2 + t / 2);
  box(g, bw, h * 0.5, d - 0.02, mat, 0, floorY - h * 0.25, -0.01);
  toggle(g, { move: [0, 0, d * open] });
  // 同一件家具一次只开一个抽屉，免得上面的抽屉挡住下面的
  g.userData.act.group = parent.uuid;
  return { g, floorY };
}

// 柜门：组的原点在合页上。left 门板向 +x 伸，往外开
function door(parent, w, h, hingeX, yc, z, side, mat, inset = true) {
  const p = group(parent, hingeX, yc, z);
  const sx = side === 'left' ? 1 : -1;
  box(p, w - 0.006, h, 0.022, mat, (sx * w) / 2, 0, 0.011, 0.006);
  if (inset && h > 0.4) {
    // 门板上的装饰线框
    const fw = w - 0.12;
    const fh = h - 0.14;
    // 门框：四根凸起的木条围出中间的门芯
    for (const [lx, ly, lw, lh] of [
      [0, fh / 2, fw + 0.04, 0.04],
      [0, -fh / 2, fw + 0.04, 0.04],
      [-fw / 2, 0, 0.04, fh],
      [fw / 2, 0, 0.04, fh],
    ])
      box(p, lw, lh, 0.012, mat, (sx * w) / 2 + lx, ly, 0.026, 0.005);
  }
  const kx = sx * (w - 0.06);
  const kh = Math.min(0.14, h * 0.3);
  box(p, 0.016, kh, 0.016, KNOB, kx, 0, 0.04, 0.006);
  box(p, 0.012, 0.012, 0.02, KNOB, kx, kh * 0.35, 0.028, 0.004);
  box(p, 0.012, 0.012, 0.02, KNOB, kx, -kh * 0.35, 0.028, 0.004);
  toggle(p, { rot: [0, side === 'left' ? -1.9 : 1.9, 0] });
  return p;
}

// 叠好的衣服、毛巾、书本这类扁盒子。y 是底面高度
function folded(parent, mat, x, y, z, ry = 0, w = 0.3, h = 0.05, d = 0.25) {
  const g = group(parent, x, y + h / 2, z, ry);
  box(g, w, h, d, mat, 0, 0, 0, Math.min(h * 0.45, 0.025));
  // 折痕：前面一道略深的凹线
  if (h > 0.03 && (mat.sheen || 0) > 0) box(g, w * 0.94, 0.004, 0.01, M('fabric', shade(hexOf(mat), 0.75)), 0, h * 0.1, d / 2 - 0.002, 0.0015);
  g.userData.h = h;
  return takeable(g);
}

// 一摞：上面一件是下面一件的子物体，拿下面的会连上面一起拿走
function pile(parent, x, y, z, items, ry = 0, kind = 'fabric') {
  let host = parent;
  let at = [x, y, z];
  let r = ry;
  const out = [];
  items.forEach((it, i) => {
    const g = folded(host, M(kind, it.color), at[0], at[1], at[2], r, it.w, it.h, it.d);
    out.push(g);
    host = g;
    at = [((i * 37) % 5) * 0.004 - 0.008, g.userData.h / 2, ((i * 53) % 5) * 0.004 - 0.008];
    r = (((i * 29) % 7) - 3) * 0.03;
  });
  return out;
}

let SHIRT;
function hangingShirt(parent, color, x, rodY, z) {
  SHIRT ??= shirtGeo();
  const g = group(parent, x, rodY, z, Math.PI / 2);
  const chrome = M('chrome', '#d0d4d8');
  mesh(new THREE.TorusGeometry(0.025, 0.004, 8, 16, Math.PI * 1.3), chrome, g, 0, 0.022, 0).rotation.z = -0.2;
  cyl(g, 0.004, 0.004, 0.03, chrome, 0, -0.012, 0, 8);
  const bar = M('wood', '#c89a68');
  box(g, 0.22, 0.014, 0.012, bar, -0.1, -0.05, 0, 0.004).rotation.z = 0.22;
  box(g, 0.22, 0.014, 0.012, bar, 0.1, -0.05, 0, 0.004).rotation.z = -0.22;
  mesh(SHIRT, M('fabric', color), g, 0, -0.035, 0);
  return takeable(g, [-Math.PI / 2, 0]);
}

function book(parent, x, y, z, w, h, d, color) {
  const g = group(parent, x, y + h / 2, z);
  box(g, w, h, d, M('paper', color), 0, 0, 0, 0.004);
  box(g, w - 0.008, h - 0.01, d - 0.004, M('paper', '#f3ead8'), 0, 0, -0.004, 0.002);
  const gold = M('brass', '#d8b25c');
  box(g, w + 0.001, 0.012, 0.004, gold, 0, h * 0.3, d / 2, 0.001);
  return takeable(g, [0, Math.PI / 2]);
}

function bottle(parent, x, y, z, h, color, cap = '#ffffff') {
  const g = group(parent, x, y, z);
  const r = 0.038;
  lathe(g, [[0, 0], [r * 0.9, 0], [r, 0.01], [r, h * 0.68], [r * 0.6, h * 0.82], [r * 0.38, h * 0.86], [r * 0.38, h], [0, h]], M('plastic', color), 0, 0, 0, 24);
  cyl(g, r * 0.45, r * 0.45, 0.04, M('plastic', cap), 0, h + 0.02, 0, 16);
  box(g, r * 1.3, h * 0.3, 0.004, M('paper', '#ffffff'), 0, h * 0.38, r * 0.96, 0.001);
  return takeable(g, [0, Math.PI / 2]);
}

function plant(parent, x, y, z, s = 1) {
  const g = group(parent, x, y, z);
  lathe(g, [[0, 0], [0.05 * s, 0], [0.065 * s, 0.11 * s], [0.07 * s, 0.12 * s], [0, 0.12 * s]], M('ceramic', '#f1ece4'), 0, 0, 0, 24);
  const leaf = M('plastic', '#3f8f4e', { roughness: 0.5 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const l = ball(g, 1, leaf, Math.cos(a) * 0.03 * s, 0.17 * s + (i % 3) * 0.02 * s, Math.sin(a) * 0.03 * s);
    l.scale.set(0.022 * s, 0.07 * s, 0.01 * s);
    l.rotation.set(Math.sin(a) * 0.6, -a, Math.cos(a) * 0.6);
  }
  return g;
}

// 孩子画的画：canvas 画一幅，贴在画框里
function drawingTexture() {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 230;
  const g = c.getContext('2d');
  g.fillStyle = '#9ad1f5';
  g.fillRect(0, 0, 320, 150);
  g.fillStyle = '#ffd34d';
  g.beginPath();
  g.arc(255, 50, 30, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#ffb13b';
  g.lineWidth = 5;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.beginPath();
    g.moveTo(255 + Math.cos(a) * 38, 50 + Math.sin(a) * 38);
    g.lineTo(255 + Math.cos(a) * 52, 50 + Math.sin(a) * 52);
    g.stroke();
  }
  g.fillStyle = '#7cc46a';
  g.fillRect(0, 150, 320, 80);
  g.fillStyle = '#f27c5a';
  g.fillRect(60, 95, 90, 75);
  g.fillStyle = '#b2453a';
  g.beginPath();
  g.moveTo(50, 98);
  g.lineTo(105, 50);
  g.lineTo(160, 98);
  g.fill();
  g.fillStyle = '#6b4a2f';
  g.fillRect(92, 130, 24, 40);
  g.fillStyle = '#ff6f91';
  for (const [fx, fy] of [[200, 185], [230, 195], [270, 180]]) {
    g.beginPath();
    g.arc(fx, fy, 9, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makePencil() {
  const g = new THREE.Group();
  const s = PENCIL_SCALE;
  const r = 0.0078 * s;
  const body = 0.14 * s;
  const cone = 0.026 * s;
  const ferrule = 0.012 * s;
  const eraser = 0.016 * s;
  const along = (geo, mat, cx) => {
    geo.userData.keepUV = true;
    const m = mesh(geo, mat, g, cx, 0, 0);
    m.rotation.z = -Math.PI / 2;
  };
  // 总长居中：从 -L/2 的橡皮到 +L/2 的笔尖
  const L = body + cone + ferrule + eraser;
  let x = -L / 2;
  along(new THREE.CylinderGeometry(r * 0.95, r * 0.95, eraser, 16), M('rubber', '#f78fa7'), x + eraser / 2);
  x += eraser;
  along(new THREE.CylinderGeometry(r * 1.06, r * 1.06, ferrule, 16), M('brushed', '#d6d9dc'), x + ferrule / 2);
  x += ferrule;
  along(new THREE.CylinderGeometry(r, r, body, 6), M('paint', '#ffc21a', { clearcoat: 0.8 }), x + body / 2);
  x += body;
  along(new THREE.CylinderGeometry(0, r, cone, 6), M('wood', '#e9c49a'), x + cone / 2);
  along(new THREE.CylinderGeometry(0, r * 0.35, cone * 0.35, 6), M('matte', '#2e2e2e', { roughness: 0.4, metalness: 0.4 }), x + cone - (cone * 0.35) / 2 + 0.0005);
  // 点击判定区：比铅笔粗一点，但不能比遮住它的东西厚
  const hit = new THREE.Mesh(new THREE.BoxGeometry(L + 0.02, r * 2, r * 5), M('matte', '#ffffff'));
  hit.visible = false;
  hit.userData.hitProxy = true;
  g.add(hit);
  return g;
}

// ---------- 房间外壳：带窗洞的墙、地板、天花板、灯 ----------

const WALL_T = 0.12;

// 一面墙：wall 是 back/front/left/right；hole 是 {c, w, y0, y1}，c 是窗洞中心在墙上的横坐标
function wallPanel(ctx, W, D, H, wall, mat, hole) {
  const defs = {
    back: [0, -D / 2, 0, W],
    front: [0, D / 2, Math.PI, W],
    left: [-W / 2, 0, Math.PI / 2, D],
    right: [W / 2, 0, -Math.PI / 2, D],
  };
  const [x, z, ry, len] = defs[wall];
  const g = group(ctx.group, x, 0, z, ry);
  const L = len + WALL_T * 2;
  const rects = [];
  if (!hole) rects.push([-L / 2, L / 2, 0, H]);
  else {
    const u0 = hole.c - hole.w / 2;
    const u1 = hole.c + hole.w / 2;
    rects.push([-L / 2, L / 2, 0, hole.y0], [-L / 2, L / 2, hole.y1, H], [-L / 2, u0, hole.y0, hole.y1], [u1, L / 2, hole.y0, hole.y1]);
  }
  // 几块墙的几何体平移到位再算 uv，瓷砖缝在拼接处能对齐
  for (const [a, b, c, d] of rects) {
    const geo = new THREE.BoxGeometry(b - a, d - c, WALL_T);
    geo.translate((a + b) / 2, (c + d) / 2, -WALL_T / 2);
    mesh(geo, mat, g, 0, 0, 0);
  }
  box(g, len, 0.09, 0.016, M('paint', '#f7f4ee'), 0, 0.045, 0.008, 0.003);
  return g;
}

// 窗框、玻璃、窗外的天空。at 是窗洞中心在地面上的位置，ry 让 +z 朝屋里
function windowFrame(ctx, { at, ry, w, y0, y1, frosted }) {
  const g = group(ctx.group, at[0], 0, at[1], ry);
  const frame = M('paint', '#fbfaf7');
  const h = y1 - y0;
  const yc = (y0 + y1) / 2;
  const f = 0.05;
  box(g, w, f, WALL_T, frame, 0, y0 + f / 2, -WALL_T / 2, 0.006);
  box(g, w, f, WALL_T, frame, 0, y1 - f / 2, -WALL_T / 2, 0.006);
  box(g, f, h, WALL_T, frame, -w / 2 + f / 2, yc, -WALL_T / 2, 0.006);
  box(g, f, h, WALL_T, frame, w / 2 - f / 2, yc, -WALL_T / 2, 0.006);
  box(g, 0.035, h - f * 2, 0.05, frame, 0, yc, -WALL_T / 2, 0.006);
  if (!frosted) box(g, w - f * 2, 0.035, 0.05, frame, 0, yc + h * 0.12, -WALL_T / 2, 0.006);
  const glassMat = frosted
    ? M('matte', '#f4f8fb', { emissive: '#ffffff', emissiveIntensity: 0.9, transparent: true, opacity: 0.92 })
    : M('glass', '#dff1ff');
  const glass = box(g, w - f * 2, h - f * 2, 0.008, glassMat, 0, yc, -WALL_T / 2, 0);
  glass.castShadow = false;
  if (!frosted) {
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(w * 6, h * 4), new THREE.MeshBasicMaterial({ map: skyTexture(), toneMapped: false }));
    sky.position.set(0, yc + 0.2, -3);
    g.add(sky);
  }
  return g;
}

function shell(ctx, { W, D, H, floor, walls, ceiling, window: win, sun, exposure }) {
  ctx.exposure = exposure;
  box(ctx.group, W, 0.1, D, floor, 0, -0.05, 0, 0);
  box(ctx.group, W + WALL_T * 2, 0.1, D + WALL_T * 2, ceiling, 0, H + 0.05, 0, 0);
  for (const wall of ['back', 'front', 'left', 'right']) wallPanel(ctx, W, D, H, wall, walls[wall], win && win.wall === wall ? win : null);
  if (win) {
    const [at, ry] = {
      back: [[win.c, -D / 2], 0],
      right: [[W / 2, win.c], -Math.PI / 2],
    }[win.wall];
    windowFrame(ctx, { at, ry, w: win.w, y0: win.y0, y1: win.y1, frosted: win.frosted });
  }

  ctx.group.add(new THREE.HemisphereLight('#e8f0ff', '#8a7560', 0.35));
  // 太阳从窗外照进来，在地上投出窗户形状的光斑
  const s = new THREE.DirectionalLight('#fff0d6', sun.intensity);
  s.position.set(...sun.from);
  s.target.position.set(...sun.to);
  s.castShadow = true;
  s.shadow.mapSize.set(2048, 2048);
  const sc = s.shadow.camera;
  sc.left = -5;
  sc.right = 5;
  sc.top = 5;
  sc.bottom = -5;
  sc.near = 0.5;
  sc.far = 25;
  s.shadow.bias = -0.0003;
  s.shadow.normalBias = 0.015;
  ctx.group.add(s, s.target);
  ctx.sun = s;
  // 吸顶灯：暖光，不投影（接触阴影交给环境光遮蔽）
  const lamp = new THREE.PointLight('#ffd9a8', 4, 0, 2);
  lamp.position.set(0, H - 0.25, 0);
  ctx.group.add(lamp);
  // 吸顶灯朝下的部分用聚光灯，投软阴影，家具底下和墙角才有接触阴影
  const down = new THREE.SpotLight('#ffd9a8', 22, 0, 1.25, 1, 2);
  down.position.set(0, H - 0.15, 0);
  down.target.position.set(0, 0, 0);
  down.castShadow = true;
  down.shadow.mapSize.set(1024, 1024);
  down.shadow.bias = -0.0004;
  down.shadow.normalBias = 0.02;
  down.shadow.camera.near = 0.2;
  down.shadow.camera.far = 6;
  ctx.group.add(down, down.target);
  ctx.lamp = down;
  const dome = lathe(ctx.group, [[0, 0], [0.22, 0], [0.2, -0.06], [0.12, -0.11], [0, -0.12]], M('matte', '#fff6e6', { emissive: '#ffe6bf', emissiveIntensity: 1.1 }), 0, H - 0.01, 0, 32);
  dome.castShadow = false;
}

function wallDoor(parent, x, z, ry, color) {
  const g = group(parent, x, 0, z, ry);
  const frame = M('paint', '#fbfaf7');
  box(g, 0.08, 2.12, 0.04, frame, -0.49, 1.06, 0.02, 0.008);
  box(g, 0.08, 2.12, 0.04, frame, 0.49, 1.06, 0.02, 0.008);
  box(g, 1.06, 0.08, 0.04, frame, 0, 2.08, 0.02, 0.008);
  const panel = M('paint', color);
  box(g, 0.9, 2.02, 0.04, panel, 0, 1.01, 0.02, 0.008);
  const inset = M('paint', shade(color, 0.92));
  for (const [py, ph] of [[1.45, 0.75], [0.55, 0.7]]) {
    box(g, 0.66, ph, 0.012, inset, 0, py, 0.044, 0.004);
    box(g, 0.6, ph - 0.06, 0.012, panel, 0, py, 0.05, 0.004);
  }
  const h = group(g, 0.36, 1.0, 0.06);
  cyl(h, 0.03, 0.03, 0.012, KNOB, 0, 0, 0, 20).rotation.x = Math.PI / 2;
  box(h, 0.12, 0.022, 0.022, KNOB, -0.05, 0, 0.03, 0.01);
  return g;
}

// ---------- 卧室 ----------

function buildBedroom(ctx) {
  const W = 6;
  const D = 5;
  const H = 2.7;
  const wallGreen = M('wall', '#dfe9dc');
  shell(ctx, {
    W,
    D,
    H,
    floor: M('floor', '#c58b55'),
    walls: { back: M('wall', '#f3d6bf'), front: wallGreen, left: wallGreen, right: wallGreen },
    ceiling: M('wall', '#fbfaf6'),
    window: { wall: 'back', c: 0.9, w: 1.3, y0: 0.95, y1: 2.2 },
    sun: { from: [0.4, 5.5, -7], to: [0.9, 0, -1.0], intensity: 12 },
    exposure: 1.0,
  });
  ctx.camera = { pos: [0, 1.5, 0.3], yaw: 0.25, pitch: -0.06 };

  // 地毯、门、墙上的画
  cyl(ctx.group, 1.1, 1.1, 0.016, M('rug', '#e7a3b8'), 0, 0.008, 0.4, 64);
  cyl(ctx.group, 0.82, 0.82, 0.018, M('rug', '#f4cfd9'), 0, 0.009, 0.4, 64);
  wallDoor(ctx.group, -2.4, D / 2, Math.PI, '#e9b48a');
  const art = group(ctx.group, -W / 2, 1.65, 1.0, Math.PI / 2);
  box(art, 0.74, 0.56, 0.035, M('wood', '#b98a5e'), 0, 0, 0.018, 0.008);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.46), new THREE.MeshStandardMaterial({ map: drawingTexture(), roughness: 0.85 }));
  pic.position.z = 0.037;
  pic.receiveShadow = true;
  art.add(pic);

  // 床：床头靠后墙
  const bed = furniture(ctx, 'bed', '床', -1.9, -1.5, 0, [1.1, 0.4]);
  const bedWood = M('wood', '#a8774d');
  for (const [lx, lz] of [[-0.62, -0.95], [0.62, -0.95], [-0.62, 0.95], [0.62, 0.95]]) cyl(bed, 0.035, 0.028, 0.12, bedWood, lx, 0.06, lz, 16);
  box(bed, 1.32, 0.28, 2.02, bedWood, 0, 0.26, 0, 0.02);
  box(bed, 1.24, 0.2, 1.94, M('fabric', '#f5f1ea'), 0, 0.5, 0.02, 0.05);
  box(bed, 1.44, 0.95, 0.1, bedWood, 0, 0.6, -1.0, 0.03);
  box(bed, 1.3, 0.62, 0.06, M('fabric', '#c9b49c'), 0, 0.82, -0.94, 0.03);
  box(bed, 1.44, 0.5, 0.07, bedWood, 0, 0.38, 1.0, 0.025);
  // 被子分两半：脚那一半铺着垂下去，头那一半点一下推到脚那边
  const duvet = M('fabric', '#86aedb', { shadowSide: THREE.DoubleSide });
  mesh(quiltGeo(1.26, 0.66, 0.3, 2), duvet, bed, 0, 0.6, 0.63);
  const headHalf = group(bed, 0, 0.614, -0.02);
  mesh(quiltGeo(1.3, 0.68, 0.13, 5), duvet, headHalf, 0, 0, 0);
  box(headHalf, 1.3, 0.03, 0.08, M('fabric', '#dbe8f6'), 0, 0.035, -0.33, 0.014);
  toggle(headHalf, { move: [0, 0.045, 0.66] });
  for (const sx of [-1, 1]) {
    const p = group(bed, sx * 0.3, 0.68, -0.72);
    mesh(pillowGeo(0.58, 0.17, 0.38), M('fabric', '#fbfbf8'), p, 0, 0, 0);
    // 立起来靠在床头上，不挡另一个枕头下面
    toggle(p, { move: [0, 0.11, -0.15], rot: [-1.35, 0, 0] });
  }
  spot(ctx, 'bed-pillow', 'bed', bed, [-0.3, 0.6 + PR, -0.72], [0, 0.08, 0]);
  spot(ctx, 'bed-blanket', 'bed', bed, [0.15, 0.6 + PR, -0.06], [0, 0.6, 0]);

  // 床头柜
  const ns = furniture(ctx, 'nightstand', '床头柜', -0.85, -2.5 + 0.21, 0);
  const nsWood = M('wood', '#d2a77c');
  const nc = carcass(ns, 0.46, 0.56, 0.42, nsWood, { plinth: 0.05 });
  box(ns, nc.inW, 0.02, 0.4, nsWood, 0, 0.32, 0.01);
  folded(ns, M('paper', '#d65f45'), -0.05, 0.075, 0.02, 0.1, 0.24, 0.04, 0.18);
  const nd = drawer(ns, nc.inW, 0.2, 0.385, nsWood, M('paint', '#f08a6c'), 0.43, 0.21, 0.95);
  folded(nd.g, M('paper', '#3fb4e0'), 0, nd.floorY, 0.0, 0.03, 0.3, 0.035, 0.22);
  takeable(ball(nd.g, 0.035, M('rubber', '#ef5da8'), -0.13, nd.floorY + 0.035, -0.08));
  spot(ctx, 'nightstand-drawer', 'nightstand', nd.g, [0, nd.floorY + PR, 0.0], [0, 0.03, 0]);
  const lampG = group(ns, 0.08, 0.56, 0);
  lathe(lampG, [[0, 0], [0.07, 0], [0.075, 0.02], [0.05, 0.1], [0.02, 0.16], [0, 0.16]], M('ceramic', '#e8ddd0'), 0, 0, 0, 28);
  cyl(lampG, 0.006, 0.006, 0.14, M('brass', '#c99a45'), 0, 0.23, 0, 10);
  const shadeMesh = lathe(lampG, [[0.075, 0.28], [0.13, 0.15], [0.128, 0.148], [0.073, 0.278]], M('fabric', '#fff1cf', { emissive: '#ffcf87', emissiveIntensity: 0.7, side: THREE.DoubleSide }), 0, 0, 0, 36);
  shadeMesh.castShadow = false;
  const bulb = new THREE.PointLight('#ffc477', 0.8, 2.5, 2);
  bulb.position.set(0, 0.22, 0);
  lampG.add(bulb);

  // 窗台、窗帘：窗台上能藏铅笔
  const win = furniture(ctx, 'window', '窗户', 0.9, -D / 2, 0);
  box(win, 1.45, 0.04, 0.2, M('paint', '#fbfaf7'), 0, 0.93, 0.08, 0.008);
  plant(win, -0.48, 0.95, 0.08);
  box(win, 1.9, 0.025, 0.025, M('brass', '#b8893f'), 0, 2.32, 0.26, 0.01);
  for (const sx of [-1, 1]) {
    const c = group(win, sx * 0.39, 1.48, 0.25);
    mesh(pleatGeo(0.8, 1.68, 7, 0.025), M('fabric', '#f08fae', { side: THREE.DoubleSide }), c, 0, 0, 0);
    for (let i = 0; i < 8; i++) mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 14), M('brass', '#b8893f'), c, -0.37 + i * 0.105, 0.85, 0).castShadow = false;
    // 拉开时横向挤窄、褶变深，像一叠布
    toggle(c, { move: [sx * 0.47, 0, 0], scale: [0.42, 1, 2.2] });
  }
  spot(ctx, 'window-sill', 'window', win, [0.2, 0.95 + PR, 0.08], [0, 0.15, 0]);

  // 书桌：靠左墙
  const desk = furniture(ctx, 'desk', '书桌', -W / 2 + 0.3, 1.0, Math.PI / 2, [0.1, 0.95]);
  box(desk, 1.1, 0.04, 0.6, M('wood', '#e2bb8a'), 0, 0.73, 0, 0.012);
  const white = M('paint', '#f4f1ea');
  for (const lz of [-0.26, 0.26]) box(desk, 0.045, 0.71, 0.045, white, -0.51, 0.355, lz, 0.01);
  const unit = group(desk, 0.33, 0, 0);
  const uc = carcass(unit, 0.4, 0.71, 0.58, white, { top: false, plinth: 0.04 });
  const orange = M('paint', '#f4a259');
  const d1 = drawer(unit, uc.inW, 0.31, 0.55, white, orange, 0.55, 0.29);
  const d2 = drawer(unit, uc.inW, 0.31, 0.55, white, orange, 0.225, 0.29);
  pile(d1.g, 0, d1.floorY, 0.06, [
    { color: '#fbfaf5', w: 0.3, h: 0.03, d: 0.22 },
    { color: '#eef3f7', w: 0.28, h: 0.025, d: 0.2 },
  ], 0, 'paper');
  folded(d1.g, M('rubber', '#ff6b6b'), -0.08, d1.floorY, -0.15, 0.2, 0.08, 0.03, 0.05);
  spot(ctx, 'desk-drawer', 'desk', d1.g, [0, d1.floorY + PR, 0.06], [0, 0.05, 0]);
  const car = group(d2.g, 0, d2.floorY, 0.05);
  box(car, 0.16, 0.05, 0.08, M('paint', '#e63946', { clearcoat: 1 }), 0, 0.045, 0, 0.015);
  box(car, 0.08, 0.04, 0.07, M('glass', '#a8dadc', { opacity: 0.6 }), -0.01, 0.085, 0, 0.012);
  for (const [wx, wz] of [[-0.05, 0.045], [0.05, 0.045], [-0.05, -0.045], [0.05, -0.045]])
    cyl(car, 0.022, 0.022, 0.015, M('rubber', '#222222'), wx, 0.022, wz, 16).rotation.x = Math.PI / 2;
  takeable(car);
  // 笔筒里是蜡笔，不是铅笔
  const cup = group(desk, -0.3, 0.75, -0.12);
  lathe(cup, [[0, 0], [0.045, 0], [0.047, 0.1], [0.043, 0.1], [0.041, 0.008], [0, 0.008]], M('ceramic', '#3f62d8'), 0, 0, 0, 28);
  ['#ef476f', '#06d6a0', '#ffd166', '#118ab2'].forEach((c, i) => {
    const a = (i / 4) * Math.PI * 2;
    const cr = group(cup, Math.cos(a) * 0.02, 0.1, Math.sin(a) * 0.02);
    cr.rotation.set(Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15);
    const wax = M('matte', c, { roughness: 0.7 });
    cyl(cr, 0.009, 0.009, 0.07, wax, 0, 0.02, 0, 12);
    cyl(cr, 0, 0.009, 0.02, wax, 0, 0.065, 0, 12);
    cyl(cr, 0.0095, 0.0095, 0.04, M('paper', '#f5efe0'), 0, 0.0, 0, 12);
  });
  decoy(cup, '笔筒里是蜡笔，不是铅笔哦');
  pile(desk, -0.05, 0.75, 0.05, [
    { color: '#2a9d8f', w: 0.22, h: 0.04, d: 0.3 },
    { color: '#e9c46a', w: 0.2, h: 0.035, d: 0.28 },
  ], 0.3, 'paper');
  const lamp = group(desk, -0.42, 0.75, -0.18);
  const lampMat = M('paint', '#2bb39a', { clearcoat: 0.8 });
  cyl(lamp, 0.07, 0.08, 0.02, lampMat, 0, 0.01, 0, 24);
  tube(lamp, [[0, 0.02, 0], [0.02, 0.2, 0.02], [0.06, 0.34, 0.08]], 0.008, lampMat, 0, 0, 0);
  lathe(lamp, [[0.02, 0], [0.07, -0.08], [0.066, -0.082], [0.018, -0.002]], M('paint', '#2bb39a', { side: THREE.DoubleSide }), 0.07, 0.38, 0.1, 24).rotation.x = 0.6;
  const chair = group(desk, -0.15, 0, 0.45);
  const chairMat = M('paint', '#8fbf6a');
  box(chair, 0.42, 0.04, 0.4, chairMat, 0, 0.45, 0, 0.015);
  box(chair, 0.42, 0.34, 0.035, chairMat, 0, 0.7, 0.2, 0.015);
  for (const [cx, cz] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) cyl(chair, 0.016, 0.014, 0.43, chairMat, cx, 0.215, cz, 12);
  // 小熊坐在椅子上
  const bear = group(chair, 0, 0.47, 0.02);
  const fur = M('rug', '#b98552');
  ball(bear, 0.09, fur, 0, 0.08, 0).scale.set(1, 1.1, 0.9);
  ball(bear, 0.065, fur, 0, 0.22, 0.01);
  ball(bear, 0.025, fur, -0.05, 0.27, 0);
  ball(bear, 0.025, fur, 0.05, 0.27, 0);
  ball(bear, 0.026, M('rug', '#e6c8a3'), 0, 0.205, 0.055);
  ball(bear, 0.008, M('plastic', '#1c1c1c'), -0.022, 0.235, 0.058);
  ball(bear, 0.008, M('plastic', '#1c1c1c'), 0.022, 0.235, 0.058);
  decoy(bear, '小熊说：铅笔不在我这里');

  // 衣柜：靠右墙，两扇门
  const wd = furniture(ctx, 'wardrobe', '衣柜', W / 2 - 0.31, -0.65, -Math.PI / 2, [0, 1.05]);
  const wdBody = M('paint', '#f7efe4');
  const wc = carcass(wd, 1.4, 2.1, 0.62, wdBody, { plinth: 0.08 });
  const wdDoor = M('paint', '#eea47c');
  door(wd, 0.7, 2.0, -0.7, 1.06, wc.frontZ, 'left', wdDoor);
  door(wd, 0.7, 2.0, 0.7, 1.06, wc.frontZ, 'right', wdDoor);
  cyl(wd, 0.012, 0.012, wc.inW, M('chrome', '#d0d4d8'), 0, 1.82, 0, 12).rotation.z = Math.PI / 2;
  ['#e85d75', '#3d8fc2', '#f2c14e', '#3fbf9b', '#8e6bd1'].forEach((c, i) => hangingShirt(wd, c, -0.48 + i * 0.22, 1.82, 0));
  box(wd, wc.inW, 0.025, 0.58, wdBody, 0, 0.6, 0.01, 0.006);
  pile(wd, -0.35, 0.6125, 0.05, [
    { color: '#ef8a80', w: 0.32, h: 0.05, d: 0.26 },
    { color: '#86a89c', w: 0.32, h: 0.05, d: 0.26 },
    { color: '#f3c06a', w: 0.32, h: 0.05, d: 0.26 },
  ]);
  pile(wd, 0.33, 0.6125, 0.04, [
    { color: '#8cc5e0', w: 0.34, h: 0.07, d: 0.28 },
    { color: '#c8b2d8', w: 0.34, h: 0.07, d: 0.28 },
  ]);
  spot(ctx, 'wardrobe-shelf', 'wardrobe', wd, [-0.35, 0.6125 + PR, 0.05], [0, 0.04, 0]);
  folded(wd, M('fabric', '#f7b3c8'), 0.3, wc.floorY, 0.05, 0, 0.46, 0.1, 0.36);
  const shoes = group(wd, -0.32, wc.floorY, 0.02);
  box(shoes, 0.36, 0.13, 0.24, M('paper', '#c47c4c'), 0, 0.065, 0, 0.004);
  box(shoes, 0.375, 0.035, 0.255, M('paper', '#dba574'), 0, 0.14, 0, 0.004);
  takeable(shoes);
  spot(ctx, 'wardrobe-bottom', 'wardrobe', wd, [0.3, wc.floorY + PR, 0.05], [0, -0.05, 0]);

  // 五斗柜：靠前墙，三个抽屉
  const dr = furniture(ctx, 'dresser', '五斗柜', -1.2, D / 2 - 0.23, Math.PI, [0, 0.85]);
  const dc = carcass(dr, 1.0, 0.9, 0.46, M('paint', '#a9cfe8'), { plinth: 0.07 });
  const fronts = ['#6fb3e0', '#f2c94c', '#f08a7e'];
  const drIn = M('wood', '#e9d7bd');
  const [db, dm, dt] = [0.225, 0.485, 0.745].map((y, i) => drawer(dr, dc.inW, 0.255, 0.425, drIn, M('paint', fronts[i]), y, dc.frontZ));
  folded(db.g, M('fabric', '#3a6fb5'), -0.22, db.floorY, 0.03, 0, 0.36, 0.06, 0.3);
  folded(db.g, M('fabric', '#6c757d'), 0.22, db.floorY, 0.03, 0.04, 0.36, 0.06, 0.3);
  spot(ctx, 'dresser-bottom', 'dresser', db.g, [0.22, db.floorY + PR, 0.03], [0, 0.1, 0]);
  ['#e04b84', '#7a52c7', '#f07a3a'].forEach((c, i) => folded(dm.g, M('fabric', c), -0.3 + i * 0.3, dm.floorY, 0.02, (i - 1) * 0.05, 0.28, 0.05, 0.25));
  spot(ctx, 'dresser-mid', 'dresser', dm.g, [-0.3, dm.floorY + PR, 0.02], [0, -0.03, 0]);
  folded(dt.g, M('fabric', '#2fb3a6'), 0.15, dt.floorY, 0.03, 0, 0.32, 0.04, 0.16);
  ['#f6c445', '#e04b84', '#3a86d6', '#86c440'].forEach((c, i) => {
    const s = group(dt.g, -0.33 + (i % 2) * 0.12, dt.floorY + 0.03, -0.05 + Math.floor(i / 2) * 0.12);
    ball(s, 0.045, M('fabric', c), 0, 0, 0).scale.set(1, 0.65, 1);
    takeable(s);
  });
  spot(ctx, 'dresser-top', 'dresser', dt.g, [0.15, dt.floorY + PR, 0.03], [0, 0, 0]);
  const fr = group(dr, 0.25, 1.03, -0.05);
  fr.rotation.x = -0.15;
  box(fr, 0.22, 0.27, 0.02, M('wood', '#8a5a3c'), 0, 0, 0, 0.006);
  const photo = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.22), new THREE.MeshStandardMaterial({ map: drawingTexture(), roughness: 0.4 }));
  photo.position.z = 0.0105;
  fr.add(photo);
  const piggy = group(dr, -0.25, 0.9, 0);
  const pigMat = M('ceramic', '#f7a8c4');
  ball(piggy, 1, pigMat, 0, 0.09, 0).scale.set(0.11, 0.08, 0.08);
  cyl(piggy, 0.028, 0.03, 0.03, pigMat, 0.105, 0.095, 0, 16).rotation.z = Math.PI / 2;
  for (const [lx, lz] of [[-0.06, -0.04], [0.06, -0.04], [-0.06, 0.04], [0.06, 0.04]]) cyl(piggy, 0.015, 0.015, 0.03, pigMat, lx, 0.015, lz, 10);
  decoy(piggy, '这是小猪存钱罐');

  // 玩具箱：靠前墙，盖子能掀开
  const tb = furniture(ctx, 'toybox', '玩具箱', 1.0, D / 2 - 0.26, Math.PI, [0, 0.8]);
  const tbc = M('paint', '#a98de8');
  box(tb, 0.8, 0.34, 0.03, tbc, 0, 0.17, 0.235, 0.01);
  box(tb, 0.8, 0.34, 0.03, tbc, 0, 0.17, -0.235, 0.01);
  box(tb, 0.03, 0.34, 0.44, tbc, -0.385, 0.17, 0, 0.01);
  box(tb, 0.03, 0.34, 0.44, tbc, 0.385, 0.17, 0, 0.01);
  box(tb, 0.74, 0.18, 0.44, M('paint', '#9277d6'), 0, 0.09, 0, 0.005);
  for (const [sx, c] of [[-0.2, '#ffd43b'], [0.2, '#ff8787']]) ball(tb, 0.05, M('paint', c), sx, 0.18, 0.252).scale.set(1, 1, 0.2);
  const lid = group(tb, 0, 0.34, -0.25);
  box(lid, 0.82, 0.035, 0.52, M('paint', '#c3b0f2'), 0, 0.017, 0.26, 0.012);
  toggle(lid, { rot: [-1.45, 0, 0] });
  const plank = folded(tb, M('paint', '#ff922b', { clearcoat: 0.8 }), 0.05, 0.18, -0.08, 0, 0.3, 0.05, 0.1);
  folded(plank, M('paint', '#4dabf7', { clearcoat: 0.8 }), 0.06, 0.025, 0, 0.5, 0.1, 0.1, 0.1);
  const toyBall = group(tb, -0.22, 0.18 + 0.09, 0.05);
  ball(toyBall, 0.09, M('rubber', '#f2554f'));
  mesh(new THREE.TorusGeometry(0.09, 0.012, 10, 40), M('rubber', '#ffffff'), toyBall, 0, 0, 0).rotation.y = 0.5;
  takeable(toyBall);
  folded(tb, M('paint', '#69db7c', { clearcoat: 0.8 }), 0.25, 0.18, 0.08, 0.3, 0.1, 0.1, 0.1);
  spot(ctx, 'toybox', 'toybox', tb, [0.05, 0.18 + PR, -0.08], [0, 0, 0]);

  // 书架：靠前墙右边
  const bs = furniture(ctx, 'bookshelf', '书架', 2.3, D / 2 - 0.16, Math.PI, [0, 0.75]);
  const bsWood = M('wood', '#e6c48e');
  const bsc = carcass(bs, 0.8, 1.5, 0.32, bsWood, { plinth: 0.05 });
  for (const y of [0.43, 0.79, 1.15]) box(bs, bsc.inW, 0.025, 0.3, bsWood, 0, y, 0.01, 0.005);
  const bookColors = ['#c8423c', '#3e6f9a', '#2a8f81', '#e39a55', '#8a4ec4', '#e9a91f', '#2bb58c', '#d9466a', '#4b5563'];
  let k = 0;
  const shelfRow = (y, from, to) => {
    let x = from;
    while (x < to) {
      const w = 0.025 + ((k * 7) % 4) * 0.008;
      const h = 0.19 + ((k * 13) % 7) * 0.014;
      const b = book(bs, x + w / 2, y, 0.02 + ((k * 3) % 3) * 0.008, w, h, 0.2, bookColors[(k * 5) % bookColors.length]);
      if (k % 11 === 5) b.rotation.z = -0.06;
      x += w + 0.002;
      k++;
    }
  };
  shelfRow(bsc.floorY, -0.36, 0.35);
  shelfRow(0.4425, -0.36, 0.1);
  shelfRow(0.8025, -0.36, 0.08);
  shelfRow(1.1625, -0.36, 0.35);
  const robot = group(bs, 0.22, 0.4425, 0);
  const metal = M('brushed', '#b8bfc6');
  box(robot, 0.12, 0.14, 0.08, metal, 0, 0.07, 0, 0.012);
  box(robot, 0.09, 0.08, 0.07, metal, 0, 0.18, 0, 0.01);
  const eye = M('plastic', '#ff006e', { emissive: '#ff006e', emissiveIntensity: 0.6 });
  ball(robot, 0.012, eye, -0.02, 0.19, 0.036);
  ball(robot, 0.012, eye, 0.02, 0.19, 0.036);
  takeable(robot);
  const globe = group(bs, 0.22, 0.8025, 0);
  cyl(globe, 0.05, 0.06, 0.02, M('brushed', '#5b6168'), 0, 0.01, 0, 20);
  cyl(globe, 0.005, 0.005, 0.03, M('brass', '#c99a45'), 0, 0.03, 0, 8);
  ball(globe, 0.085, M('plastic', '#3d8fd6'), 0, 0.125, 0);
  takeable(globe);
  plant(bs, 0.15, 1.5, 0, 0.9);
  spot(ctx, 'bookshelf', 'bookshelf', bs, [-0.15, 0.8025 + PR, -0.11], [0, 0, 0]);
}

// ---------- 卫生间 ----------

function buildBathroom(ctx) {
  const W = 4.4;
  const D = 4;
  const H = 2.6;
  const tile = M('tile', '#eef4f3');
  shell(ctx, {
    W,
    D,
    H,
    floor: M('floortile', '#d3dde3'),
    walls: { back: tile, front: tile, left: tile, right: tile },
    ceiling: M('wall', '#fbfbfa'),
    window: { wall: 'right', c: -1.15, w: 0.9, y0: 1.55, y1: 2.25, frosted: true },
    sun: { from: [7, 5.5, -2.2], to: [-0.5, 0, -0.6], intensity: 7 },
    exposure: 0.7,
  });
  ctx.camera = { pos: [0, 1.5, 0.25], yaw: 0.2, pitch: -0.06 };
  wallDoor(ctx.group, -1.3, D / 2, Math.PI, '#8fcfdc');
  const ceramic = M('ceramic', '#fbfbfb');
  const chrome = M('chrome', '#dfe3e6');

  // 洗手台：两扇门
  const v = furniture(ctx, 'vanity', '洗手台', -0.6, -D / 2 + 0.25, 0, [0, 0.85]);
  const vBody = M('paint', '#4f8ea3');
  const vc = carcass(v, 1.0, 0.82, 0.5, vBody, { plinth: 0.08, top: false });
  box(v, 1.04, 0.05, 0.54, M('ceramic', '#f2efe9', { roughness: 0.25 }), 0, 0.845, 0.02, 0.012);
  lathe(v, [[0, 0.003], [0.1, 0.003], [0.16, 0.03], [0.19, 0.11], [0.183, 0.112], [0.15, 0.04], [0.09, 0.016], [0, 0.016]], ceramic, 0, 0.87, 0.04, 48);
  cyl(v, 0.02, 0.02, 0.004, chrome, 0, 0.888, 0.04, 16);
  tube(v, [[0, 0, 0], [0, 0.16, 0], [0, 0.22, 0.05], [0, 0.2, 0.13]], 0.012, chrome, 0, 0.87, -0.19);
  cyl(v, 0.026, 0.028, 0.02, chrome, 0, 0.88, -0.19, 20);
  box(v, 0.012, 0.012, 0.06, chrome, 0.05, 0.99, -0.19, 0.005);
  door(v, 0.5, 0.72, -0.5, 0.44, vc.frontZ, 'left', vBody);
  door(v, 0.5, 0.72, 0.5, 0.44, vc.frontZ, 'right', vBody);
  [-0.36, -0.24].forEach((x) => {
    const r = group(v, x, vc.floorY, 0.05);
    lathe(r, [[0.02, 0], [0.055, 0], [0.055, 0.1], [0.02, 0.1], [0.02, 0]], M('paper', '#fbfbf8'), 0, 0, 0, 28);
    takeable(r, [Math.PI / 2, 0]);
  });
  bottle(v, -0.3, vc.floorY, -0.12, 0.2, '#ef6aa0');
  folded(v, M('terry', '#f5cf5f'), 0.2, vc.floorY, 0.0, 0, 0.32, 0.06, 0.24);
  spot(ctx, 'vanity-in', 'vanity', v, [0.2, vc.floorY + PR, 0.0], [0, 0, 0]);
  const tcup = group(v, 0.35, 0.87, -0.12);
  lathe(tcup, [[0, 0], [0.032, 0], [0.036, 0.1], [0.032, 0.1], [0.029, 0.01], [0, 0.01]], M('ceramic', '#f6a8c0'), 0, 0, 0, 28);
  ['#4cc9f0', '#80ed99'].forEach((c, i) => {
    const t = group(tcup, (i - 0.5) * 0.02, 0.05, 0);
    t.rotation.z = (i - 0.5) * 0.3;
    cyl(t, 0.006, 0.006, 0.17, M('plastic', c), 0, 0.08, 0, 10);
    box(t, 0.012, 0.03, 0.014, M('fabric', '#ffffff'), 0, 0.16, 0.008, 0.003);
  });
  decoy(tcup, '这是牙刷，不是铅笔');
  const soap = group(v, -0.35, 0.87, -0.1);
  box(soap, 0.09, 0.03, 0.06, M('ceramic', '#cdeec4', { roughness: 0.35 }), 0, 0.015, 0, 0.012);
  takeable(soap);

  // 镜柜：在洗手台上方
  const m = furniture(ctx, 'mirror', '镜柜', -0.6, -D / 2 + 0.08, 0, [0.6, 0.9]);
  m.position.y = 1.15;
  const mBody = M('paint', '#fbfaf7');
  const mc = carcass(m, 0.7, 0.6, 0.16, mBody, { plinth: 0, t: 0.02 });
  box(m, mc.inW, 0.015, 0.14, M('glass', '#e8f4f8', { opacity: 0.5 }), 0, 0.3, 0.005, 0.002);
  const md = door(m, 0.7, 0.6, -0.35, 0.3, mc.frontZ, 'left', mBody, false);
  // 镜面单独一个材质：换房间后用 CubeCamera 拍一张房间的环境图贴上去，镜子里能照出卫生间
  const glassMirror = box(md, 0.64, 0.54, 0.004, new THREE.MeshPhysicalMaterial({ color: '#e6ecef', metalness: 1, roughness: 0.03 }), 0.35, 0, 0.024, 0.001);
  ctx.mirrors.push(glassMirror);
  const mcup = group(m, 0.15, mc.floorY, 0);
  lathe(mcup, [[0, 0], [0.036, 0], [0.04, 0.1], [0.036, 0.1], [0.033, 0.008], [0, 0.008]], M('glass', '#bde0fe', { opacity: 0.45 }), 0, 0, 0, 28);
  box(mcup, 0.012, 0.16, 0.03, M('plastic', '#f78fab'), -0.015, 0.1, 0, 0.004).rotation.z = 0.2;
  decoy(mcup, '杯子里有一把梳子');
  bottle(m, -0.18, mc.floorY, 0, 0.14, '#7fd9e6');
  bottle(m, -0.05, mc.floorY, 0, 0.12, '#e8a9e6');
  bottle(m, -0.15, 0.3075, 0, 0.12, '#f1e58a');
  const jar = group(m, 0.1, 0.3075, 0);
  cyl(jar, 0.05, 0.05, 0.05, M('ceramic', '#f6b0a6'), 0, 0.025, 0, 24);
  cyl(jar, 0.052, 0.052, 0.015, chrome, 0, 0.055, 0, 24);
  takeable(jar);
  spot(ctx, 'mirror-cup', 'mirror', m, [0.165, mc.floorY + 0.124, 0.005], [0, 0, -Math.PI / 2 + 0.12]);

  // 浴缸：靠右墙，挂着浴帘
  const tub = furniture(ctx, 'tub', '浴缸', W / 2 - 0.38, -1.15, -Math.PI / 2, [0.3, 1.0]);
  box(tub, 1.6, 0.55, 0.08, ceramic, 0, 0.275, 0.34, 0.03);
  box(tub, 1.6, 0.55, 0.14, ceramic, 0, 0.275, -0.31, 0.03);
  box(tub, 0.08, 0.55, 0.52, ceramic, -0.76, 0.275, 0.03, 0.03);
  box(tub, 0.08, 0.55, 0.52, ceramic, 0.76, 0.275, 0.03, 0.03);
  box(tub, 1.44, 0.06, 0.5, ceramic, 0, 0.03, 0.03, 0.02);
  box(tub, 1.62, 0.44, 0.012, M('tile', '#cfe3ee'), 0, 0.24, 0.384, 0.003);
  box(tub, 1.44, 0.01, 0.48, M('water', '#8ccbe8'), 0, 0.36, 0.03, 0).castShadow = false;
  const duck = group(tub, 0.35, 0.36, 0.05, 0.6);
  const duckMat = M('rubber', '#ffd21a');
  ball(duck, 1, duckMat, 0, 0.035, 0).scale.set(0.07, 0.045, 0.05);
  ball(duck, 0.034, duckMat, 0.045, 0.095, 0);
  ball(duck, 1, duckMat, -0.06, 0.06, 0).scale.set(0.02, 0.025, 0.02);
  cyl(duck, 0, 0.015, 0.03, M('rubber', '#f7801f'), 0.09, 0.093, 0, 12).rotation.z = -Math.PI / 2;
  ball(duck, 0.006, M('plastic', '#111111'), 0.07, 0.108, 0.02);
  ball(duck, 0.006, M('plastic', '#111111'), 0.07, 0.108, -0.02);
  decoy(duck, '嘎嘎！我是小黄鸭');
  bottle(tub, -0.25, 0.55, -0.3, 0.2, '#f08cbd');
  bottle(tub, -0.12, 0.55, -0.3, 0.16, '#93cdee');
  folded(tub, M('terry', '#f8efb6'), 0.25, 0.55, -0.31, 0, 0.3, 0.035, 0.12);
  spot(ctx, 'tub-rim', 'tub', tub, [0.25, 0.55 + PR, -0.31], [0, 0, 0]);
  // 浴帘挂在浴缸里面，下摆在缸沿以内、水面以上
  cyl(tub, 0.012, 0.012, 1.52, chrome, 0, 2.0, 0.25, 12).rotation.z = Math.PI / 2;
  const curtain = group(tub, 0, 1.24, 0.25);
  mesh(pleatGeo(1.5, 1.5, 10, 0.025), M('fabric', '#9fd9d6', { side: THREE.DoubleSide }), curtain, 0, 0, 0);
  box(curtain, 1.5, 0.05, 0.012, M('fabric', '#86c6c2'), 0, -0.73, 0, 0.004);
  for (let i = 0; i < 11; i++) mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 14), chrome, curtain, -0.7 + i * 0.14, 0.76, 0).castShadow = false;
  toggle(curtain, { move: [-0.6, 0, 0], scale: [0.25, 1, 2.5] });

  // 马桶：靠左墙
  const toilet = furniture(ctx, 'toilet', '马桶', -W / 2 + 0.35, -1.2, Math.PI / 2);
  box(toilet, 0.42, 0.4, 0.18, ceramic, 0, 0.62, -0.26, 0.04);
  box(toilet, 0.44, 0.04, 0.2, ceramic, 0, 0.84, -0.26, 0.015);
  cyl(toilet, 0.025, 0.025, 0.01, chrome, 0, 0.865, -0.26, 20);
  // 马桶：外轮廓是底座外扩、腰部收窄、上面碗口外翻；内壁是往下收的碗
  lathe(toilet, [[0, 0.001], [0.13, 0.001], [0.135, 0.02], [0.11, 0.08], [0.105, 0.14], [0.15, 0.24], [0.185, 0.33], [0.195, 0.38], [0.19, 0.395], [0.165, 0.395], [0.15, 0.33], [0.1, 0.22], [0.05, 0.17], [0, 0.16]], ceramic, 0, 0, -0.01, 48).scale.set(1, 1, 1.22);
  const seat = mesh(new THREE.TorusGeometry(0.165, 0.024, 14, 48), ceramic, toilet, 0, 0.41, -0.01);
  seat.rotation.x = Math.PI / 2;
  seat.scale.set(1, 1.22, 0.55);
  box(toilet, 0.1, 0.02, 0.06, chrome, 0, 0.405, -0.2, 0.008);
  const tl = group(toilet, 0, 0.425, -0.18);
  cyl(tl, 0.19, 0.19, 0.022, ceramic, 0, 0.011, 0.2, 48).scale.set(1, 1, 1.18);
  toggle(tl, { rot: [-1.4, 0, 0] });
  const holder = group(ctx.group, -W / 2, 0.75, -0.6, Math.PI / 2);
  box(holder, 0.02, 0.02, 0.08, chrome, 0, 0.06, 0.04, 0.006);
  lathe(holder, [[0.02, -0.05], [0.055, -0.05], [0.055, 0.05], [0.02, 0.05]], M('paper', '#fbfbf8'), 0, 0, 0.08, 28).rotation.z = Math.PI / 2;

  // 脏衣篮：盖子能掀开
  const bk = furniture(ctx, 'basket', '脏衣篮', -W / 2 + 0.3, 0.7, Math.PI / 2, [0, 0.75]);
  mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.55, 40, 1, true), M('wicker', '#d6ad6a', { side: THREE.DoubleSide }), bk, 0, 0.275, 0);
  for (const y of [0.02, 0.54]) {
    const r = mesh(new THREE.TorusGeometry(0.22 + y * 0.075, 0.012, 8, 40), M('wicker', '#b88a4a'), bk, 0, y, 0);
    r.rotation.x = Math.PI / 2;
  }
  cyl(bk, 0.24, 0.22, 0.46, M('fabric', '#5a7590'), 0, 0.24, 0, 28);
  const blid = group(bk, 0, 0.55, -0.26);
  cyl(blid, 0.275, 0.275, 0.03, M('wicker', '#c99a55'), 0, 0.015, 0.26, 40);
  ball(blid, 0.025, M('wood', '#8a5a3c'), 0, 0.04, 0.26).scale.set(1, 0.6, 1);
  toggle(blid, { rot: [-1.5, 0, 0] });
  pile(bk, 0, 0.47, 0, [
    { color: '#e6526e', w: 0.34, h: 0.06, d: 0.28 },
    { color: '#f2c45a', w: 0.3, h: 0.06, d: 0.26 },
    { color: '#2f7fb0', w: 0.28, h: 0.05, d: 0.24 },
  ], 0.5);
  spot(ctx, 'basket-in', 'basket', bk, [0, 0.47 + PR, 0], [0, 0.5, 0]);

  // 毛巾架：靠前墙
  const sh = furniture(ctx, 'shelf', '毛巾架', 1.2, D / 2 - 0.18, Math.PI, [0, 0.8]);
  const shMat = M('wood', '#e9d3b0');
  const shc = carcass(sh, 0.8, 1.4, 0.36, shMat, { plinth: 0.05 });
  for (const y of [0.45, 0.85]) box(sh, shc.inW, 0.025, 0.34, shMat, 0, y, 0.01, 0.005);
  pile(sh, -0.18, 0.8625, 0.0, [
    { color: '#8fd3ea', w: 0.36, h: 0.07, d: 0.28 },
    { color: '#f0bde0', w: 0.36, h: 0.07, d: 0.28 },
    { color: '#b6edbd', w: 0.36, h: 0.07, d: 0.28 },
  ], 0, 'terry');
  spot(ctx, 'shelf-towels', 'shelf', sh, [-0.18, 0.8625 + PR, 0.0], [0, 0, 0]);
  pile(sh, 0.0, 0.4625, 0.0, [
    { color: '#f9c9cc', w: 0.4, h: 0.08, d: 0.3 },
    { color: '#fbe0c8', w: 0.4, h: 0.08, d: 0.3 },
  ], 0, 'terry');
  const tbasket = group(sh, 0.2, 0.8625, 0);
  box(tbasket, 0.24, 0.12, 0.22, M('wicker', '#c99a55'), 0, 0.06, 0, 0.015);
  ball(tbasket, 0.04, M('rubber', '#ffd21a'), -0.04, 0.13, 0);
  ball(tbasket, 0.035, M('rubber', '#f06fa6'), 0.05, 0.13, 0.03);
  takeable(tbasket);
  plant(sh, 0.15, 1.4, 0);
  bottle(sh, shc.inW / 2 - 0.08, shc.floorY, 0, 0.18, '#c4a8dc');

  // 毛巾杆：挂一条毛巾
  const rack = group(ctx.group, -W / 2, 1.15, 1.6, Math.PI / 2);
  cyl(rack, 0.012, 0.012, 0.6, chrome, 0, 0, 0.06, 16).rotation.z = Math.PI / 2;
  for (const bx of [-0.3, 0.3]) box(rack, 0.03, 0.03, 0.07, chrome, bx, 0, 0.03, 0.01);
  const towel = group(rack, 0, 0, 0.06);
  box(towel, 0.5, 0.6, 0.025, M('terry', '#f48fab'), 0, -0.29, 0.02, 0.012);
  box(towel, 0.5, 0.05, 0.027, M('terry', '#ffffff'), 0, -0.5, 0.02, 0.012);
  takeable(towel, [-Math.PI / 2, 0]);
  towel.userData.pileAt = new THREE.Vector3(-W / 2 + 0.7, 0, 1.6);
  box(ctx.group, 0.7, 0.018, 0.45, M('rug', '#f4b6cc'), 1.2, 0.009, -1.15, 0.008);
}

const BUILDERS = { bedroom: buildBedroom, bathroom: buildBathroom };

// 接触阴影：落地家具底下铺一块边缘柔和的暗色贴片，补上 AO 和阴影贴图照顾不到的“压在地上”的感觉
let CONTACT;
function contactTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      // 圆角矩形的距离场：中间实，边上渐隐
      const dx = Math.max(0, Math.abs(x - 63.5) - 40) / 24;
      const dy = Math.max(0, Math.abs(y - 63.5) - 40) / 24;
      const a = Math.max(0, 1 - Math.hypot(dx, dy)) ** 2;
      img.data.set([0, 0, 0, a * 255], (y * 128 + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
function contactShadows(ctx) {
  CONTACT ??= new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const box3 = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  ctx.group.updateMatrixWorld(true);
  for (const f of Object.values(ctx.furniture)) {
    box3.setFromObject(f);
    if (box3.min.y > 0.05 || f.userData.furniture === 'window') continue;
    box3.getSize(size);
    box3.getCenter(center);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.25 + 0.12, size.z * 1.25 + 0.12), CONTACT);
    m.rotation.x = -Math.PI / 2;
    m.position.set(center.x, 0.003, center.z);
    m.renderOrder = 1;
    ctx.group.add(m);
  }
}

export function buildRoom(key) {
  const ctx = { group: new THREE.Group(), spots: [], furniture: {}, camera: null, mirrors: [] };
  BUILDERS[key](ctx);
  contactShadows(ctx);
  return ctx;
}
