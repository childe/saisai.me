// 找一找：用 three.js 搭房间。每个房间返回家具、可点的东西和能藏铅笔的地方。
// 零件在 parts.js，房间里随手放的小东西在 props.js。
import * as THREE from '../maze-3d/vendor/three.module.js';
import { M, skyTexture } from './materials.js';
import {
  DRAWER_DEPTH,
  KNOB,
  PENCIL_R,
  PENCIL_SCALE,
  PR,
  ball,
  book,
  bottle,
  box,
  carcass,
  cyl,
  decoy,
  door,
  drawer,
  drawingTexture,
  folded,
  furniture,
  group,
  hangingShirt,
  hexOf,
  lathe,
  makePencil,
  mesh,
  pile,
  pillowGeo,
  plant,
  pleatGeo,
  shade,
  shirtGeo,
  spot,
  takeable,
  toggle,
  tube,
  use,
  still,
} from './parts.js';

export { makePencil, PENCIL_SCALE, PENCIL_R } from './parts.js';
import * as P from './props.js';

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
function leavesTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const g = c.getContext('2d');
  const cols = ['#3f7d3a', '#4f8f45', '#5fa052', '#386f33'];
  let a = 7;
  const r = () => ((a = (a * 9301 + 49297) % 233280) / 233280);
  for (const [cx, cy, n] of [[30, 30, 70], [490, 60, 60], [470, 20, 40]]) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[i % 4];
      g.beginPath();
      g.ellipse(cx + (r() - 0.5) * 180, cy + (r() - 0.3) * 120, 10 + r() * 10, 5 + r() * 5, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.strokeStyle = '#5b4030';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(512, 10);
  g.quadraticCurveTo(440, 60, 380, 70);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 窗外：天空、云、远山、几棵树和一栋房子
let OUTDOOR;
function outdoorTexture() {
  if (OUTDOOR) return OUTDOOR;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#5f9ee0');
  sky.addColorStop(0.6, '#b9d8f2');
  sky.addColorStop(1, '#e8f1ea');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1024, 512);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  for (const [cx, cy, s] of [[200, 90, 1], [560, 60, 1.3], [820, 120, 0.9]]) for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.ellipse(cx + (i - 2.5) * 28 * s, cy + Math.sin(i * 2) * 8, 40 * s, 22 * s, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#9db8a6';
  g.beginPath();
  g.moveTo(0, 330);
  for (let x = 0; x <= 1024; x += 32) g.lineTo(x, 300 + Math.sin(x * 0.01) * 25 + Math.sin(x * 0.031) * 10);
  g.lineTo(1024, 512);
  g.lineTo(0, 512);
  g.fill();
  g.fillStyle = '#7fae6e';
  g.fillRect(0, 380, 1024, 132);
  // 房子
  g.fillStyle = '#f2e6d0';
  g.fillRect(640, 300, 150, 100);
  g.fillStyle = '#c0583f';
  g.beginPath();
  g.moveTo(625, 305);
  g.lineTo(715, 245);
  g.lineTo(805, 305);
  g.fill();
  g.fillStyle = '#7aa7c7';
  g.fillRect(665, 330, 30, 30);
  g.fillRect(735, 330, 30, 30);
  // 树
  for (const [tx, s] of [[120, 1.2], [300, 0.9], [470, 1.4], [900, 1.1]]) {
    g.fillStyle = '#6b4a2f';
    g.fillRect(tx - 6 * s, 330, 12 * s, 70 * s);
    for (const [dx, dy, r, col] of [[0, -40, 46, '#4f8a43'], [-30, -15, 34, '#5c9a4c'], [30, -18, 36, '#467f3c'], [0, -75, 32, '#5c9a4c']]) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(tx + dx * s, 330 + dy * s, r * s, 0, Math.PI * 2);
      g.fill();
    }
  }
  OUTDOOR = new THREE.CanvasTexture(c);
  OUTDOOR.colorSpace = THREE.SRGBColorSpace;
  return OUTDOOR;
}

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
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(w * 6, h * 4), new THREE.MeshBasicMaterial({ map: outdoorTexture(), toneMapped: false }));
    sky.position.set(0, yc + 0.2, -3);
    g.add(sky);
    // 近处一层树叶，和远景分开，转头时有一点视差
    const leaves = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.2, h * 1.6), new THREE.MeshBasicMaterial({ map: leavesTexture(), transparent: true, toneMapped: false, depthWrite: false }));
    leaves.position.set(0, yc + 0.1, -0.9);
    g.add(leaves);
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
  sc.left = -6.5;
  sc.right = 6.5;
  sc.top = 6.5;
  sc.bottom = -6.5;
  sc.near = 0.5;
  sc.far = 25;
  s.shadow.bias = -0.0003;
  s.shadow.normalBias = 0.035;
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
  const dome = lathe(ctx.group, [[0, 0], [0.22, 0], [0.2, -0.06], [0.12, -0.11], [0, -0.12]], M('matte', '#fff6e6', { emissive: '#ffe6bf', emissiveIntensity: 1.1 }).clone(), 0, H - 0.01, 0, 32);
  dome.castShadow = false;
  // 墙上开关调用：关灯后只剩窗外的光
  ctx.ceilingLight = (on) => {
    lamp.intensity = on ? 4 : 0;
    down.intensity = on ? 22 : 0;
    dome.material.emissiveIntensity = on ? 1.1 : 0.05;
  };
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
  decoy(g, '门先不开，铅笔就在这个房间里', 'doorknob');
  return g;
}

// 水龙头：点一下把手转开，水流 2.6 秒后自己关上
function faucetUse(tap, handle, stream) {
  use(tap, 'faucet', (on, fx) => {
    handle.rotation.y = 0.6;
    stream.visible = true;
    fx.effect(2.7, (k) => {
      stream.scale.x = stream.scale.z = 1 + Math.sin(k * 80) * 0.08;
      if (k >= 1) {
        stream.visible = false;
        handle.rotation.y = 0;
        tap.userData.act.on = false;
      }
    });
  });
}

// 在一块地上随机撒一堆小东西，互相不压着。avoid 是 [x, z, 半径] 的禁区（家具、藏点）
function scatter(parent, { x0, x1, z0, z1, n, seed, makers, avoid = [], gap = 0.09, floorAt = () => 0 }) {
  let a = seed * 9301 + 49297;
  const r = () => {
    a = (a * 9301 + 49297) % 233280;
    return a / 233280;
  };
  const placed = [];
  // 东西不是均匀撒的：先定两三个"玩过的地方"，大多数东西扎堆在那附近
  const centers = Array.from({ length: 2 + Math.floor(r() * 2) }, () => [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)]);
  const spread = 0.1;
  const gauss = () => (r() + r() + r() - 1.5) / 1.5;
  for (let tries = 0; placed.length < n && tries < n * 60; tries++) {
    const [cx, cz] = centers[Math.floor(r() * centers.length)];
    const x = r() < 0.2 ? x0 + r() * (x1 - x0) : cx + gauss() * spread * 1.6;
    const z = r() < 0.2 ? z0 + r() * (z1 - z0) : cz + gauss() * spread * 1.6;
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    if (avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar)) continue;
    if (placed.some(([px, pz]) => Math.hypot(x - px, z - pz) < gap)) continue;
    placed.push([x, z]);
    const o = makers[Math.floor(r() * makers.length)](parent, x, z, r() * Math.PI * 2, r);
    if (!o) continue;
    const fy = floorAt(x, z);
    o.position.y += fy;
    // 三成的东西侧倒或者翻过来，再按包围盒落回地面
    o.updateWorldMatrix(true, true);
    const flatThing = groundBox.setFromObject(o).getSize(tmpSize).y < 0.012;
    if (!flatThing && r() < 0.3) {
      const pose = [Math.PI / 2, -Math.PI / 2, Math.PI][Math.floor(r() * 3)];
      if (r() < 0.5) o.rotation.x += pose;
      else o.rotation.z += pose;
      groundOn(o, fy);
    }
  }
}
const groundBox = new THREE.Box3();
const tmpSize = new THREE.Vector3();
function groundOn(o, y) {
  o.updateWorldMatrix(true, true);
  groundBox.setFromObject(o);
  o.position.y += y - groundBox.min.y;
}

// 搭到一半塌掉的积木：底下两块，上面一块歪着架在中间，一块倒在旁边，一块斜靠着
function tumble(parent, x, z, ry, seed, y = 0) {
  const g = group(parent, x, y, z, ry);
  const c = (i) => COLORS[(seed + i) % COLORS.length];
  P.block(g, -0.03, 0, 0, 0.05, c(0));
  P.block(g, 0.031, 0, 0.004, -0.08, c(1));
  P.block(g, 0.004, 0.05, 0.002, 0.35, c(2));
  const fallen = P.block(g, 0.11, 0, 0.05, 0.6, c(3));
  fallen.rotation.z = Math.PI / 2;
  groundOn(fallen, 0);
  const lean = P.block(g, -0.085, 0, -0.01, 0, c(4));
  lean.rotation.z = -0.5;
  groundOn(lean, 0);
  const b1 = P.brick(g, 0.02, 0, -0.1, 0.4, c(5));
  P.brick(b1, 0.008, 0.038, 0.002, 0.15, c(6));
  return g;
}
const COLORS = ['#e63946', '#f4a300', '#2a9d8f', '#457b9d', '#8e44ad', '#e76f51', '#90be6d', '#ffd166', '#118ab2', '#ff6fa3'];
const pickColor = (r) => COLORS[Math.floor(r() * COLORS.length)];
const TOYS = [
  (p, x, z, ry, r) => P.brick(p, x, 0, z, ry, pickColor(r)),
  (p, x, z, ry, r) => P.brick(p, x, 0, z, ry, pickColor(r)),
  (p, x, z, ry, r) => P.block(p, x, 0, z, ry, pickColor(r)),
  (p, x, z, ry, r) => P.toyCar(p, x, 0, z, ry, pickColor(r)),
  (p, x, z, ry) => P.paperBall(p, x, 0, z),
  (p, x, z, ry, r) => P.bouncyBall(p, x, z, pickColor(r)),
  (p, x, z, ry, r) => P.dino(p, x, 0, z, ry, pickColor(r)),
];
const PAPERS = [
  (p, x, z, ry, r) => P.sheet(p, x, 0.0005 + r() * 0.002, z, ry, Math.floor(r() * 1000)),
  (p, x, z, ry, r) => P.crayon(p, x, 0, z, ry, pickColor(r)),
  (p, x, z, ry) => P.paperBall(p, x, 0, z),
  (p, x, z, ry, r) => P.sheet(p, x, 0.0005 + r() * 0.002, z, ry, Math.floor(r() * 1000)),
];

// 整床被子：中间平铺，两侧垂下去，表面有起伏。第 0 个形变目标是"头那一半翻到脚那一半上面"
function duvetGeo(w, z0, z1, drape, zf, seed) {
  const surf = (x, z) => {
    const ax = Math.abs(x);
    const wr = Math.sin(z * 9 + seed) * 0.006 + Math.sin(z * 23 + x * 7 + seed * 2) * 0.003;
    if (ax > w / 2) return [Math.sign(x) * (w / 2 + 0.045 + Math.sin((ax - w / 2) * 12) * 0.006), -(ax - w / 2) + 0.02 + wr * 0.5];
    const n = (2 * x) / w;
    const lump = Math.sin(x * 5 + seed) * Math.sin(z * 4 + seed * 1.7) * 0.012;
    return [x, 0.02 + 0.025 * (1 - n ** 6) + wr + lump * (1 - n ** 4)];
  };
  const g = new THREE.PlaneGeometry(w + drape * 2, z1 - z0, 48, 52);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, (z0 + z1) / 2);
  const p = g.attributes.position;
  const folded = new Float32Array(p.count * 3);
  const r = 0.024;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const [sx, sy] = surf(x, z);
    p.setXYZ(i, sx, sy, z);
    let fx = sx;
    let fy = sy;
    let fz = z;
    const dz = zf - z;
    if (dz > 0) {
      if (dz < Math.PI * r) {
        // 折边：绕半径 r 弯过去
        const th = dz / r;
        const [, y0] = surf(x, zf);
        fz = zf - r * Math.sin(th);
        fy = (sy - surf(x, z)[1]) + y0 + r - r * Math.cos(th);
      } else {
        fz = zf + (dz - Math.PI * r);
        const [mx, my] = surf(x, fz);
        fx = mx * 1.012;
        fy = my + 2 * r;
      }
    }
    folded.set([fx, fy, fz], i * 3);
  }
  g.computeVertexNormals();
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(folded, 3));
  fg.setIndex(g.index);
  fg.computeVertexNormals();
  g.morphAttributes.position = [fg.attributes.position];
  g.morphAttributes.normal = [fg.attributes.normal];
  return g;
}

// 软包：底平、顶鼓、四周圆，书包和前袋用
function pillowGeoLow(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d, 16, 6, 16);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i) / (w / 2);
    const nz = p.getZ(i) / (d / 2);
    const ny = (p.getY(i) + h / 2) / h;
    const f = Math.max(0, (1 - nx ** 4) * (1 - nz ** 4)) ** 0.5;
    p.setY(i, ny * h * (0.35 + 0.65 * f) - h / 2);
    const side = 1 + 0.08 * Math.sin(ny * Math.PI);
    p.setX(i, p.getX(i) * side);
    p.setZ(i, p.getZ(i) * side);
  }
  g.computeVertexNormals();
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
  ctx.camera = { pos: [0, 1.5, 0.3], yaw: 0.25, pitch: -0.18 };

  // 地毯、门、墙上的画。地毯有 1.8cm 厚，放在上面的东西要垫高
  ctx.floorAt = (x, z) => (Math.hypot(x, z - 0.4) < 1.1 ? 0.018 : 0);
  cyl(ctx.group, 1.1, 1.1, 0.016, M('rug', '#e7a3b8'), 0, 0.008, 0.4, 64);
  cyl(ctx.group, 0.82, 0.82, 0.018, M('rug', '#f4cfd9'), 0, 0.009, 0.4, 64);
  wallDoor(ctx.group, -2.4, D / 2, Math.PI, '#e9b48a');
  const art = group(ctx.group, -W / 2, 1.65, 1.0, Math.PI / 2);
  box(art, 0.74, 0.56, 0.035, M('wood', '#b98a5e'), 0, 0, 0.018, 0.008);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.46), new THREE.MeshStandardMaterial({ map: drawingTexture(), roughness: 0.85 }));
  pic.position.z = 0.037;
  pic.receiveShadow = true;
  art.add(pic);
  toggle(art, { rot: [0, 0, 0.08], sound: 'frame' });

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
  // 被子是一整块：点一下，头那一半沿中线翻过去，叠在脚那一半上（形变动画，不是两块拼的）
  const duvetG = group(bed, 0, 0.6, 0);
  const duvetMesh = mesh(duvetGeo(1.26, -0.36, 0.96, 0.28, 0.3, 2), duvet, duvetG, 0, 0, 0);
  toggle(duvetG, { morph: duvetMesh, sound: 'duvet', dur: 0.5 });
  for (const sx of [-1, 1]) {
    const p = group(bed, sx * 0.3, 0.68, -0.72);
    mesh(pillowGeo(0.58, 0.17, 0.38), M('fabric', '#fbfbf8'), p, 0, 0, 0);
    // 立起来靠在床头上，不挡另一个枕头下面
    toggle(p, { move: [0, 0.11, -0.15], rot: [-1.35, 0, 0], sound: 'pillow' });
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
  const shadeMesh = lathe(lampG, [[0.075, 0.28], [0.13, 0.15], [0.128, 0.148], [0.073, 0.278]], M('fabric', '#fff1cf', { emissive: '#ffcf87', emissiveIntensity: 0.7, side: THREE.DoubleSide }).clone(), 0, 0, 0, 36);
  shadeMesh.castShadow = false;
  const bulb = new THREE.PointLight('#ffc477', 0.8, 2.5, 2);
  bulb.position.set(0, 0.22, 0);
  lampG.add(bulb);
  use(lampG, 'switch', (on) => {
    bulb.intensity = on ? 0 : 0.8;
    shadeMesh.material.emissiveIntensity = on ? 0.03 : 0.7;
  });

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
    toggle(c, { move: [sx * 0.47, 0, 0], scale: [0.42, 1, 2.2], sound: 'curtain', dur: 0.5 });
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
  decoy(cup, '笔筒里是蜡笔，不是铅笔哦', 'crayons');
  pile(desk, -0.05, 0.75, 0.05, [
    { color: '#2a9d8f', w: 0.22, h: 0.04, d: 0.3 },
    { color: '#e9c46a', w: 0.2, h: 0.035, d: 0.28 },
  ], 0.3, 'paper');
  const lamp = group(desk, -0.42, 0.75, -0.18);
  const lampMat = M('paint', '#2bb39a', { clearcoat: 0.8 });
  cyl(lamp, 0.07, 0.08, 0.02, lampMat, 0, 0.01, 0, 24);
  tube(lamp, [[0, 0.02, 0], [0.02, 0.2, 0.02], [0.06, 0.34, 0.08]], 0.008, lampMat, 0, 0, 0);
  lathe(lamp, [[0.02, 0], [0.07, -0.08], [0.066, -0.082], [0.018, -0.002]], M('paint', '#2bb39a', { side: THREE.DoubleSide }), 0.07, 0.38, 0.1, 24).rotation.x = 0.6;
  const deskBulb = ball(lamp, 0.018, M('matte', '#fff4dc', { emissive: '#ffe2a8', emissiveIntensity: 0 }).clone(), 0.085, 0.335, 0.125);
  deskBulb.castShadow = false;
  const deskLight = new THREE.PointLight('#ffd9a0', 0, 1.6, 2);
  deskLight.position.set(0.09, 0.3, 0.14);
  lamp.add(deskLight);
  use(lamp, 'switch', (on) => {
    deskLight.intensity = on ? 1.6 : 0;
    deskBulb.material.emissiveIntensity = on ? 2 : 0;
  });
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
  decoy(bear, '小熊说：铅笔不在我这里', 'plush');

  // 衣柜：靠右墙，两扇门
  const wd = furniture(ctx, 'wardrobe', '衣柜', W / 2 - 0.31, -0.65, -Math.PI / 2, [0, 1.05]);
  const wdBody = M('paint', '#f7efe4');
  const wc = carcass(wd, 1.4, 2.1, 0.62, wdBody, { plinth: 0.08 });
  const wdDoor = M('paint', '#eea47c');
  door(wd, 0.7, 2.0, -0.7, 1.06, wc.frontZ, 'left', wdDoor);
  door(wd, 0.7, 2.0, 0.7, 1.06, wc.frontZ, 'right', wdDoor);
  cyl(wd, 0.012, 0.012, wc.inW, M('chrome', '#d0d4d8'), 0, 1.82, 0, 12).rotation.z = Math.PI / 2;
  [['#e85d75', 0.35, 1], ['#3d8fc2', -0.3, 1.45], ['#f2c14e', 0.45, 1], ['#3fbf9b', -0.4, 1.2], ['#8e6bd1', 0.3, 0.9]].forEach(([c, turn, long], i) => hangingShirt(wd, c, -0.48 + i * 0.22, 1.82, 0, turn, long));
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
  P.flatCloth(wd, 0.33, 0.6125 + 0.14, 0.04, 0.4, '#ffadad', 'shirt', 3, 0.5);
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
  takeable(fr, [-Math.PI / 2, 0], 'wood');
  const piggy = group(dr, -0.25, 0.9, 0);
  const pigMat = M('ceramic', '#f7a8c4');
  ball(piggy, 1, pigMat, 0, 0.09, 0).scale.set(0.11, 0.08, 0.08);
  cyl(piggy, 0.028, 0.03, 0.03, pigMat, 0.105, 0.095, 0, 16).rotation.z = Math.PI / 2;
  for (const [lx, lz] of [[-0.06, -0.04], [0.06, -0.04], [-0.06, 0.04], [0.06, 0.04]]) cyl(piggy, 0.015, 0.015, 0.03, pigMat, lx, 0.015, lz, 10);
  decoy(piggy, '小猪存钱罐，里面是硬币', 'coins');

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
      // 有的书抽出来一截，有的往里推得深，高矮宽窄不一
      const out = k % 7 === 3 ? 0.05 : ((k * 3) % 3) * 0.008;
      book(bs, x + w / 2, y, 0.02 + out, w, h, 0.2, bookColors[(k * 5) % bookColors.length]);
      x += w + 0.002 + (k % 9 === 4 ? 0.012 : 0);
      k++;
    }
    return x;
  };
  // 一排书没摆满：最后一本斜靠着，或者旁边横着叠两三本
  const lean = (y, x) => {
    const b = book(bs, x + 0.03, y, 0.03, 0.03, 0.22, 0.2, '#e76f51');
    b.rotation.z = -0.32;
    groundOn(b, y);
    b.position.x = x + 0.06;
  };
  const flat = (y, x, n) => {
    let at = y;
    for (let i = 0; i < n; i++) {
      const b = book(bs, x + 0.1 + (i % 2) * 0.008, at, 0.03 - i * 0.006, 0.2, 0.025, 0.16 - i * 0.01, bookColors[(i * 3 + 1) % bookColors.length]);
      b.rotation.set(0, (i - 1) * 0.12, Math.PI / 2);
      groundOn(b, at);
      at += 0.025;
    }
  };
  flat(bsc.floorY, shelfRow(bsc.floorY, -0.36, 0.12), 3);
  shelfRow(0.4425, -0.36, 0.1);
  lean(0.8025, shelfRow(0.8025, -0.36, -0.02));
  lean(1.1625, shelfRow(1.1625, -0.36, 0.2));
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

  // ---------- 随手放的东西 ----------
  // 床上：脚那一半被子上有兔子、睡衣和一本扣着的书
  const footTop = 0.645;
  const ride = duvetG.userData.act.ride;
  ride.push(P.bunny(bed, 0.36, footTop, 0.55, -0.5, '#f1e4d8'));
  ride.push(folded(bed, M('fabric', '#a7c7e7'), -0.3, footTop - 0.01, 0.78, 0.25, 0.32, 0.05, 0.24));
  ride.push(P.openBook(bed, 0.02, footTop - 0.005, 0.86, 0.4, '#d65f45'));
  ride.push(P.sock(bed, -0.45, footTop - 0.005, 0.45, 2.2, '#9bd0c0'));
  // 床头柜：闹钟、一杯水
  P.alarmClock(ns, -0.14, 0.56, 0.06, 0.35);
  P.waterGlass(ns, 0.15, 0.608, 0.1);
  // 书桌：画、蜡笔、尺子、笔袋、杯子、橡皮、胶棒、剪刀、纸团
  P.sheet(desk, 0.22, 0.75, 0.06, 0.2, 11);
  P.sheet(desk, 0.3, 0.7517, 0.1, -0.3, 12);
  ['#e63946', '#2a9d4b', '#1d6fd1'].forEach((c, i) => P.crayon(desk, 0.14 + i * 0.05, 0.7534, 0.17 - i * 0.03, 0.4 + i * 0.9, c));
  P.ruler(desk, 0.3, 0.75, -0.25, 0.05);
  P.pencilCase(desk, 0.2, 0.75, -0.17, 0.08);
  P.mug(desk, 0.46, 0.75, -0.13, 2.2, '#f2d06b');
  P.eraser(desk, 0.36, 0.7534, 0.18, 0.7);
  P.glueStick(desk, 0.0, 0.75, 0.25, 0.2);
  P.scissors(desk, -0.05, 0.825, 0.05, 0.9);
  P.paperBall(desk, 0.5, 0.75, 0.22, 0.9);
  // 椅背上搭着一件卫衣
  P.drapedHoodie(chair, 0, 0.87, 0.2, 0, '#c75b5b', 5);
  // 五斗柜上：首饰盒（打开有音乐）
  P.jewelryBox(dr, 0.0, 0.9, 0.05, 0.1);
  // 衣柜顶上的纸箱
  P.cardboardBox(wd, -0.3, 2.1, 0.0, 0.05, 0.42, 0.24, 0.36);
  P.cardboardBox(wd, 0.28, 2.1, 0.03, -0.12, 0.34, 0.18, 0.3);
  // 窗台上一罐弹珠
  P.marbleJar(win, 0.55, 0.95, 0.06);

  // 地上：一团卫衣（下面能藏铅笔）、袜子、拖鞋、书包、积木、小车、恐龙、纸团、画、蜡笔、书、篮球、纸箱、牛仔裤
  const hood = furniture(ctx, 'hoodie', '地上那团卫衣', -0.72, -0.12, 0.4, [0.4, 0.5]);
  hood.position.y = ctx.floorAt(-0.72, -0.12);
  hood.userData.at = '地上那团卫衣下面';
  P.hoodieHeap(hood, 0, 0, 0, '#7d8fa6', 4);
  spot(ctx, 'floor-hoodie', 'hoodie', hood, [0, PR, 0.04], [0, 0.15, 0]);
  P.sock(ctx.group, 1.2, 0, -0.9, 1, '#f2f2f2', '#e85d75');
  P.sock(ctx.group, -0.98, 0, 0.78, -0.6, '#ffd166', '#ef8354');
  P.slipper(ctx.group, -1.02, -0.92, 0.25, '#f4a7b9');
  const flipped = P.slipper(ctx.group, -0.82, -1.0, -0.35, '#f4a7b9');
  flipped.rotation.z = Math.PI;
  flipped.position.y = 0.064;

  // 书包：软软地平放在地上，整个能拿起来，下面可能压着铅笔
  const bp = furniture(ctx, 'backpack', '书包', -1.5, 0.38, 0.5, [0.45, 0.2]);
  bp.userData.at = '书包下面';
  const bag = group(bp, 0, 0, 0);
  const bpMat = M('fabric', '#e76f51');
  mesh(pillowGeoLow(0.36, 0.17, 0.44), bpMat, bag, 0, 0.085, 0);
  const pocket = mesh(pillowGeoLow(0.26, 0.07, 0.15), bpMat, bag, 0, 0.035, 0.23);
  pocket.rotation.x = 0.15;
  box(bag, 0.2, 0.004, 0.006, M('chrome', '#cfd3d6'), 0, 0.073, 0.27, 0.001).rotation.x = 0.35;
  // 主拉链：沿着鼓起的包顶走，两头收在包身里
  const zipPts = [];
  for (let i = 0; i <= 10; i++) {
    const zx = -0.14 + i * 0.028;
    const f = Math.sqrt(Math.max(0, (1 - (zx / 0.18) ** 4) * (1 - (0.05 / 0.22) ** 4)));
    zipPts.push([zx, 0.085 - 0.085 + 0.17 * (0.35 + 0.65 * f) + 0.001, 0.05]);
  }
  tube(bag, zipPts, 0.0025, M('chrome', '#cfd3d6'), 0, 0, 0);
  const tag = mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 14), M('plastic', '#ffd166'), bag, 0.12, 0.17, 0.05);
  tag.rotation.x = -Math.PI / 2;
  // 背带：软带子，S 形松松地摊在地上，末端卷一点
  for (const sx of [-1, 1]) {
    const st = tube(bag, [[sx * 0.1, 0.006, -0.2], [sx * 0.14, 0.005, -0.28], [sx * 0.09, 0.005, -0.37], [sx * 0.15, 0.006, -0.45], [sx * 0.13, 0.014, -0.5]], 0.02, M('fabric', '#3d405b'), 0, 0, 0);
    st.scale.y = 0.22;
  }
  box(bag, 0.08, 0.015, 0.03, M('fabric', '#3d405b'), 0, 0.17, -0.2, 0.006);
  takeable(bag, [0, 0], 'cloth');
  spot(ctx, 'backpack', 'backpack', bp, [0.02, PR, 0.02], [0, 0.2, 0]);

  // 地毯上的积木，有一座歪歪的小塔
  const blocks = ['#e63946', '#f4a300', '#2a9d8f', '#457b9d', '#8e44ad', '#e76f51', '#90be6d'];
  [[0.5, 0.95, 0.3], [0.62, 0.84, 1.1], [0.38, 1.12, -0.4], [0.72, 1.08, 0.8], [0.45, 0.72, 0.2], [0.82, 0.9, -0.7], [0.3, 0.88, 1.4]].forEach(([bx, bz, r], i) => P.block(ctx.group, bx, 0.018, bz, r, blocks[i]));
  let tower = P.block(ctx.group, 0.62, 0.018, 1.3, 0.2, '#ffd166', 0.06);
  for (const [c, r] of [['#06d6a0', 0.35], ['#118ab2', -0.2]]) {
    const b = P.block(tower, 0.004, 0.03, -0.003, r, c, 0.06);
    tower = b;
  }
  P.toyCar(ctx.group, 0.95, 0.018, 0.2, 2.1, '#3a7bd5');
  P.dino(ctx.group, -0.12, 0.018, 1.2, -0.8);
  P.paperBall(ctx.group, -1.95, 0, 0.55, 1.1);
  P.paperBall(ctx.group, -2.15, 0, 1.78);
  P.paperBall(ctx.group, 0.9, 0, 1.72, 0.9);
  P.sheet(ctx.group, -1.8, 0.0005, 1.5, 0.5, 21);
  P.sheet(ctx.group, -1.65, 0.0022, 1.72, -0.4, 22);
  P.crayon(ctx.group, -1.52, 0, 1.42, 1.3, '#8e44ad');
  P.openBook(ctx.group, -0.35, 0.018, 1.0, 0.9, '#3e6f9a');
  const fstack = P.bookStack(ctx.group, 1.72, 0, 2.12, 0.25, ['#c8423c', '#2a8f81', '#e9a91f', '#4b5563']);
  P.sock(fstack, 0, 0.115, 0, 0.8, '#ffadad', '#ffffff');
  P.toyBall(ctx.group, 1.95, 1.72, 0.11);
  P.cardboardBox(ctx.group, 2.55, 0, 1.6, -Math.PI / 2 + 0.12, 0.4, 0.3, 0.32);
  const jeans = P.flatCloth(ctx.group, -0.42, 0, 1.98, 1.0, '#3d5a80', 'pants', 9);
  P.sock(jeans, 0.06, 0.012, -0.2, 0.6, '#90be6d', '#ffffff');
  P.bunny(ctx.group, 0.25, 0.018, 1.75, 2.6, '#d9b38c');
  // 第一眼看到的地方：床底下露出的收纳箱、翻过来的拖鞋、窗下的一堆玩偶和玩具筐、窗上方的彩旗、床头柜上压着书的水杯
  P.underBedBox(ctx.group, -1.3, -1.25, 0.12);
  P.sock(ctx.group, -1.06, 0, -1.48, 2.6, '#a8dadc', '#457b9d');
  P.plushPile(ctx.group, 0.38, -2.12, 0.25);
  P.toyBin(ctx.group, 1.38, -2.16, -0.08);
  P.bunting(ctx.group, 0.9, 2.48, -D / 2, 0, 2.2, 13);
  P.bookStack(ns, 0.15, 0.56, 0.1, 0.3, ['#ef476f', '#06d6a0']);
  // 门口的运动鞋，角落的豆袋沙发和上面的玩偶
  P.sneaker(ctx.group, -2.05, 2.12, 2.9);
  P.sneaker(ctx.group, -1.86, 2.2, -2.7);
  P.beanBag(ctx.group, 2.3, -2.08, 0.3);
  P.teddy(ctx.group, 2.25, 0.36, -2.05, -0.6, '#c58f5c', 1.2);
  P.bunny(ctx.group, 2.5, 0.3, -1.85, -1.2, '#f5d0dc');
  // 地毯上的小火车和散落的积木
  P.trainSet(ctx.group, 0.25, -0.5, 0.15);
  [['#e63946', 1.3, -0.25, 0.4], ['#ffd166', 1.42, -0.1, 1.2], ['#06d6a0', 1.18, -0.05, 2.2], ['#118ab2', 1.5, -0.38, 0.1], ['#f4a300', 0.68, 1.6, 0.8], ['#e76f51', 0.55, 1.78, 2.6], ['#8e44ad', 1.35, 1.85, 1.5]].forEach(([c, bx, bz, r]) => P.brick(ctx.group, bx, 0, bz, r, c));
  P.brick(ctx.group, 1.3, 0.038, -0.24, 0.6, '#90be6d');
  // 衣柜旁边的脏衣篮，衣服冒出来，一只袖子挂在外面
  const lb = P.laundryBasket(ctx.group, 2.5, 0.72, 0);
  P.clothHeap(lb, 0, 0, 0, '#f1faee', { w: 0.3, d: 0.3, h: 0.16, seed: 13, sleeve: false }).position.y = 0.3;
  P.drapedTowel(lb, 0, 0.4, -0.235, Math.PI, '#e5989b', { w: 0.13, front: 0.22, back: 0.06, r: 0.006, halfW: 0.008, kind: 'fabric', seed: 5 });
  // 墙上：孩子的画、搁板、挂钟
  P.wallDrawing(ctx.group, -2.3, 1.45, -D / 2, 0, 31, 0.05);
  P.wallDrawing(ctx.group, -1.65, 1.58, -D / 2, 0, 32, -0.08);
  P.wallDrawing(ctx.group, -W / 2, 1.42, 0.3, Math.PI / 2, 33, 0.06);
  P.wallDrawing(ctx.group, -W / 2, 1.75, 1.72, Math.PI / 2, 34, -0.1);
  P.wallClock(ctx.group, -0.85, 2.05, -D / 2, 0);
  const ws = P.wallShelf(ctx.group, 2.2, 1.45, -D / 2, 0, 0.75);
  P.trophy(ws, -0.25, 0.011, 0.08);
  P.snowGlobe(ws, -0.08, 0.011, 0.09);
  P.toyCar(ws, 0.12, 0.011, 0.1, 0.3, '#e9c46a');
  P.teddy(ws, 0.28, 0.011, 0.08, -0.3, '#a87c5a', 0.6);
  // 书桌上一个水壶，五斗柜上一把梳子、一瓶润肤露，窗台上一只恐龙
  P.waterBottle(desk, -0.45, 0.75, 0.15);
  P.hairbrush(dr, -0.42, 0.9, 0.14, 0.5);
  P.pumpBottle(dr, 0.44, 0.9, -0.1, '#f6d6ad');
  P.dino(win, -0.2, 0.95, 0.08, 0.4, '#e76f51');
  // 撒一地：玩具箱和书架前、地毯上、书桌边、床边
  scatter(ctx.group, { x0: 0.25, x1: 2.0, z0: 1.25, z1: 1.95, n: 18, seed: 3, makers: TOYS, floorAt: ctx.floorAt, avoid: [[1.95, 1.72, 0.18], [0.25, 1.75, 0.15], [1.72, 2.12, 0.2]] });
  scatter(ctx.group, { x0: -0.7, x1: 1.0, z0: -0.15, z1: 1.35, n: 14, seed: 5, makers: TOYS, floorAt: ctx.floorAt, avoid: [[0.25, -0.5, 0.45], [0.6, 1.0, 0.35], [-0.35, 1.0, 0.18], [-0.12, 1.2, 0.18], [0.95, 0.2, 0.1], [-0.72, -0.12, 0.38]] });
  scatter(ctx.group, { x0: -2.3, x1: -1.45, z0: 0.75, z1: 2.0, n: 10, seed: 7, makers: PAPERS, floorAt: ctx.floorAt, avoid: [[-2.25, 1.15, 0.3], [-1.8, 1.5, 0.2], [-1.65, 1.72, 0.2]] });
  scatter(ctx.group, { x0: -1.12, x1: -0.62, z0: -2.0, z1: -0.75, n: 6, seed: 9, makers: TOYS, floorAt: ctx.floorAt, avoid: [[-1.02, -0.92, 0.16], [-0.86, -1.08, 0.16]] });
  tumble(ctx.group, 0.95, 1.55, 0.4, 1, ctx.floorAt(0.95, 1.55));
  tumble(ctx.group, -0.35, 0.55, -0.7, 4, ctx.floorAt(-0.35, 0.55));
  P.openBook(ctx.group, -1.7, 0.004, 1.6, 0.3, '#e9c46a');
  const sideCar = P.toyCar(ctx.group, 1.12, 0, 0.62, 0.8, '#e63946');
  sideCar.rotation.x = Math.PI / 2;
  groundOn(sideCar, 0);
  // 床上再扔一件 T 恤
  duvetG.userData.act.ride.push(P.flatCloth(bed, 0.36, 0.652, 0.8, 0.5, '#ffd6a5', 'shirt', 17, 0.7));
  // 墙上：海报（点一下会歪）、挂钩上的外套和围巾、门边的灯开关
  P.poster(ctx.group, W / 2, 1.55, 1.25, -Math.PI / 2, 'space');
  P.poster(ctx.group, -W / 2, 1.55, -1.5, Math.PI / 2, 'abc', 0.42, 0.58);
  P.hookWith(ctx.group, 0.05, 1.55, D / 2, Math.PI, '#e07a5f', { w: 0.42, h: 0.7, seed: 3 });
  P.hookWith(ctx.group, 0.4, 1.55, D / 2, Math.PI, '#f2cc8f', { w: 0.2, h: 0.55, seed: 6 });
  P.wallSwitch(ctx.group, -1.78, 1.2, D / 2, Math.PI, (on) => ctx.ceilingLight(!on));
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
  ctx.camera = { pos: [0, 1.5, 0.25], yaw: 0.2, pitch: -0.28 };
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
  const tap = group(v, 0, 0.87, -0.19);
  tube(tap, [[0, 0, 0], [0, 0.16, 0], [0, 0.22, 0.05], [0, 0.2, 0.13]], 0.012, chrome, 0, 0, 0);
  cyl(tap, 0.026, 0.028, 0.02, chrome, 0, 0.01, 0, 20);
  const tapHandle = box(tap, 0.012, 0.012, 0.06, chrome, 0.05, 0.12, 0, 0.005);
  faucetUse(tap, tapHandle, P.waterStream(tap, 0, 0.19, 0.135, 0.17));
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
  decoy(tcup, '这是牙刷，不是铅笔', 'rattle');
  const soap = group(v, -0.35, 0.87, -0.1);
  box(soap, 0.09, 0.03, 0.06, M('ceramic', '#cdeec4', { roughness: 0.35 }), 0, 0.015, 0, 0.012);
  takeable(soap);

  // 镜柜：在洗手台上方
  const m = furniture(ctx, 'mirror', '镜柜', -0.6, -D / 2 + 0.08, 0, [0.6, 0.9]);
  m.position.y = 1.15;
  const mBody = M('paint', '#fbfaf7');
  const mc = carcass(m, 0.7, 0.6, 0.16, mBody, { plinth: 0, t: 0.02 });
  box(m, mc.inW, 0.015, 0.14, M('glass', '#e8f4f8', { opacity: 0.5 }), 0, 0.3, 0.005, 0.002);
  const md = door(m, 0.7, 0.6, -0.35, 0.3, mc.frontZ, 'left', mBody, false, 'mirrordoor');
  // 镜面单独一个材质：换房间后用 CubeCamera 拍一张房间的环境图贴上去，镜子里能照出卫生间
  const glassMirror = box(md, 0.64, 0.54, 0.004, new THREE.MeshPhysicalMaterial({ color: '#e6ecef', metalness: 1, roughness: 0.03 }), 0.35, 0, 0.024, 0.001);
  ctx.mirrors.push(glassMirror);
  const mcup = group(m, 0.15, mc.floorY, 0);
  lathe(mcup, [[0, 0], [0.036, 0], [0.04, 0.1], [0.036, 0.1], [0.033, 0.008], [0, 0.008]], M('glass', '#bde0fe', { opacity: 0.45 }), 0, 0, 0, 28);
  box(mcup, 0.012, 0.16, 0.03, M('plastic', '#f78fab'), -0.015, 0.1, 0, 0.004).rotation.z = 0.2;
  decoy(mcup, '杯子里有一把梳子', 'glassrattle');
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
  box(tub, 1.44, 0.01, 0.48, M('water', '#9fd6ee', { opacity: 0.3 }), 0, 0.36, 0.03, 0).castShadow = false;
  const duck = group(tub, 0.35, 0.36, 0.05, 0.6);
  const duckMat = M('rubber', '#ffd21a');
  ball(duck, 1, duckMat, 0, 0.035, 0).scale.set(0.07, 0.045, 0.05);
  ball(duck, 0.034, duckMat, 0.045, 0.095, 0);
  ball(duck, 1, duckMat, -0.06, 0.06, 0).scale.set(0.02, 0.025, 0.02);
  cyl(duck, 0, 0.015, 0.03, M('rubber', '#f7801f'), 0.09, 0.093, 0, 12).rotation.z = -Math.PI / 2;
  ball(duck, 0.006, M('plastic', '#111111'), 0.07, 0.108, 0.02);
  ball(duck, 0.006, M('plastic', '#111111'), 0.07, 0.108, -0.02);
  decoy(duck, '嘎嘎！我是小黄鸭', 'squeak');
  bottle(tub, -0.24, 0.55, -0.32, 0.2, '#f08cbd').rotation.y = 0.5;
  bottle(tub, -0.15, 0.55, -0.27, 0.16, '#93cdee').rotation.y = -0.4;
  folded(tub, M('terry', '#f8efb6'), 0.25, 0.55, -0.31, 0, 0.3, 0.035, 0.12);
  spot(ctx, 'tub-rim', 'tub', tub, [0.25, 0.55 + PR, -0.31], [0, 0, 0]);
  // 浴帘挂在浴缸里面，下摆在缸沿以内、水面以上
  cyl(tub, 0.012, 0.012, 1.52, chrome, 0, 2.0, 0.25, 12).rotation.z = Math.PI / 2;
  const curtain = group(tub, 0, 1.24, 0.25);
  mesh(pleatGeo(1.5, 1.5, 10, 0.025), M('fabric', '#9fd9d6', { side: THREE.DoubleSide }), curtain, 0, 0, 0);
  box(curtain, 1.5, 0.05, 0.012, M('fabric', '#86c6c2'), 0, -0.73, 0, 0.004);
  for (let i = 0; i < 11; i++) mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 14), chrome, curtain, -0.7 + i * 0.14, 0.76, 0).castShadow = false;
  toggle(curtain, { move: [-0.6, 0, 0], scale: [0.25, 1, 2.5], sound: 'showercurtain', dur: 0.5 });

  // 马桶：靠左墙
  const toilet = furniture(ctx, 'toilet', '马桶', -W / 2 + 0.35, -1.2, Math.PI / 2);
  box(toilet, 0.42, 0.4, 0.18, ceramic, 0, 0.62, -0.26, 0.04);
  box(toilet, 0.44, 0.04, 0.2, ceramic, 0, 0.84, -0.26, 0.015);
  const flushBtn = cyl(toilet, 0.025, 0.025, 0.01, chrome, 0, 0.865, -0.26, 20);
  use(flushBtn, 'flush', (on, fx) => {
    fx.effect(0.3, (k) => {
      flushBtn.position.y = 0.865 - Math.sin(k * Math.PI) * 0.004;
    });
    fx.toast('哗——冲水了');
    flushBtn.userData.act.on = false;
  });
  // 马桶：外轮廓是底座外扩、腰部收窄、上面碗口外翻；内壁是往下收的碗
  lathe(toilet, [[0, 0.001], [0.13, 0.001], [0.135, 0.02], [0.11, 0.08], [0.105, 0.14], [0.15, 0.24], [0.185, 0.33], [0.195, 0.38], [0.19, 0.395], [0.165, 0.395], [0.15, 0.33], [0.1, 0.22], [0.05, 0.17], [0, 0.16]], ceramic, 0, 0, -0.01, 48).scale.set(1, 1, 1.22);
  const seat = mesh(new THREE.TorusGeometry(0.165, 0.024, 14, 48), ceramic, toilet, 0, 0.41, -0.01);
  seat.rotation.x = Math.PI / 2;
  seat.scale.set(1, 1.22, 0.55);
  box(toilet, 0.1, 0.02, 0.06, chrome, 0, 0.405, -0.2, 0.008);
  const tl = group(toilet, 0, 0.425, -0.18);
  cyl(tl, 0.19, 0.19, 0.022, ceramic, 0, 0.011, 0.2, 48).scale.set(1, 1, 1.18);
  toggle(tl, { rot: [-1.4, 0, 0], sound: 'toiletlid' });
  const holder = group(ctx.group, -W / 2, 0.75, -0.6, Math.PI / 2);
  box(holder, 0.02, 0.02, 0.08, chrome, 0, 0.06, 0.04, 0.006);
  const roll = lathe(holder, [[0.02, -0.05], [0.055, -0.05], [0.055, 0.05], [0.02, 0.05]], M('paper', '#fbfbf8'), 0, 0, 0.08, 28);
  roll.rotation.z = Math.PI / 2;
  use(roll, 'paperroll', (on, fx) => {
    const r0 = roll.rotation.x;
    fx.effect(0.5, (k) => {
      roll.rotation.x = r0 + k * 4;
    });
    roll.userData.act.on = false;
  });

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
  toggle(blid, { rot: [-1.5, 0, 0], sound: 'wicker' });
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
  // 毛巾翻过杆子，前后两片垂下来，前面长后面短
  const towel = P.drapedTowel(rack, 0, 0.012, 0.06, 0, '#f48fab', { w: 0.5, front: 0.5, back: 0.32, r: 0.012, halfW: 0.012, seed: 3 });
  towel.userData.pileAt = new THREE.Vector3(-W / 2 + 0.7, 0, 1.6);
  P.bathMat(ctx.group, 1.05, -1.15, 0, '#f4b6cc');

  // ---------- 随手放的东西 ----------
  // 洗手台上：洗手液、牙膏、梳子
  P.pumpBottle(v, 0.42, 0.87, 0.1);
  P.toothpaste(v, 0.22, 0.87, 0.2, 0.3);
  P.hairbrush(v, -0.33, 0.87, 0.17, -0.4);
  // 浴缸：缸沿上的海绵，水里的小船和小鱼，还有一个水龙头
  P.sponge(tub, 0.58, 0.55, -0.3, 0.2);
  P.toyBoat(tub, -0.35, 0.365, 0.05, 0.4);
  P.bathFish(tub, 0.05, 0.365, 0.14, -0.7);
  P.bathFish(tub, -0.1, 0.365, -0.05, 2.0, '#6cc3f0');
  const ttap = group(tub, -0.55, 0.55, -0.31);
  tube(ttap, [[0, 0, 0], [0, 0.12, 0], [0, 0.15, 0.04], [0, 0.13, 0.1]], 0.014, chrome, 0, 0, 0);
  cyl(ttap, 0.03, 0.03, 0.02, chrome, 0, 0.01, 0, 20);
  const ttHandle = box(ttap, 0.014, 0.014, 0.07, chrome, 0.06, 0.09, 0, 0.005);
  faucetUse(ttap, ttHandle, P.waterStream(ttap, 0, 0.12, 0.105, 0.31));
  // 马桶水箱上：备用卷纸、空气清新剂；旁边是马桶刷和皮搋子
  const spare = group(toilet, 0.14, 0.86, -0.27);
  lathe(spare, [[0.02, 0], [0.055, 0], [0.055, 0.1], [0.02, 0.1]], M('paper', '#fbfbf8'), 0, 0, 0, 28);
  takeable(spare, [Math.PI / 2, 0], 'paper');
  P.sprayCan(toilet, -0.14, 0.86, -0.27);
  P.toiletBrush(toilet, 0.33, -0.15);
  P.plunger(toilet, -0.32, -0.22, 0.4);

  // 垃圾桶：踩一下盖子掀开，里面是纸巾团
  const bn = furniture(ctx, 'bin', '垃圾桶', 0.28, -1.76, 0, [0.1, 0.5]);
  const steel = M('chrome', '#c7ccd1', { roughness: 0.32 });
  lathe(bn, [[0, 0], [0.15, 0], [0.16, 0.33], [0.155, 0.33], [0.145, 0.01], [0, 0.01]], steel, 0, 0, 0, 36);
  box(bn, 0.09, 0.014, 0.06, M('plastic', '#33373b'), 0, 0.014, 0.17, 0.005);
  cyl(bn, 0.146, 0.146, 0.2, M('paper', '#f4f2ee'), 0, 0.205, 0, 24);
  [[-0.06, -0.05], [0.07, 0.06], [-0.05, 0.08], [0.08, -0.06], [0.0, -0.09]].forEach(([px, pz]) => P.paperBall(bn, px, 0.27, pz, 1.1));
  const bnLid = group(bn, 0, 0.332, -0.16);
  lathe(bnLid, [[0, 0.03], [0.1, 0.025], [0.155, 0.008], [0.165, 0], [0, 0]], steel, 0, 0, 0.16, 36);
  toggle(bnLid, { rot: [-1.25, 0, 0], sound: 'binlid' });
  spot(ctx, 'bin', 'bin', bn, [0, 0.306 + PR, 0], [0, 0.5, 0]);

  // 地上：一团毛巾（下面能藏铅笔）、脏衣篮旁边的睡衣和袜子、体重秤、小板凳、拖鞋、杂志、小桶
  const ft = furniture(ctx, 'towel', '地上那团毛巾', 0.95, -0.35, 0.6, [0.2, 0.5]);
  ft.userData.at = '地上的浴巾下面';
  P.towelDrop(ft, 0, 0, 0, '#9fd4ea', 7);
  spot(ctx, 'floor-towel', 'towel', ft, [0, PR, -0.08], [0, 0, 0]);
  P.flatCloth(ctx.group, -1.42, 0, 1.08, 0.8, '#e9a3b5', 'shirt', 11, 0.85);
  P.flatCloth(ctx.group, 0.7, 0, 0.75, -0.6, '#cdb4db', 'pants', 12, 0.8);
  P.sock(ctx.group, -1.2, 0, 0.72, 2.4, '#f6f6f6', '#5aa9e6');
  P.bathScale(ctx.group, 0.42, -0.98, 0.2);
  const stool = P.stepStool(ctx.group, -1.12, -0.42, 0.6);
  P.hairdryer(stool, 0.02, 0.245, 0, 0.3);
  P.slipper(ctx.group, -0.55, 1.55, 0.3, '#8ecae6');
  P.slipper(ctx.group, -0.38, 1.66, -0.15, '#8ecae6');
  P.magazine(ctx.group, -1.62, 0, 1.5, 0.5, '#f28b82');
  P.magazine(ctx.group, -1.55, 0.008, 1.55, 0.2, '#81b29a');
  const bkt = P.bucket(ctx.group, 0.42, 1.42);
  P.bathFish(bkt, 0.0, 0.12, 0.0, 0.5, '#ffd166');
  P.tissueBox(sh, -0.15, 1.4, 0.02, 0.1);
  // 浴缸前沿：一排小鸭子、搭着的毛巾；墙上贴着泡沫字母；地上几滩水
  [-0.42, -0.3, -0.18].forEach((dx, i) => P.duck(tub, dx, 0.55, 0.34, 0.3 - i * 0.4, 0.55));
  P.drapedTowel(tub, 0.35, 0.55, 0.345, 0, '#f6bd60', { w: 0.42, front: 0.3, back: 0.12, r: 0.03, halfW: 0.047, seed: 6 });
  const fallen = bottle(tub, 0.02, 0.55, -0.3, 0.17, '#b8e0d2');
  fallen.rotation.set(0, 0.3, Math.PI / 2);
  groundOn(fallen, 0.55);
  [['A', '#e63946', -0.6, 0.78, 0.1], ['B', '#2a9d8f', -0.48, 0.8, -0.08], ['C', '#f4a300', -0.36, 0.76, 0.15], ['D', '#457b9d', -0.22, 0.82, -0.05], ['小', '#8e44ad', 0.0, 0.72, 0.12], ['鱼', '#ff6fa3', 0.12, 0.79, -0.1]].forEach(([ch, c, lx, ly, t]) => P.foamLetter(tub, lx, ly, -0.375, 0, ch, c, t));
  P.puddle(ctx.group, 1.28, -0.72, 0.12, 1);
  P.puddle(ctx.group, 1.05, -0.58, 0.07, 2);
  P.puddle(ctx.group, 0.62, -1.3, 0.09, 3);
  // 洗手台上再加一瓶润肤露；脏衣篮的盖子下面露出一只袖子
  bottle(v, -0.45, 0.87, -0.2, 0.15, '#f6d6ad');
  P.drapedTowel(bk, 0, 0.552, 0.2605, 0, '#2f7fb0', { w: 0.12, front: 0.26, back: 0.04, r: 0.012, halfW: 0.013, kind: 'fabric', seed: 9 });
  // 马桶上方的小搁板：几瓶东西和一盆草
  const tsh = P.wallShelf(ctx.group, -W / 2, 1.35, -1.2, Math.PI / 2, 0.55);
  bottle(tsh, -0.15, 0.011, 0.09, 0.14, '#cdb4db');
  bottle(tsh, -0.04, 0.011, 0.09, 0.11, '#ffc8dd');
  plant(tsh, 0.15, 0.011, 0.09, 0.8);
  // 地上散着洗澡玩具和衣服
  const BATH = [
    (p, x, z, ry, r) => P.bathFish(p, x, 0, z, ry, pickColor(r)),
    (p, x, z, ry) => P.duck(p, x, 0, z, ry, 0.7),
      (p, x, z, ry, r) => P.bouncyBall(p, x, z, pickColor(r)),
    (p, x, z, ry, r) => P.sock(p, x, 0, z, ry, '#f6f6f6', pickColor(r)),
  ];
  scatter(ctx.group, { x0: 0.45, x1: 1.35, z0: 0.0, z1: 1.2, n: 11, seed: 11, makers: BATH, avoid: [[0.42, 1.42, 0.16], [0.95, -0.35, 0.36], [0.7, 0.75, 0.4]] });
  scatter(ctx.group, { x0: -1.0, x1: 0.2, z0: 0.5, z1: 1.5, n: 10, seed: 13, makers: BATH, avoid: [[-0.55, 1.55, 0.16], [-0.38, 1.66, 0.16], [-0.9, 1.25, 0.25]] });
  scatter(ctx.group, { x0: -0.08, x1: 0.3, z0: -1.4, z1: -0.75, n: 4, seed: 15, makers: BATH, avoid: [[0.42, -0.98, 0.22]] });
  P.potty(ctx.group, -1.36, -1.58, 0.5);
  P.clothHeap(ctx.group, -0.9, 1.25, 0.3, '#bde0fe', { w: 0.4, d: 0.32, h: 0.07, kind: 'terry', seed: 19 });
  // 洗手台上倒扣的漱口杯，地上马桶旁一摞绘本，洗手台边卷着的湿毛巾
  P.rinseCup(v, -0.2, 0.87, -0.18);
  P.bookStack(ctx.group, -1.5, 0, -0.72, 0.4, ['#f4a261', '#2a9d8f', '#e76f51']);
  P.rolledTowel(sh, 0.15, 0.4625 + 0.16, 0.0, 0.2, '#ffd6a5');
  // 洗手台：挤开盖的牙膏（盖子滚在一边）、两根皮筋、搭在台沿的小毛巾
  const tp2 = P.toothpaste(v, -0.08, 0.87, 0.21, 2.6);
  tp2.rotation.z = 0.05;
  cyl(v, 0.01, 0.011, 0.018, M('plastic', '#e63946'), 0.05, 0.876, 0.24, 12).rotation.z = Math.PI / 2;
  for (const [hx, hz, c] of [[0.12, 0.25, '#ff6fa3'], [0.16, 0.22, '#3a86ff']]) {
    const hr = mesh(new THREE.TorusGeometry(0.014, 0.003, 6, 16), M('rubber', c), v, hx, 0.873, hz);
    hr.rotation.x = Math.PI / 2;
    takeable(hr, [Math.PI / 2, 0], 'rubber');
  }
  P.drapedTowel(v, -0.36, 0.87, 0.215, 0, '#bde0fe', { w: 0.24, front: 0.22, back: 0, r: 0.025, halfW: 0.075, seed: 12 });
  // 洗手台和缸沿再挤几瓶
  bottle(v, 0.47, 0.87, -0.12, 0.13, '#ffafcc');
  bottle(tub, -0.37, 0.55, -0.3, 0.22, '#a2d2ff');
  bottle(tub, 0.42, 0.55, -0.3, 0.12, '#ffd6a5');
  // 镜头正前方一米内的地上：卷着的湿毛巾、一只小鸭、一只袜子、掉在地上的牙刷
  P.rolledTowel(ctx.group, 0.12, 0, -1.22, 0.7, '#ffcad4');
  P.duck(ctx.group, -0.04, 0, -1.32, 2.2, 0.7);
  P.sock(ctx.group, -1.22, 0, -1.12, -0.9, '#ffffff', '#ff8fab');
  const brush = group(ctx.group, -1.3, 0.006, -0.92, 0.4);
  cyl(brush, 0.006, 0.006, 0.17, M('plastic', '#4cc9f0'), 0, 0, 0, 10).rotation.z = Math.PI / 2;
  box(brush, 0.03, 0.012, 0.014, M('fabric', '#ffffff'), 0.075, 0.008, 0, 0.003);
  takeable(brush, [0, 0], 'plastic');
  // 墙上：浴袍、小毛巾、灯开关
  P.hookWith(ctx.group, 0.2, 1.65, D / 2, Math.PI, '#f7c6d0', { w: 0.5, h: 0.95, kind: 'terry', seed: 4 });
  P.hookWith(ctx.group, -0.22, 1.5, D / 2, Math.PI, '#ffd166', { w: 0.24, h: 0.45, kind: 'terry', seed: 8 });
  P.wallSwitch(ctx.group, -0.62, 1.2, D / 2, Math.PI, (on) => ctx.ceilingLight(!on));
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
    box3.makeEmpty();
    f.traverse((o) => {
      if (!o.isMesh) return;
      for (let p = o; p && p !== f; p = p.parent) if (p.userData.act && p.userData.act.type === 'take') return;
      box3.expandByObject(o);
    });
    if (box3.isEmpty()) continue;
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

// 地上的小东西底下也垫一块小的接触阴影，挂在物体自己身上；被拿起来时藏掉
let CONTACT_SMALL;
function smallContacts(ctx) {
  CONTACT_SMALL ??= new THREE.MeshBasicMaterial({ map: CONTACT.map, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const b = new THREE.Box3();
  const size = new THREE.Vector3();
  for (const o of [...ctx.group.children]) {
    const a = o.userData.act;
    if (!a || a.type !== 'take' || Math.abs(o.rotation.x) > 0.01 || Math.abs(o.rotation.z) > 0.01) continue;
    o.updateWorldMatrix(true, true);
    b.setFromObject(o);
    b.getSize(size);
    if (size.x > 0.7 || size.z > 0.7 || size.y > 0.5) continue;
    const s = Math.max(size.x, size.z) * 1.35 + 0.03;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), CONTACT_SMALL);
    m.rotation.x = -Math.PI / 2;
    m.position.y = b.min.y - o.position.y + 0.0015;
    m.renderOrder = 1;
    m.userData.contact = true;
    m.raycast = () => {};
    o.add(m);
  }
}

export function buildRoom(key) {
  const ctx = { group: new THREE.Group(), spots: [], furniture: {}, camera: null, mirrors: [] };
  BUILDERS[key](ctx);
  contactShadows(ctx);
  smallContacts(ctx);
  // 很小的东西不投影：几百个小玩具的影子看不出来，却要多画好几遍
  ctx.group.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    if (o.geometry.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z) < 0.03) o.castShadow = false;
  });
  return ctx;
}
