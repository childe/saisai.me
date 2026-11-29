// 找一找：搭房间用的零件。基本形状、软物体的形状、交互标记、柜体抽屉柜门、常见小物件和铅笔。
// 约定：每件家具在自己的坐标里正面朝 +z，原点在地面中心；y 向上，单位米。
// 材质见 materials.js：M(种类, 颜色)。几何体都倒圆角，软的东西（枕头、被子、窗帘、衣服）有自己的形状。
import * as THREE from '../maze-3d/vendor/three.module.js';
import { RoundedBoxGeometry } from './vendor/geometries/RoundedBoxGeometry.js';
import { M, metricUV } from './materials.js';

// 铅笔：比真铅笔大 1.25 倍，小朋友好认
export const PENCIL_SCALE = 1.25;
export const PENCIL_R = 0.0078 * PENCIL_SCALE;
export const PR = PENCIL_R;

// ---------- 基本形状 ----------

export function mesh(geo, material, parent, x = 0, y = 0, z = 0) {
  if (!geo.userData.keepUV) metricUV(geo);
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
// 圆角盒子；r 不给时按最薄的边自动取
export function box(parent, w, h, d, material, x, y, z, r) {
  const rr = r ?? Math.min(0.01, Math.min(w, h, d) * 0.3);
  const geo = rr > 0.0015 ? new RoundedBoxGeometry(w, h, d, 2, rr) : new THREE.BoxGeometry(w, h, d);
  return mesh(geo, material, parent, x, y, z);
}
export function cyl(parent, rt, rb, h, material, x, y, z, seg = 28) {
  return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material, parent, x, y, z);
}
export function ball(parent, r, material, x, y, z) {
  return mesh(new THREE.SphereGeometry(r, 28, 18), material, parent, x, y, z);
}
// 旋转体：pts 是 [半径, 高度] 的轮廓
export function lathe(parent, pts, material, x, y, z, seg = 40) {
  const geo = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  return mesh(geo, material, parent, x, y, z);
}
export function tube(parent, pts, radius, material, x, y, z) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return mesh(new THREE.TubeGeometry(curve, 24, radius, 12), material, parent, x, y, z);
}
export function group(parent, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  return g;
}

// 枕头：中间鼓、四边压扁的盒子
export function pillowGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d, 18, 4, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i) / (w / 2);
    const nz = p.getZ(i) / (d / 2);
    const f = Math.max(0, (1 - nx * nx) * (1 - nz * nz)) ** 0.8;
    // 底面保持平的，顶面中间鼓、四角塌下去，像塞满棉花的枕头
    p.setY(i, (p.getY(i) + h / 2) * (0.12 + 0.88 * f) * (1 + 0.04 * Math.sin(nx * 7 + nz * 5)) - h / 2);
    const ny = (p.getY(i) + h / 2) / h;
    // 侧面往外鼓一点，角往里收
    const bulge = 1 + 0.06 * (1 - ny) * ny * 4;
    p.setX(i, p.getX(i) * bulge * (1 - 0.06 * nz * nz * ny));
    p.setZ(i, p.getZ(i) * bulge * (1 - 0.06 * nx * nx * ny));
  }
  g.computeVertexNormals();
  return g;
}

// 被子：中间平铺，超出床宽的部分垂下去，表面有起伏和褶皱
export function quiltGeo(w, len, drape, seed = 1) {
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
export function pleatGeo(w, h, folds, depth) {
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
export function shirtGeo() {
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
  // 挂起来的衣服顺着衣架弯：两肩往后收，下摆往前荡一点，袖子垂下来
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const ax = Math.abs(x);
    p.setZ(i, p.getZ(i) - 0.05 * (x / 0.29) ** 2 + 0.02 * Math.sin(-y * 6) * (-y / 0.6) + 0.008 * Math.sin(x * 30 + y * 12));
    if (ax > 0.17) p.setY(i, y - (ax - 0.17) * 0.6);
  }
  g.computeVertexNormals();
  return g;
}

// ---------- 交互 ----------

// 点一下开、再点一下关：抽屉、柜门、盖子、窗帘、被子、枕头。sound 是 sound.js 里的声音名，开和关各有一段
// morph：给一个带形变目标的网格，开关时在 0 和 1 之间过渡；ride：盖在上面、开关时要跟着抬高的东西
export function toggle(obj, { move = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], sound = 'lid', dur = 0.35, morph = null } = {}) {
  obj.userData.act = { type: 'toggle', move, rot, scale, sound, dur, morph, ride: [], open: false };
  obj.userData.base = {
    pos: obj.position.clone(),
    quat: obj.quaternion.clone(),
    scale: obj.scale.clone(),
  };
  return obj;
}
// 点一下拿出来，放到家具前面的地上。lay 是放平时绕 x、z 转的角度。
// mat 决定拿起和落地的声音（cloth、paper、wood、plastic、ceramic、glass、metal、rubber、box），不给时按最大那块的材质猜
export function takeable(obj, lay = [0, 0], mat) {
  obj.userData.act = { type: 'take', lay, mat };
  return obj;
}
// 假目标：点了晃一晃、出声、弹一句话
export function decoy(obj, text, sound = 'knock') {
  obj.userData.act = { type: 'decoy', text, sound };
  return obj;
}
// 按一下就用：开灯、拧水龙头、冲马桶、闹钟响。run(fx) 做画面上的变化，fx 见 main.js
export function use(obj, sound, run) {
  obj.userData.act = { type: 'use', sound, run, on: false };
  return obj;
}
// 只是摆着看的东西，清单里记一下名字，方便统计有多少东西不能点
export function still(obj, name) {
  obj.userData.still = name;
  return obj;
}

export function furniture(ctx, key, name, x, z, ry, pile = [0, 0.8]) {
  const g = group(ctx.group, x, 0, z, ry);
  g.userData.furniture = key;
  g.userData.name = name;
  g.userData.pile = new THREE.Vector3(pile[0], 0, pile[1]);
  ctx.furniture[key] = g;
  return g;
}

// pos 是铅笔中心在 host 坐标里的位置；铅笔默认平躺，笔尖朝 +x
export function spot(ctx, id, furnitureKey, host, pos, rot = [0, 0, 0]) {
  ctx.spots.push({ id, furniture: furnitureKey, host, pos, rot });
}

export function shade(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}
export const hexOf = (mat) => `#${mat.color.getHexString()}`;

// ---------- 家具零件 ----------

// 空心柜体：两侧板、背板、底板、顶板。返回内部尺寸
export function carcass(parent, w, h, d, mat, { t = 0.025, plinth = 0.06, top = true } = {}) {
  box(parent, t, h, d, mat, -w / 2 + t / 2, h / 2, 0);
  box(parent, t, h, d, mat, w / 2 - t / 2, h / 2, 0);
  box(parent, w - 2 * t, h, t, mat, 0, h / 2, -d / 2 + t / 2);
  box(parent, w - 2 * t, t, d - t, mat, 0, plinth + t / 2, t / 2);
  if (plinth > 0) box(parent, w - 2 * t, plinth, t, M('paint', '#5b524b'), 0, plinth / 2, d / 2 - t / 2 - 0.012);
  if (top) box(parent, w + 0.01, t, d + 0.01, mat, 0, h - t / 2, 0, 0.008);
  return { inW: w - 2 * t, floorY: plinth + t, topY: top ? h - t : h, backZ: -d / 2 + t, frontZ: d / 2 };
}

export const KNOB = M('brass', '#d4a64a');

// 抽屉：组的原点在抽屉中心，正面贴在 frontZ。返回组和抽屉内底的 y
// 内底做得浅：相机站在房间中间往下看，深抽屉会被自己的面板挡住
export const DRAWER_DEPTH = 0.05;
export function drawer(parent, w, h, d, mat, frontMat, y, frontZ, open = 0.8) {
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
  toggle(g, { move: [0, 0, d * open], sound: 'drawer' });
  // 同一件家具一次只开一个抽屉，免得上面的抽屉挡住下面的
  g.userData.act.group = parent.uuid;
  return { g, floorY };
}

// 柜门：组的原点在合页上。left 门板向 +x 伸，往外开
export function door(parent, w, h, hingeX, yc, z, side, mat, inset = true, sound = 'door') {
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
  toggle(p, { rot: [0, side === 'left' ? -1.9 : 1.9, 0], sound });
  return p;
}

// 叠好的衣服、毛巾、书本这类扁盒子。y 是底面高度
export function folded(parent, mat, x, y, z, ry = 0, w = 0.3, h = 0.05, d = 0.25) {
  const g = group(parent, x, y + h / 2, z, ry);
  box(g, w, h, d, mat, 0, 0, 0, Math.min(h * 0.45, 0.025));
  // 折痕：前面一道略深的凹线
  if (h > 0.03 && (mat.sheen || 0) > 0) box(g, w * 0.94, 0.004, 0.01, M('fabric', shade(hexOf(mat), 0.75)), 0, h * 0.1, d / 2 - 0.002, 0.0015);
  g.userData.h = h;
  return takeable(g);
}

// 一摞：上面一件是下面一件的子物体，拿下面的会连上面一起拿走
export function pile(parent, x, y, z, items, ry = 0, kind = 'fabric') {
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
// 挂着的衣服：turn 让每件转一点角度互相遮挡，long 拉长成裙子或外套
export function hangingShirt(parent, color, x, rodY, z, turn = 0, long = 1) {
  SHIRT ??= shirtGeo();
  const g = group(parent, x, rodY, z, Math.PI / 2 + turn);
  const chrome = M('chrome', '#d0d4d8');
  mesh(new THREE.TorusGeometry(0.025, 0.004, 8, 16, Math.PI * 1.3), chrome, g, 0, 0.022, 0).rotation.z = -0.2;
  cyl(g, 0.004, 0.004, 0.03, chrome, 0, -0.012, 0, 8);
  const bar = M('wood', '#c89a68');
  box(g, 0.22, 0.014, 0.012, bar, -0.1, -0.05, 0, 0.004).rotation.z = 0.22;
  box(g, 0.22, 0.014, 0.012, bar, 0.1, -0.05, 0, 0.004).rotation.z = -0.22;
  mesh(SHIRT, M('fabric', color), g, 0, -0.035, 0).scale.set(1, long, 1.15);
  return takeable(g, [-Math.PI / 2, 0]);
}

export function book(parent, x, y, z, w, h, d, color) {
  const g = group(parent, x, y + h / 2, z);
  box(g, w, h, d, M('paper', color), 0, 0, 0, 0.004);
  box(g, w - 0.008, h - 0.01, d - 0.004, M('paper', '#f3ead8'), 0, 0, -0.004, 0.002);
  const gold = M('brass', '#d8b25c');
  box(g, w + 0.001, 0.012, 0.004, gold, 0, h * 0.3, d / 2, 0.001);
  return takeable(g, [0, Math.PI / 2]);
}

export function bottle(parent, x, y, z, h, color, cap = '#ffffff') {
  const g = group(parent, x, y, z);
  const r = 0.038;
  lathe(g, [[0, 0], [r * 0.9, 0], [r, 0.01], [r, h * 0.68], [r * 0.6, h * 0.82], [r * 0.38, h * 0.86], [r * 0.38, h], [0, h]], M('plastic', color), 0, 0, 0, 24);
  cyl(g, r * 0.45, r * 0.45, 0.04, M('plastic', cap), 0, h + 0.02, 0, 16);
  box(g, r * 1.3, h * 0.3, 0.004, M('paper', '#ffffff'), 0, h * 0.38, r * 0.96, 0.001);
  return takeable(g, [0, Math.PI / 2]);
}

export function plant(parent, x, y, z, s = 1) {
  const g = group(parent, x, y, z);
  lathe(g, [[0, 0], [0.05 * s, 0], [0.065 * s, 0.11 * s], [0.07 * s, 0.12 * s], [0, 0.12 * s]], M('ceramic', '#f1ece4'), 0, 0, 0, 24);
  const leaf = M('plastic', '#3f8f4e', { roughness: 0.5 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const l = ball(g, 1, leaf, Math.cos(a) * 0.03 * s, 0.17 * s + (i % 3) * 0.02 * s, Math.sin(a) * 0.03 * s);
    l.scale.set(0.022 * s, 0.07 * s, 0.01 * s);
    l.rotation.set(Math.sin(a) * 0.6, -a, Math.cos(a) * 0.6);
  }
  return takeable(g, [0, 0], 'ceramic');
}

// 孩子画的画：canvas 画一幅，贴在画框里
export function drawingTexture() {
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
