// 找一找：房间里随手放的小东西。地上的衣服、袜子、积木、纸团，桌上的画和蜡笔，卫生间的瓶瓶罐罐。
// 几乎都能点：拿起来（takeable）、开关（toggle）、按一下用（use）或者摇一摇（decoy）。
// 每个函数第一个参数是挂在哪个物体下，位置是在它坐标里的位置；返回物体自己的组。
import * as THREE from '../maze-3d/vendor/three.module.js';
import { M } from './materials.js';
import { mesh, box, cyl, ball, lathe, tube, group, toggle, takeable, decoy, use, still } from './parts.js';

// 固定种子的随机数，房间每次搭出来都一样
function rng(seed) {
  let a = seed * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 软物体的形状 ----------

// 地上一团衣服或毛巾：轮廓不规则，中间鼓几个包，表面有一圈圈褶
export function heapGeo(w, d, h, seed = 1) {
  const r = rng(seed);
  const g = new THREE.PlaneGeometry(2, 2, 34, 34);
  g.rotateX(-Math.PI / 2);
  const bumps = Array.from({ length: 6 }, () => ({ x: r() * 1.1 - 0.55, z: r() * 1.1 - 0.55, s: 0.25 + r() * 0.3, a: 0.5 + r() * 0.5 }));
  const ph = [r() * 6, r() * 6, r() * 6];
  const p = g.attributes.position;
  const ys = [];
  let maxB = 0;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i);
    const v = p.getZ(i);
    // 方格映射成圆盘，轮廓才不是方的
    const x = u * Math.sqrt(1 - (v * v) / 2);
    const z = v * Math.sqrt(1 - (u * u) / 2);
    let b = 0;
    for (const k of bumps) b += k.a * Math.exp(-((x - k.x) ** 2 + (z - k.z) ** 2) / (k.s * k.s));
    maxB = Math.max(maxB, b);
    ys.push([x, z, b]);
  }
  for (let i = 0; i < p.count; i++) {
    const [x, z, b] = ys[i];
    const th = Math.atan2(z, x);
    const rr = Math.min(1, Math.hypot(x, z));
    const edge = 1 + 0.17 * Math.sin(3 * th + ph[0]) + 0.08 * Math.sin(5 * th + ph[1]);
    const fall = Math.max(0, 1 - rr * rr) ** 0.6;
    const fold = 0.13 * Math.sin(th * 6 + rr * 8 + ph[2]) * (1 - rr);
    // 几道有方向的大褶，加细碎的皱
    const crease = 0.1 * Math.abs(Math.sin(x * 4.3 + z * 2.1 + ph[0])) + 0.05 * Math.sin(x * 13 - z * 11 + ph[1]) + 0.025 * Math.sin(x * 31 + z * 27);
    p.setXYZ(i, (x * edge * w) / 2, h * fall * (0.4 + 0.5 * (b / maxB) + fold + crease) + 0.002, (z * edge * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}

// 搭在边上的布：截面是圆角矩形（半宽 halfW、圆角 r），布贴着上面和两侧垂下去，下摆有褶。
// 原点在被搭的那条边的顶面中心，布比边多出 4mm，不会和边穿插
export function drapeGeo(w, front, back, r = 0.02, seed = 1, halfW = r) {
  const R = rng(seed);
  const ph = R() * 6;
  const t = 0.004;
  const hw = halfW + t;
  const rr = Math.min(r + t, hw);
  const flat = hw - rr;
  const arc = (Math.PI / 2) * rr;
  const u1 = front;
  const u2 = u1 + arc;
  const u3 = u2 + 2 * flat;
  const u4 = u3 + arc;
  const len = u4 + back;
  const top = t - rr;
  const g = new THREE.PlaneGeometry(w, len, 18, 56);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const u = len / 2 - p.getY(i);
    let y;
    let z;
    if (u < u1) {
      z = hw;
      y = top - (u1 - u);
    } else if (u < u2) {
      const a = (u - u1) / rr;
      z = hw - rr + rr * Math.cos(a);
      y = top + rr * Math.sin(a);
    } else if (u < u3) {
      z = hw - rr - (u - u2);
      y = t;
    } else if (u < u4) {
      const a = (u - u3) / rr;
      z = -(hw - rr) - rr * Math.sin(a);
      y = top + rr * Math.cos(a);
    } else {
      z = -hw;
      y = top - (u - u4);
    }
    const hang = Math.max(0, top - y);
    if (hang > 0) z += Math.sign(z) * (0.012 * (0.5 + 0.5 * Math.sin(x * 28 + ph + hang * 4)) * Math.min(1, hang * 5) + hang * 0.05);
    p.setXYZ(i, x * (1 + hang * 0.2), y, z);
  }
  g.computeVertexNormals();
  return g;
}

// 挂在钩子上的衣服、浴袍：上面收拢，下面散开，竖褶越往下越深
export function hangGeo(w, h, seed = 1) {
  const R = rng(seed);
  const ph = R() * 6;
  const g = new THREE.PlaneGeometry(1, h, 20, 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i);
    const t = Math.max(0, (h / 2 - p.getY(i)) / h); // 0 顶 1 底
    const width = w * (0.25 + 0.75 * Math.sqrt(t));
    const x = u * width;
    const z = 0.03 * t * Math.sin(u * 14 + ph) + 0.05 * t * (1 - 4 * u * u) + 0.01;
    p.setXYZ(i, x, p.getY(i) - h / 2, z);
  }
  g.computeVertexNormals();
  return g;
}

// 平摊在地上的衣服：先铺一张网格，轮廓外的点收到轮廓上，再加褶皱。shape 是轮廓点 [x, z]
const SHIRT_OUTLINE = [[-0.07, -0.3], [-0.19, -0.28], [-0.29, -0.16], [-0.23, -0.07], [-0.165, -0.13], [-0.17, 0.28], [0, 0.3], [0.17, 0.28], [0.165, -0.13], [0.23, -0.07], [0.29, -0.16], [0.19, -0.28], [0.07, -0.3], [0, -0.24]];
const PANTS_OUTLINE = [[-0.19, -0.42], [0.19, -0.42], [0.21, -0.3], [0.2, 0.42], [0.06, 0.42], [0.0, -0.1], [-0.06, 0.42], [-0.2, 0.42], [-0.21, -0.3]];
function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function nearestOnPoly(poly, x, z) {
  let best = [x, z];
  let bd = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    const dx = bx - ax;
    const dz = bz - az;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const px = ax + dx * k;
    const pz = az + dz * k;
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bd) {
      bd = d;
      best = [px, pz];
    }
  }
  return best;
}
// 最长边二分：反复把超过 thr 的最长边从中点切开（两边的三角形一起切），网格变得均匀，没有细长的三角形。
// 轮廓边已经按 1.2cm 取过点，不会被切，侧边不会裂缝
function refine(pts, tris, thr) {
  const key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
  const len = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  for (let pass = 0; pass < 40; pass++) {
    const edges = new Map();
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const kk = key(t[k], t[(k + 1) % 3]);
        if (!edges.has(kk)) edges.set(kk, []);
        edges.get(kk).push(i);
      }
    });
    const dead = new Set();
    const add = [];
    for (let i = 0; i < tris.length; i++) {
      if (dead.has(i)) continue;
      const t = tris[i];
      let best = -1;
      let bl = thr;
      for (let k = 0; k < 3; k++) {
        const l = len(t[k], t[(k + 1) % 3]);
        if (l > bl) {
          bl = l;
          best = k;
        }
      }
      if (best < 0) continue;
      const a = t[best];
      const b = t[(best + 1) % 3];
      const nbrs = edges.get(key(a, b));
      if (nbrs.some((j) => dead.has(j))) continue;
      const m = pts.length;
      pts.push(new THREE.Vector2((pts[a].x + pts[b].x) / 2, (pts[a].y + pts[b].y) / 2));
      for (const j of nbrs) {
        const tt = tris[j];
        dead.add(j);
        for (let k = 0; k < 3; k++) {
          const u = tt[k];
          const v = tt[(k + 1) % 3];
          if ((u === a && v === b) || (u === b && v === a)) {
            const c = tt[(k + 2) % 3];
            add.push([u, m, c], [m, v, c]);
          }
        }
      }
    }
    if (!dead.size) break;
    tris = tris.filter((_, i) => !dead.has(i)).concat(add);
  }
  return tris;
}

// 布片网格：轮廓先倒圆角、重新等距取点，里面撒一格格的点一起三角化（Earcut 支持单点"洞"当内部点），
// 再做上面、下面和一圈侧边，布有 6mm 厚，边上卷起一圈。opts.fold 把一部分翻过来叠在身上，opts.lump 鼓一个包（下面能藏东西）
const SOCK_OUTLINE = [[-0.12, -0.03], [0.02, -0.035], [0.06, -0.02], [0.085, 0.03], [0.1, 0.12], [0.05, 0.13], [0.035, 0.045], [0.0, 0.025], [-0.12, 0.025], [-0.135, 0.0]];
const TOWEL_OUTLINE = [[-0.25, -0.35], [0.25, -0.35], [0.26, 0.0], [0.25, 0.35], [-0.25, 0.35], [-0.26, 0.0]];
function smoothLoop(poly, iters = 2) {
  let pts = poly;
  for (let k = 0; k < iters; k++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % pts.length];
      out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    pts = out;
  }
  // 按 1.2cm 重新取点
  const res = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.012));
    for (let k = 0; k < n; k++) res.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return res;
}
export function clothSlabGeo(kind, seed = 1, s = 1, { fold = null, lump = null, thick = 0.006 } = {}) {
  const base = { pants: PANTS_OUTLINE, towel: TOWEL_OUTLINE, sock: SOCK_OUTLINE }[kind] || SHIRT_OUTLINE;
  const poly = smoothLoop(base.map(([x, z]) => [x * s, z * s]));
  const R = rng(seed);
  const ph = [R() * 6, R() * 6, R() * 6, R() * 6];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of poly) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
  const pts2 = [...contour];
  const nb = contour.length;
  const faces = refine(pts2, THREE.ShapeUtils.triangulateShape(contour, []), 0.015);
  const N = pts2.length;
  const top = new Float32Array(N * 3);
  const bot = new Float32Array(N * 3);
  const lumpAt = (x, z) => {
    if (!lump) return 0;
    const q = 1 - ((x - lump.x) / lump.rx) ** 2 - ((z - lump.z) / lump.rz) ** 2;
    return q > 0 ? lump.h * q ** 0.6 : 0;
  };
  for (let i = 0; i < N; i++) {
    let x = pts2[i].x;
    let z = pts2[i].y;
    const [nx, nz] = nearestOnPoly(poly, x, z);
    const d = i < nb ? 0 : Math.hypot(nx - x, nz - z);
    // 褶皱：细皱 + 几道顺着衣服方向的长褶 + 软鼓包
    const wr = 0.004 + 0.006 * Math.abs(Math.sin(x * 9 + z * 5 + ph[0])) + 0.003 * Math.sin(x * 23 - z * 17 + ph[1]);
    const ridge = kind === 'pants' ? 0.02 * Math.max(0, Math.sin(x * 22 + ph[2] + z * 4)) ** 2 + 0.012 * Math.max(0, Math.sin(z * 14 + x * 3 + ph[3])) ** 2 : 0.01 * Math.max(0, Math.sin(x * 11 + z * 13 + ph[2])) ** 2;
    const bump = 0.022 * Math.max(0, Math.sin(x * 7 + ph[1]) * Math.sin(z * 6 + ph[3])) ** 2;
    const f = Math.min(1, d / (kind === 'sock' ? 0.015 : 0.04));
    const amp = kind === 'sock' ? 0.35 : 1;
    let y = thick + (wr + ridge + bump) * amp * f * f * (3 - 2 * f);
    // 边上卷一圈：最外 1cm 稍微鼓起来
    y += 0.003 * Math.exp(-(((d - 0.005) / 0.005) ** 2));
    let yb = 0.0015;
    // 裤子右腿往外撇
    if (kind === 'pants' && x > 0.02 * s && z > -0.1 * s) {
      const a = 0.4 * Math.min(1, (z + 0.1 * s) / (0.25 * s));
      const dz = z + 0.1 * s;
      const dx = x - 0.02 * s;
      [x, z] = [0.02 * s + dx * Math.cos(a) + dz * Math.sin(a), -dx * Math.sin(a) + dz * Math.cos(a) - 0.1 * s];
    }
    // 翻折：越过折线的部分绕一个小圆弧翻回来，叠在上面
    if (fold) {
      const u = fold.axis === 'x' ? x : z;
      const over = fold.dir * (u - fold.at);
      if (over > 0) {
        const r = thick * 1.5;
        let nu;
        let lift;
        if (over < Math.PI * r) {
          const th = over / r;
          nu = fold.at + fold.dir * r * Math.sin(th);
          lift = r - r * Math.cos(th);
        } else {
          nu = fold.at - fold.dir * (over - Math.PI * r);
          lift = 2 * r;
        }
        if (fold.axis === 'x') x = nu;
        else z = nu;
        // 翻过来的那层整体抬高一个布厚，底面和下面那层之间留 2mm，不会闪
        y = y + lift + thick * 1.3;
        yb = y - thick * 0.7;
      }
    }
    const l = lumpAt(x, z);
    y += l;
    if (l > 0) yb += l * 0.85;
    yb = Math.max(0.0015, Math.min(yb, y - thick * 0.7));
    top.set([x, y, z], i * 3);
    bot.set([x, yb, z], i * 3);
  }
  const pos = new Float32Array(N * 6);
  pos.set(top, 0);
  pos.set(bot, N * 3);
  const idx = [];
  for (const [a, b, c] of faces) {
    // Earcut 给的是 xz 平面里的顺序，要保证上面朝 +y
    const ax = pts2[a].x;
    const az = pts2[a].y;
    const cross = (pts2[b].x - ax) * (pts2[c].y - az) - (pts2[b].y - az) * (pts2[c].x - ax);
    if (cross < 0) idx.push(a, b, c, N + a, N + c, N + b);
    else idx.push(a, c, b, N + a, N + b, N + c);
  }
  // 侧边：轮廓一圈上下连起来
  let area = 0;
  for (let i = 0; i < nb; i++) {
    const j = (i + 1) % nb;
    area += pts2[i].x * pts2[j].y - pts2[j].x * pts2[i].y;
  }
  for (let i = 0; i < nb; i++) {
    const j = (i + 1) % nb;
    if (area > 0) idx.push(i, N + i, j, j, N + i, N + j);
    else idx.push(i, j, N + i, j, N + j, N + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const soft = (color, kind = 'fabric') => M(kind, color, { side: THREE.DoubleSide });

// ---------- 衣服鞋袜 ----------

// 地上一团衣服。返回的组可以拿走
export function clothHeap(parent, x, z, ry, color, { w = 0.5, d = 0.42, h = 0.12, kind = 'fabric', seed = 1, sleeve = true } = {}) {
  const g = group(parent, x, 0, z, ry);
  mesh(heapGeo(w, d, h, seed), soft(color, kind), g, 0, 0, 0);
  // 上面再压一层小一点的，像揉成一团的两层布
  const top = mesh(heapGeo(w * 0.6, d * 0.55, h * 0.45, seed + 3), soft(color, kind), g, w * 0.08, h * 0.55, -d * 0.05);
  top.rotation.y = 0.7;
  // 卫衣的袖子露在外面
  if (kind === 'fabric' && sleeve) {
    const R = rng(seed + 7);
    const a = R() * Math.PI * 2;
    const sl = tube(g, [[Math.cos(a) * w * 0.3, 0.03, Math.sin(a) * d * 0.3], [Math.cos(a + 0.4) * w * 0.55, 0.018, Math.sin(a + 0.4) * d * 0.55], [Math.cos(a + 0.2) * w * 0.75, 0.014, Math.sin(a + 0.2) * d * 0.72]], 0.035, soft(color), 0, 0, 0);
    sl.scale.y = 0.45;
  }
  return takeable(g, [0, 0], 'cloth');
}

// 地上一件揉起来的卫衣：摊开的袖子 + 中间一团 + 帽兜。中间那团够高，下面能藏铅笔
export function hoodieHeap(parent, x, z, ry, color, seed = 4) {
  const g = group(parent, x, 0, z, ry);
  mesh(clothSlabGeo('shirt', seed, 1.15), M('fabric', color), g, 0, 0, 0).castShadow = false;
  const lump = mesh(heapGeo(0.48, 0.32, 0.1, seed + 1), soft(color), g, 0, 0, 0.04);
  lump.rotation.y = 0.15;
  // 帽兜：压扁的一团，搭在领口上
  const hood = mesh(heapGeo(0.2, 0.16, 0.045, seed + 9), soft(color), g, 0, 0.004, -0.36);
  hood.rotation.y = 0.2;
  box(g, 0.012, 0.004, 0.12, M('fabric', '#f4f1ea'), 0.04, 0.03, -0.2, 0.002).rotation.y = 0.3;
  return takeable(g, [0, 0], 'cloth');
}

// 平摊在地上的 T 恤或裤子
export function flatCloth(parent, x, y, z, ry, color, kind = 'shirt', seed = 1, s = 1) {
  const g = group(parent, x, y, z, ry);
  const fold = kind === 'shirt' && seed % 2 ? { axis: 'x', at: -0.17 * s, dir: -1 } : null;
  mesh(clothSlabGeo(kind, seed, s, { fold }), M('fabric', color), g, 0, 0, 0).castShadow = false;
  if (kind === 'pants') {
    // 裤腰：皱一点的软腰带，和裤子同色
    const pts = [];
    for (let i = 0; i <= 8; i++) pts.push([(-0.19 + i * 0.0475) * s, 0.009 + 0.003 * Math.sin(i * 2.1), (-0.405 + 0.006 * Math.sin(i * 1.7)) * s]);
    tube(g, pts, 0.011, soft(color), 0, 0, 0).scale.y = 0.7;
  }
  else mesh(new THREE.TorusGeometry(0.07 * s, 0.008, 6, 24, Math.PI), soft('#ffffff'), g, 0, 0.006, -0.3 * s).rotation.x = -Math.PI / 2;
  return takeable(g, [0, 0], 'cloth');
}

// 袜子：压扁的 L 形布片（脚掌 + 脚跟拐弯 + 袜筒），袜口一圈罗纹
export function sock(parent, x, y, z, ry, color, stripe = '#ffffff') {
  const g = group(parent, x, y, z, ry);
  const seed = Math.round((x * 31 + z * 17) * 100) & 1023;
  mesh(clothSlabGeo('sock', seed, 1, { thick: 0.01, lump: { x: 0.06, z: 0.0, rx: 0.035, rz: 0.035, h: 0.006 } }), M('fabric', color), g, 0, 0, 0).castShadow = false;
  const rib = box(g, 0.054, 0.012, 0.016, M('fabric', stripe), 0.075, 0.008, 0.118, 0.005);
  rib.rotation.y = -0.25;
  return takeable(g, [0, 0], 'cloth');
}

export function slipper(parent, x, z, ry, color) {
  const g = group(parent, x, 0, z, ry);
  box(g, 0.1, 0.022, 0.25, M('rubber', '#e6ddd0'), 0, 0.011, 0, 0.01);
  box(g, 0.094, 0.01, 0.24, M('rug', color), 0, 0.026, 0, 0.004);
  // 脚背那一圈：半个圆筒拱在前半截
  const band = new THREE.CylinderGeometry(0.05, 0.05, 0.12, 18, 1, true, Math.PI / 2, Math.PI);
  band.rotateX(Math.PI / 2);
  mesh(band, M('rug', color, { side: THREE.DoubleSide }), g, 0, 0.026, 0.05).scale.set(1, 0.75, 1);
  return takeable(g, [0, 0], 'cloth');
}

export function sneaker(parent, x, z, ry, color = '#4a7bd0') {
  const g = group(parent, x, 0, z, ry);
  box(g, 0.095, 0.025, 0.25, M('rubber', '#f3f1ec'), 0, 0.0125, 0, 0.01);
  box(g, 0.085, 0.07, 0.15, M('fabric', color), 0, 0.06, -0.045, 0.025);
  const toe = ball(g, 1, M('fabric', color), 0, 0.03, 0.06);
  toe.scale.set(0.043, 0.034, 0.07);
  for (let i = 0; i < 4; i++) box(g, 0.05, 0.004, 0.006, M('fabric', '#ffffff'), 0, 0.083 - i * 0.006, i * 0.022, 0.002).rotation.x = -0.4;
  box(g, 0.03, 0.03, 0.004, M('rubber', '#f3f1ec'), 0.044, 0.05, -0.06, 0.002);
  return takeable(g, [0, 0], 'cloth');
}

// 搭在椅背上的卫衣
export function drapedHoodie(parent, x, y, z, ry, color, seed = 3) {
  const g = group(parent, x, y, z, ry);
  mesh(drapeGeo(0.47, 0.3, 0.36, 0.02, seed, 0.02), soft(color), g, 0, 0, 0);
  for (const sx of [-1, 1]) {
    const s = tube(g, [[sx * 0.23, -0.02, -0.05], [sx * 0.27, -0.2, -0.08], [sx * 0.25, -0.42, -0.06]], 0.04, soft(color), 0, 0, 0);
    s.scale.z = 0.5;
  }
  return takeable(g, [0, 0], 'cloth');
}

// 墙上的挂钩，挂一件衣服或浴袍
export function hookWith(parent, x, y, z, ry, color, { w = 0.42, h = 0.75, kind = 'fabric', seed = 2 } = {}) {
  const g = group(parent, x, y, z, ry);
  const metal = M('chrome', '#cfd3d6');
  box(g, 0.05, 0.08, 0.012, M('wood', '#c49a6c'), 0, 0, 0.006, 0.004);
  tube(g, [[0, 0, 0.01], [0, -0.005, 0.05], [0, 0.02, 0.07]], 0.006, metal, 0, 0, 0);
  const c = group(g, 0, 0.0, 0.05);
  const cloth = mesh(hangGeo(w, h, seed), soft(color, kind), c, 0, 0.005, 0);
  cloth.rotation.z = (seed % 2 ? 1 : -1) * 0.07;
  // 帽兜或者毛巾折过来的那一截，搭在钩子外面
  const hood = ball(c, 1, soft(color, kind), 0, -0.03, 0.03);
  hood.scale.set(w * 0.32, 0.07, 0.035);
  takeable(c, [-Math.PI / 2, 0], 'cloth');
  return g;
}

// ---------- 玩具 ----------

export function block(parent, x, y, z, ry, color, s = 0.05) {
  const g = group(parent, x, y + s / 2, z, ry);
  box(g, s, s, s, M('paint', color, { clearcoat: 0.7, roughness: 0.4 }), 0, 0, 0, 0.005);
  box(g, s * 0.6, s * 0.6, 0.002, M('paint', '#fbf6ea'), 0, 0, s / 2, 0.0008);
  box(g, s * 0.6, 0.002, s * 0.6, M('paint', '#fbf6ea'), 0, s / 2, 0, 0.0008);
  return takeable(g, [0, 0], 'wood');
}

export function bunny(parent, x, y, z, ry, color = '#efe6dc') {
  const g = group(parent, x, y, z, ry);
  const fur = M('rug', color);
  ball(g, 1, fur, 0, 0.065, 0).scale.set(0.07, 0.07, 0.06);
  ball(g, 0.05, fur, 0, 0.16, 0.01);
  for (const sx of [-1, 1]) {
    const e = ball(g, 1, fur, sx * 0.022, 0.24, 0);
    e.scale.set(0.016, 0.055, 0.01);
    e.rotation.z = -sx * 0.25;
    ball(g, 1, fur, sx * 0.045, 0.02, 0.04).scale.set(0.025, 0.02, 0.035);
  }
  ball(g, 0.006, M('plastic', '#1b1b1b'), -0.018, 0.17, 0.056);
  ball(g, 0.006, M('plastic', '#1b1b1b'), 0.018, 0.17, 0.056);
  ball(g, 0.007, M('rug', '#f3a6b6'), 0, 0.155, 0.06);
  return takeable(g, [-Math.PI / 2, 0], 'cloth');
}

export function dino(parent, x, y, z, ry, color = '#5fae5a') {
  const g = group(parent, x, y, z, ry);
  const m = M('plastic', color);
  ball(g, 1, m, 0, 0.06, 0).scale.set(0.08, 0.045, 0.04);
  tube(g, [[0.06, 0.07, 0], [0.09, 0.12, 0], [0.1, 0.16, 0]], 0.018, m, 0, 0, 0);
  ball(g, 1, m, 0.115, 0.17, 0).scale.set(0.035, 0.02, 0.02);
  tube(g, [[-0.06, 0.06, 0], [-0.12, 0.04, 0], [-0.17, 0.02, 0.02]], 0.018, m, 0, 0, 0).scale.set(1, 0.8, 0.8);
  for (const [lx, lz] of [[0.04, 0.025], [0.04, -0.025], [-0.04, 0.025], [-0.04, -0.025]]) cyl(g, 0.012, 0.014, 0.04, m, lx, 0.02, lz, 10);
  for (let i = 0; i < 4; i++) cyl(g, 0, 0.01, 0.02, M('plastic', '#f2a23a'), -0.04 + i * 0.03, 0.105, 0, 8);
  return takeable(g, [0, 0], 'plastic');
}

export function toyCar(parent, x, y, z, ry, color = '#3a7bd5') {
  const g = group(parent, x, y, z, ry);
  box(g, 0.13, 0.035, 0.065, M('paint', color, { clearcoat: 1 }), 0, 0.03, 0, 0.012);
  box(g, 0.065, 0.03, 0.058, M('glass', '#b7d8e8', { opacity: 0.55 }), -0.01, 0.06, 0, 0.01);
  for (const [wx, wz] of [[-0.042, 0.034], [0.042, 0.034], [-0.042, -0.034], [0.042, -0.034]]) cyl(g, 0.016, 0.016, 0.012, M('rubber', '#222222'), wx, 0.016, wz, 14).rotation.x = Math.PI / 2;
  return takeable(g, [0, 0], 'metal');
}

export function toyBall(parent, x, z, r = 0.1, a = '#e8833a', b = '#2b2b2b') {
  const g = group(parent, x, r, z);
  ball(g, r, M('rubber', a, { roughness: 0.75 }));
  for (const rot of [0, Math.PI / 2]) {
    const t = mesh(new THREE.TorusGeometry(r * 1.002, 0.002, 6, 48), M('rubber', b), g, 0, 0, 0);
    t.rotation.y = rot;
  }
  mesh(new THREE.TorusGeometry(r * 1.002, 0.002, 6, 48), M('rubber', b), g, 0, 0, 0).rotation.x = Math.PI / 2;
  return takeable(g, [0, 0], 'rubber');
}

// ---------- 纸、笔、书 ----------

let PAPER_BALL;
export function paperBall(parent, x, y, z, s = 1) {
  if (!PAPER_BALL) {
    PAPER_BALL = new THREE.IcosahedronGeometry(0.032, 1);
    const p = PAPER_BALL.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const k = 0.78 + 0.32 * (0.5 + 0.5 * Math.sin(v.x * 311 + v.y * 173 + v.z * 97));
      v.multiplyScalar(k);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    PAPER_BALL.computeVertexNormals();
  }
  const g = group(parent, x, y + 0.028 * s, z, x * 7);
  const m = mesh(PAPER_BALL, M('paper', '#f3efe6', { flatShading: true }), g, 0, 0, 0);
  m.scale.setScalar(s);
  return takeable(g, [0, 0], 'paper');
}

// 孩子的涂鸦：随机的彩色线条、太阳、小人
function scribbleTexture(seed) {
  const r = rng(seed);
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 180;
  const g = c.getContext('2d');
  g.fillStyle = '#fbf8f1';
  g.fillRect(0, 0, 128, 180);
  const cols = ['#e63946', '#1d6fd1', '#2a9d4b', '#f4a300', '#8e44ad', '#ff6fa3'];
  g.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    g.strokeStyle = cols[Math.floor(r() * cols.length)];
    g.lineWidth = 2 + r() * 4;
    g.beginPath();
    let px = r() * 128;
    let py = r() * 180;
    g.moveTo(px, py);
    for (let k = 0; k < 6; k++) {
      px += (r() - 0.5) * 60;
      py += (r() - 0.5) * 60;
      g.lineTo(px, py);
    }
    g.stroke();
  }
  g.fillStyle = '#ffcf33';
  g.beginPath();
  g.arc(20 + r() * 80, 25 + r() * 30, 12 + r() * 6, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function sheet(parent, x, y, z, ry, seed = 1) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.21, 0.0016, 0.297, M('paper', '#fbf8f1'), 0, 0.0008, 0, 0);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.287), new THREE.MeshStandardMaterial({ map: scribbleTexture(seed), roughness: 0.9 }));
  pic.rotation.x = -Math.PI / 2;
  pic.position.y = 0.0018;
  pic.receiveShadow = true;
  g.add(pic);
  return takeable(g, [0, 0], 'paper');
}

const CRAYON_NAMES = { '#e63946': '红', '#2a9d4b': '绿', '#1d6fd1': '蓝', '#8e44ad': '紫', '#f4a300': '橙' };
export function crayon(parent, x, y, z, ry, color) {
  // 蜡笔粗短、圆柱形、头是钝的，剪影上和细长的六棱铅笔分得开
  const g = group(parent, x, y + 0.0085, z, ry);
  const wax = M('matte', color, { roughness: 0.6 });
  const a = cyl(g, 0.0085, 0.0085, 0.075, wax, 0, 0, 0, 14);
  a.rotation.z = Math.PI / 2;
  const tip = cyl(g, 0.003, 0.0085, 0.014, wax, 0.044, 0, 0, 14);
  tip.rotation.z = -Math.PI / 2;
  const wrap = cyl(g, 0.009, 0.009, 0.05, M('paper', '#f3ead6'), -0.006, 0, 0, 14);
  wrap.rotation.z = Math.PI / 2;
  const name = CRAYON_NAMES[color] || '彩色';
  return decoy(g, ['这是蜡笔，要找的是黄色的长铅笔', '蜡笔是圆的、短短的，铅笔是六角的', '咕噜噜，蜡笔滚走了', `这支是${name}蜡笔`, `${name}蜡笔说：我不是铅笔`, `用${name}蜡笔画过太阳吗？`], 'tick');
}

// 摊开扣在地上的书：两半像小帐篷
export function openBook(parent, x, y, z, ry, color) {
  const g = group(parent, x, y, z, ry);
  const cover = M('paper', color);
  const pages = M('paper', '#f4ecdb');
  for (const sx of [-1, 1]) {
    const h = group(g, 0, 0.03, 0);
    h.rotation.z = sx * 1.32;
    box(h, 0.003, 0.15, 0.22, cover, sx * 0.0, -0.075, 0, 0.001);
    box(h, 0.012, 0.145, 0.21, pages, -sx * 0.007, -0.073, 0, 0.002);
  }
  return takeable(g, [0, 0], 'paper');
}

export function bookStack(parent, x, y, z, ry, colors) {
  let host = group(parent, x, y, z, ry);
  const root = host;
  let at = 0;
  colors.forEach((c, i) => {
    const w = 0.15 + ((i * 37) % 5) * 0.012;
    const d = 0.21 + ((i * 17) % 4) * 0.012;
    const h = 0.02 + ((i * 13) % 3) * 0.008;
    const b = group(host, ((i * 29) % 5) * 0.004 - 0.008, at, ((i * 31) % 5) * 0.004 - 0.008, (((i * 41) % 7) - 3) * 0.06);
    box(b, w, h, d, M('paper', c), 0, h / 2, 0, 0.003);
    box(b, w - 0.006, h - 0.004, d - 0.008, M('paper', '#f3ead8'), 0.004, h / 2, 0, 0.001);
    takeable(b, [0, 0], 'paper');
    host = b;
    at = h;
  });
  return root;
}

export function ruler(parent, x, y, z, ry) {
  const g = group(parent, x, y + 0.002, z, ry);
  box(g, 0.3, 0.003, 0.035, M('plastic', '#f6e7a1', { transparent: true, opacity: 0.85 }), 0, 0, 0, 0.001);
  for (let i = 0; i < 15; i++) box(g, 0.0012, 0.0005, i % 5 ? 0.008 : 0.014, M('matte', '#333333'), -0.14 + i * 0.02, 0.0017, -0.012, 0);
  return takeable(g, [0, 0], 'plastic');
}

export function scissors(parent, x, y, z, ry) {
  const g = group(parent, x, y + 0.004, z, ry);
  const red = M('plastic', '#d8323c');
  for (const sz of [-1, 1]) {
    const loop = mesh(new THREE.TorusGeometry(0.016, 0.004, 8, 20), red, g, -0.05, 0, sz * 0.014);
    loop.rotation.x = Math.PI / 2;
    const b = box(g, 0.09, 0.002, 0.008, M('chrome', '#d6dadd'), 0.02, 0.002, sz * 0.004, 0.0008);
    b.rotation.y = sz * 0.06;
  }
  return takeable(g, [0, 0], 'metal');
}

export function eraser(parent, x, y, z, ry, color = '#f28aa0') {
  const g = group(parent, x, y, z, ry);
  box(g, 0.045, 0.012, 0.022, M('rubber', color), 0, 0.006, 0, 0.003);
  box(g, 0.025, 0.0125, 0.0225, M('paper', '#3a6fd8'), 0.008, 0.006, 0, 0.002);
  return takeable(g, [0, 0], 'rubber');
}

export function glueStick(parent, x, y, z, ry) {
  const g = group(parent, x, y + 0.012, z, ry);
  const a = cyl(g, 0.012, 0.012, 0.08, M('plastic', '#f4f1ea'), 0, 0, 0, 16);
  a.rotation.z = Math.PI / 2;
  const cap = cyl(g, 0.0125, 0.0125, 0.025, M('plastic', '#7b4bd6'), 0.045, 0, 0, 16);
  cap.rotation.z = Math.PI / 2;
  return takeable(g, [0, 0], 'plastic');
}

// 笔袋：拉开拉链看到彩笔
export function pencilCase(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.2, 0.05, 0.07, M('fabric', '#3f7fbf'), 0, 0.025, 0, 0.02);
  box(g, 0.19, 0.004, 0.008, M('chrome', '#cfd3d6'), 0, 0.05, 0, 0.002);
  box(g, 0.012, 0.012, 0.004, M('chrome', '#cfd3d6'), 0.08, 0.05, 0.006, 0.002);
  return decoy(g, '笔袋里只有彩笔和橡皮', 'zip');
}

// ---------- 杯子、灯、钟、盒子 ----------

export function mug(parent, x, y, z, ry, color = '#f2d06b') {
  const g = group(parent, x, y, z, ry);
  const m = M('ceramic', color);
  lathe(g, [[0, 0], [0.038, 0], [0.04, 0.09], [0.036, 0.09], [0.035, 0.008], [0, 0.008]], m, 0, 0, 0, 28);
  const h = mesh(new THREE.TorusGeometry(0.024, 0.006, 8, 16, Math.PI), m, g, 0.04, 0.045, 0);
  h.rotation.z = -Math.PI / 2;
  return takeable(g, [Math.PI / 2, 0], 'ceramic');
}

export function waterGlass(parent, x, y, z) {
  const g = group(parent, x, y, z);
  lathe(g, [[0, 0], [0.03, 0], [0.034, 0.11], [0.031, 0.11], [0.028, 0.006], [0, 0.006]], M('glass', '#e4f3fb'), 0, 0, 0, 28);
  cyl(g, 0.029, 0.027, 0.06, M('water', '#bfe3f3'), 0, 0.036, 0, 24).castShadow = false;
  return takeable(g, [0, 0], 'glass');
}

export function alarmClock(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  const body = group(g, 0, 0, 0);
  const red = M('paint', '#d9473f', { clearcoat: 1 });
  const metal = M('chrome', '#d8dcdf');
  const c = cyl(body, 0.055, 0.055, 0.04, red, 0, 0.07, 0, 32);
  c.rotation.x = Math.PI / 2;
  const face = cyl(body, 0.046, 0.046, 0.004, M('ceramic', '#fbf7ee'), 0, 0.07, 0.021, 32);
  face.rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    box(body, 0.003, 0.008, 0.002, M('matte', '#333333'), Math.sin(a) * 0.038, 0.07 + Math.cos(a) * 0.038, 0.024, 0).rotation.z = -a;
  }
  box(body, 0.003, 0.03, 0.002, M('matte', '#222222'), 0.007, 0.082, 0.025, 0).rotation.z = -0.5;
  box(body, 0.003, 0.022, 0.002, M('matte', '#222222'), -0.008, 0.068, 0.026, 0).rotation.z = 2.2;
  for (const sx of [-1, 1]) {
    const b = ball(body, 0.025, metal, sx * 0.035, 0.125, -0.005);
    b.scale.y = 0.6;
    cyl(body, 0.004, 0.004, 0.06, metal, sx * 0.03, 0.02, 0.01, 8).rotation.z = sx * 0.5;
  }
  box(body, 0.012, 0.012, 0.004, metal, 0, 0.135, 0, 0.003);
  return use(body, 'alarm', (on, fx) => {
    // 闹钟响：左右抖 1.4 秒
    fx.effect(1.4, (k) => {
      body.position.x = Math.sin(k * 120) * 0.004 * (1 - k);
      body.rotation.z = Math.sin(k * 90) * 0.05 * (1 - k);
    });
    fx.toast('丁零零！该起床找铅笔啦');
    body.userData.act.on = false;
  });
}

export function jewelryBox(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  const pink = M('paint', '#e8a6b8', { clearcoat: 0.8 });
  box(g, 0.17, 0.006, 0.12, pink, 0, 0.003, 0, 0.002);
  box(g, 0.17, 0.06, 0.006, pink, 0, 0.03, 0.057, 0.002);
  box(g, 0.17, 0.06, 0.006, pink, 0, 0.03, -0.057, 0.002);
  box(g, 0.006, 0.06, 0.12, pink, -0.082, 0.03, 0, 0.002);
  box(g, 0.006, 0.06, 0.12, pink, 0.082, 0.03, 0, 0.002);
  box(g, 0.158, 0.03, 0.108, M('rug', '#7a2e4a'), 0, 0.02, 0, 0.004);
  const gold = M('brass', '#e0b65a');
  const n = mesh(new THREE.TorusGeometry(0.03, 0.002, 6, 32), gold, g, -0.03, 0.037, 0);
  n.rotation.x = Math.PI / 2;
  n.scale.set(1, 0.7, 1);
  const ring = mesh(new THREE.TorusGeometry(0.009, 0.0025, 6, 16), gold, g, 0.04, 0.042, 0.01);
  ring.rotation.x = 1.2;
  ball(g, 0.004, M('glass', '#ff4d8d', { opacity: 0.9 }), 0.04, 0.051, 0.012);
  const lid = group(g, 0, 0.06, -0.06);
  box(lid, 0.176, 0.025, 0.126, pink, 0, 0.0125, 0.06, 0.006);
  ball(lid, 0.009, gold, 0, 0.027, 0.06);
  const mirror = box(lid, 0.12, 0.08, 0.002, M('chrome', '#e8eef0'), 0, -0.002, 0.004, 0);
  mirror.rotation.x = Math.PI / 2;
  mirror.position.set(0, 0.0, 0.06);
  toggle(lid, { rot: [-1.75, 0, 0], sound: 'musicbox' });
  return g;
}

export function marbleJar(parent, x, y, z) {
  const g = group(parent, x, y, z);
  lathe(g, [[0, 0], [0.045, 0], [0.05, 0.02], [0.05, 0.11], [0.035, 0.125], [0.035, 0.135], [0, 0.135]], M('glass', '#e7f5fb'), 0, 0, 0, 28);
  cyl(g, 0.037, 0.037, 0.018, M('brushed', '#b9bec4'), 0, 0.14, 0, 24);
  const cols = ['#ff4d6d', '#3a86ff', '#ffbe0b', '#06d6a0', '#8338ec', '#fb5607'];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4;
    const rr = 0.012 + (i % 3) * 0.012;
    ball(g, 0.009, M('glass', cols[i % cols.length], { opacity: 0.85, roughness: 0.02 }), Math.cos(a) * rr, 0.012 + Math.floor(i / 7) * 0.016, Math.sin(a) * rr);
  }
  return decoy(g, '一罐玻璃弹珠，没有铅笔', 'marbles');
}

export function cardboardBox(parent, x, y, z, ry, w = 0.4, h = 0.28, d = 0.32) {
  const g = group(parent, x, y, z, ry);
  const kraft = M('paper', '#c49a66');
  box(g, w, h, d, kraft, 0, h / 2, 0, 0.004);
  box(g, w + 0.002, 0.002, 0.05, M('plastic', '#d9b47c', { roughness: 0.25 }), 0, h + 0.001, 0, 0);
  box(g, 0.002, 0.08, 0.1, M('paper', '#f6f1e6'), w / 2 + 0.001, h * 0.55, 0, 0);
  return takeable(g, [0, 0], 'box');
}

// 墙上的海报：canvas 画一枚火箭和星星，点一下会歪一点
function posterTexture(kind) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 360;
  const g = c.getContext('2d');
  if (kind === 'space') {
    const grad = g.createLinearGradient(0, 0, 0, 360);
    grad.addColorStop(0, '#1b2a5a');
    grad.addColorStop(1, '#46307a');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 360);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 60; i++) g.fillRect((i * 97) % 256, (i * 151) % 360, 2, 2);
    g.fillStyle = '#f2a65a';
    g.beginPath();
    g.arc(190, 80, 34, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.translate(110, 200);
    g.rotate(-0.5);
    g.fillStyle = '#e9edf2';
    g.fillRect(-22, -70, 44, 120);
    g.beginPath();
    g.moveTo(-22, -70);
    g.lineTo(0, -115);
    g.lineTo(22, -70);
    g.fill();
    g.fillStyle = '#e04848';
    g.fillRect(-40, 20, 18, 34);
    g.fillRect(22, 20, 18, 34);
    g.fillStyle = '#5ab6f0';
    g.beginPath();
    g.arc(0, -30, 12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffb02e';
    g.beginPath();
    g.moveTo(-16, 52);
    g.lineTo(0, 100);
    g.lineTo(16, 52);
    g.fill();
    g.restore();
  } else {
    g.fillStyle = '#f7f0e1';
    g.fillRect(0, 0, 256, 360);
    const cols = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#8e44ad', '#e9c46a'];
    g.font = 'bold 54px sans-serif';
    'ABCDEF'.split('').forEach((ch, i) => {
      g.fillStyle = cols[i];
      g.fillText(ch, 30 + (i % 3) * 72, 90 + Math.floor(i / 3) * 110);
    });
    g.fillStyle = '#2a9d8f';
    g.fillRect(20, 300, 216, 30);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function poster(parent, x, y, z, ry, kind = 'space', w = 0.5, h = 0.7) {
  const g = group(parent, x, y, z, ry);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: posterTexture(kind), roughness: 0.6 }));
  p.position.z = 0.003;
  p.receiveShadow = true;
  g.add(p);
  for (const [tx, ty] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) box(g, 0.04, 0.025, 0.001, M('plastic', '#f3eeda', { transparent: true, opacity: 0.7 }), (tx * w) / 2, (ty * h) / 2, 0.004, 0).rotation.z = tx * ty * 0.7;
  return toggle(g, { rot: [0, 0, 0.09], sound: 'frame' });
}

// 墙上的开关：按一下开关灯
export function wallSwitch(parent, x, y, z, ry, run) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.085, 0.085, 0.01, M('plastic', '#f7f5f0'), 0, 0, 0.005, 0.004);
  const rocker = box(g, 0.04, 0.05, 0.008, M('plastic', '#fbfaf7'), 0, 0, 0.012, 0.003);
  return use(g, 'switch', (on, fx) => {
    rocker.rotation.x = on ? 0.15 : 0;
    run(on, fx);
  });
}

// ---------- 卫生间 ----------

export function toothpaste(parent, x, y, z, ry) {
  const g = group(parent, x, y + 0.016, z, ry);
  const t = cyl(g, 0.018, 0.018, 0.15, M('plastic', '#f4f6f8'), 0, 0, 0, 16);
  t.rotation.z = Math.PI / 2;
  t.scale.set(1, 1, 0.6);
  box(g, 0.004, 0.03, 0.04, M('plastic', '#f4f6f8'), -0.077, 0, 0, 0.001).scale.set(1, 0.4, 1);
  cyl(g, 0.009, 0.01, 0.018, M('plastic', '#2f6fd6'), 0.083, 0, 0, 12).rotation.z = Math.PI / 2;
  box(g, 0.09, 0.02, 0.001, M('plastic', '#2f6fd6'), 0, 0, 0.0115, 0);
  return takeable(g, [0, 0], 'plastic');
}

export function pumpBottle(parent, x, y, z, color = '#9ed8c8') {
  const g = group(parent, x, y, z);
  lathe(g, [[0, 0], [0.035, 0], [0.038, 0.01], [0.038, 0.12], [0.02, 0.14], [0, 0.14]], M('plastic', color, { transparent: true, opacity: 0.85 }), 0, 0, 0, 24);
  const head = group(g, 0, 0.14, 0);
  cyl(head, 0.006, 0.006, 0.04, M('plastic', '#f4f4f4'), 0, 0.02, 0, 10);
  cyl(head, 0.014, 0.014, 0.012, M('plastic', '#f4f4f4'), 0, 0.045, 0, 14);
  box(head, 0.04, 0.008, 0.01, M('plastic', '#f4f4f4'), 0.022, 0.048, 0, 0.003);
  return use(g, 'pump', (on, fx) => {
    fx.effect(0.25, (k) => {
      head.position.y = 0.14 - Math.sin(k * Math.PI) * 0.015;
    });
    g.userData.act.on = false;
  });
}

export function hairbrush(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.12, 0.016, 0.03, M('plastic', '#e86f9a'), -0.06, 0.008, 0, 0.007);
  const head = ball(g, 1, M('plastic', '#e86f9a'), 0.05, 0.012, 0);
  head.scale.set(0.05, 0.012, 0.036);
  box(g, 0.08, 0.02, 0.05, M('rug', '#3a3a3a'), 0.05, 0.026, 0, 0.008);
  return takeable(g, [0, 0], 'plastic');
}

export function hairdryer(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  const m = M('plastic', '#f1eee8');
  const b = cyl(g, 0.04, 0.04, 0.14, m, 0, 0.045, 0, 24);
  b.rotation.z = Math.PI / 2;
  const n = cyl(g, 0.026, 0.034, 0.06, M('plastic', '#6b7a8a'), 0.095, 0.045, 0, 20);
  n.rotation.z = Math.PI / 2;
  box(g, 0.035, 0.03, 0.12, m, -0.02, 0.016, 0.08, 0.012);
  return use(g, 'hairdryer', (on, fx) => {
    fx.effect(1.8, (k) => {
      g.position.x = x + Math.sin(k * 300) * 0.0015 * (k < 0.9 ? 1 : 0);
    });
    g.userData.act.on = false;
  });
}

export function sponge(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.11, 0.035, 0.07, M('rug', '#f5d34f'), 0, 0.0175, 0, 0.01);
  box(g, 0.11, 0.012, 0.07, M('rug', '#3f9b62'), 0, 0.041, 0, 0.004);
  return takeable(g, [0, 0], 'cloth');
}

export function toyBoat(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.14, 0.035, 0.06, M('plastic', '#e94f37'), 0, 0.017, 0, 0.015);
  box(g, 0.05, 0.035, 0.04, M('plastic', '#ffffff'), -0.02, 0.05, 0, 0.008);
  cyl(g, 0.003, 0.003, 0.1, M('plastic', '#333333'), 0.025, 0.08, 0, 6);
  const sail = mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.05, 0), new THREE.Vector2(0, 0.08)])), M('fabric', '#fff3b0', { side: THREE.DoubleSide }), g, 0.027, 0.04, 0);
  sail.castShadow = false;
  return takeable(g, [0, 0], 'plastic');
}

export function bathFish(parent, x, y, z, ry, color = '#ff9f1c') {
  const g = group(parent, x, y, z, ry);
  const m = M('rubber', color);
  ball(g, 1, m, 0, 0.02, 0).scale.set(0.045, 0.028, 0.022);
  const t = cyl(g, 0.025, 0, 0.035, m, -0.055, 0.02, 0, 3);
  t.rotation.z = -Math.PI / 2;
  t.scale.z = 0.3;
  ball(g, 0.004, M('plastic', '#111111'), 0.03, 0.03, 0.018);
  return takeable(g, [0, 0], 'rubber');
}

export function toiletBrush(parent, x, z) {
  const g = group(parent, x, 0, z);
  lathe(g, [[0, 0], [0.05, 0], [0.052, 0.13], [0.046, 0.13], [0.044, 0.01], [0, 0.01]], M('plastic', '#e8eef0'), 0, 0, 0, 24);
  cyl(g, 0.008, 0.008, 0.32, M('plastic', '#9aa7b0'), 0, 0.28, 0, 10);
  ball(g, 0.012, M('plastic', '#9aa7b0'), 0, 0.44, 0);
  return takeable(g, [Math.PI / 2, 0], 'plastic');
}

export function plunger(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  lathe(g, [[0.065, 0], [0.068, 0.01], [0.06, 0.05], [0.03, 0.075], [0.012, 0.08], [0, 0.08]], M('rubber', '#c9302c', { side: THREE.DoubleSide }), 0, 0, 0, 24);
  const s = cyl(g, 0.011, 0.011, 0.45, M('wood', '#c49a6c'), 0, 0.3, 0, 10);
  s.rotation.z = 0.12;
  s.position.x = 0.027;
  return takeable(g, [Math.PI / 2, 0], 'rubber');
}

export function tissueBox(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  box(g, 0.22, 0.1, 0.12, M('paper', '#a8d5e2'), 0, 0.05, 0, 0.006);
  const t = ball(g, 1, M('paper', '#fbfbf8'), 0, 0.11, 0);
  t.scale.set(0.035, 0.03, 0.02);
  return takeable(g, [0, 0], 'paper');
}

export function magazine(parent, x, y, z, ry, color = '#f28b82') {
  const g = group(parent, x, y, z, ry);
  box(g, 0.21, 0.008, 0.28, M('paper', color, { roughness: 0.35 }), 0, 0.004, 0, 0.002);
  box(g, 0.15, 0.0085, 0.08, M('paper', '#fbf3e4'), 0, 0.004, -0.06, 0.001);
  return takeable(g, [0, 0], 'paper');
}

export function sprayCan(parent, x, y, z) {
  const g = group(parent, x, y, z);
  cyl(g, 0.026, 0.026, 0.17, M('brushed', '#cfd8de'), 0, 0.085, 0, 20);
  box(g, 0.054, 0.08, 0.001, M('paper', '#8fd19e'), 0, 0.08, 0.0262, 0).visible = true;
  const cap = cyl(g, 0.02, 0.024, 0.03, M('plastic', '#4fa06a'), 0, 0.185, 0, 16);
  return use(g, 'spray', (on, fx) => {
    fx.effect(0.3, (k) => {
      cap.position.y = 0.185 - Math.sin(k * Math.PI) * 0.006;
    });
    fx.toast('噗嗤！一股柠檬味');
    g.userData.act.on = false;
  });
}

export function bathScale(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  box(g, 0.3, 0.025, 0.3, M('glass', '#dde7ea', { opacity: 0.6, depthWrite: true }), 0, 0.0125, 0, 0.012);
  box(g, 0.28, 0.008, 0.28, M('plastic', '#f6f6f4'), 0, 0.004, 0, 0.004);
  const disp = box(g, 0.08, 0.002, 0.03, M('matte', '#25313a', { emissive: '#000000' }), 0, 0.026, 0.1, 0.001);
  disp.material = disp.material.clone();
  return use(g, 'scale', (on, fx) => {
    disp.material.emissive.set('#7fe8ff');
    disp.material.emissiveIntensity = 0.8;
    fx.toast('体重秤：你踩上去才有数字哦');
    setTimeout(() => {
      disp.material.emissive.set('#000000');
    }, 2000);
    g.userData.act.on = false;
  });
}

export function stepStool(parent, x, z, ry, color = '#7cc6a4') {
  const g = group(parent, x, 0, z, ry);
  const m = M('plastic', color);
  box(g, 0.36, 0.03, 0.24, m, 0, 0.215, 0, 0.012);
  for (const sx of [-1, 1]) box(g, 0.03, 0.2, 0.22, m, sx * 0.15, 0.1, 0, 0.01);
  box(g, 0.3, 0.02, 0.2, M('rubber', '#e9eef0'), 0, 0.235, 0, 0.006);
  return takeable(g, [0, 0], 'plastic');
}

export function bucket(parent, x, z, color = '#4dabf7') {
  const g = group(parent, x, 0, z);
  lathe(g, [[0, 0], [0.08, 0], [0.1, 0.14], [0.095, 0.14], [0.075, 0.008], [0, 0.008]], M('plastic', color, { side: THREE.DoubleSide }), 0, 0, 0, 28);
  const h = mesh(new THREE.TorusGeometry(0.1, 0.004, 6, 24, Math.PI), M('plastic', '#ffd43b'), g, 0, 0.14, 0);
  h.rotation.y = 0.4;
  return takeable(g, [0, 0], 'plastic');
}

export function bin(parent, x, z) {
  const g = group(parent, x, 0, z);
  const steel = M('brushed', '#c7ccd1');
  lathe(g, [[0, 0], [0.11, 0], [0.12, 0.3], [0.115, 0.3], [0.105, 0.01], [0, 0.01]], steel, 0, 0, 0, 32);
  box(g, 0.08, 0.012, 0.05, M('plastic', '#33373b'), 0, 0.012, 0.13, 0.005);
  return g;
}

// 水龙头出水：一根透明水柱，开 2.6 秒自己关
export function waterStream(parent, x, y, z, len) {
  const s = cyl(parent, 0.006, 0.008, len, M('water', '#d8f0fb'), x, y - len / 2, z, 12);
  s.castShadow = false;
  s.visible = false;
  return s;
}

// 捏一下会叫的东西：小黄鸭、玩偶。不弹字，只出声、压扁一下
export function squeeze(g, sound) {
  return use(g, sound, (on, fx) => {
    const base = g.scale.clone();
    fx.effect(0.3, (k) => {
      const q = Math.sin(k * Math.PI) * 0.18;
      g.scale.set(base.x * (1 + q * 0.5), base.y * (1 - q), base.z * (1 + q * 0.5));
    });
    g.userData.act.on = false;
  });
}

export function duck(parent, x, y, z, ry, s = 1) {
  const g = group(parent, x, y, z, ry);
  const m = M('rubber', '#ffd21a');
  ball(g, 1, m, 0, 0.035 * s, 0).scale.set(0.07 * s, 0.045 * s, 0.05 * s);
  ball(g, 0.034 * s, m, 0.045 * s, 0.095 * s, 0);
  ball(g, 1, m, -0.06 * s, 0.06 * s, 0).scale.set(0.02 * s, 0.025 * s, 0.02 * s);
  cyl(g, 0, 0.015 * s, 0.03 * s, M('rubber', '#f7801f'), 0.09 * s, 0.093 * s, 0, 12).rotation.z = -Math.PI / 2;
  ball(g, 0.006 * s, M('plastic', '#111111'), 0.07 * s, 0.108 * s, 0.02 * s);
  ball(g, 0.006 * s, M('plastic', '#111111'), 0.07 * s, 0.108 * s, -0.02 * s);
  return squeeze(g, 'squeak');
}

export function teddy(parent, x, y, z, ry, color = '#b98552', s = 1) {
  const g = group(parent, x, y, z, ry);
  const fur = M('rug', color);
  ball(g, 1, fur, 0, 0.08 * s, 0).scale.set(0.09 * s, 0.1 * s, 0.08 * s);
  ball(g, 0.065 * s, fur, 0, 0.22 * s, 0.01 * s);
  for (const sx of [-1, 1]) {
    ball(g, 0.025 * s, fur, sx * 0.05 * s, 0.275 * s, 0);
    ball(g, 1, fur, sx * 0.085 * s, 0.11 * s, 0.02 * s).scale.set(0.028 * s, 0.05 * s, 0.028 * s);
    ball(g, 1, fur, sx * 0.05 * s, 0.025 * s, 0.06 * s).scale.set(0.032 * s, 0.028 * s, 0.045 * s);
    ball(g, 0.008 * s, M('plastic', '#1c1c1c'), sx * 0.022 * s, 0.235 * s, 0.058 * s);
  }
  ball(g, 0.026 * s, M('rug', '#e6c8a3'), 0, 0.205 * s, 0.058 * s);
  return squeeze(g, 'plush');
}

// 豆袋沙发：一大团，坐上去会塌一点
export function beanBag(parent, x, z, ry, color = '#e9c46a') {
  const g = group(parent, x, 0, z, ry);
  mesh(heapGeo(0.85, 0.8, 0.5, 21), soft(color), g, 0, 0, 0);
  return toggle(g, { scale: [1.06, 0.82, 1.06], sound: 'beanbag', dur: 0.45 });
}

// 大颗粒积木（得宝那种），2×4 个凸点
export function brick(parent, x, y, z, ry, color) {
  const g = group(parent, x, y, z, ry);
  const m = M('plastic', color, { roughness: 0.25, clearcoat: 0.8 });
  box(g, 0.064, 0.038, 0.032, m, 0, 0.019, 0, 0.003);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) cyl(g, 0.0048, 0.0048, 0.006, m, -0.024 + i * 0.016, 0.041, -0.008 + j * 0.016, 10);
  return takeable(g, [0, 0], 'plastic');
}

// 木头小火车：一圈轨道 + 车头 + 两节车厢
export function trainSet(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  const track = group(g, 0, 0.018, 0);
  const ring = mesh(new THREE.TorusGeometry(0.3, 0.018, 6, 48), M('wood', '#d9b07a'), track, 0, 0.004, 0);
  ring.rotation.x = Math.PI / 2;
  ring.scale.set(1.3, 1, 0.22);
  takeable(track, [0, 0], 'wood');
  const car = (a, color, engine) => {
    const c = group(g, Math.cos(a) * 0.39, 0.026, Math.sin(a) * 0.3);
    c.rotation.y = -Math.atan2(Math.cos(a) * 0.3, -Math.sin(a) * 0.39);
    box(c, 0.1, 0.035, 0.05, M('paint', color, { clearcoat: 0.8 }), 0, 0.03, 0, 0.006);
    if (engine) {
      box(c, 0.04, 0.04, 0.048, M('paint', '#e63946', { clearcoat: 0.8 }), -0.025, 0.07, 0, 0.006);
      cyl(c, 0.01, 0.012, 0.035, M('paint', '#222222'), 0.03, 0.065, 0, 12);
    }
    for (const [wx, wz] of [[-0.03, 0.027], [0.03, 0.027], [-0.03, -0.027], [0.03, -0.027]]) cyl(c, 0.012, 0.012, 0.008, M('wood', '#8a5a3c'), wx, 0.012, wz, 12).rotation.x = Math.PI / 2;
    takeable(c, [0, 0], 'wood');
  };
  car(0.3, '#2a9d8f', true);
  car(0.62, '#f4a300');
  car(0.94, '#457b9d');
  return g;
}

// 贴在墙上的画：胶带贴着，点一下翘起一角
export function wallDrawing(parent, x, y, z, ry, seed, tilt = 0) {
  const g = group(parent, x, y, z, ry);
  g.rotation.z = tilt;
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.297), new THREE.MeshStandardMaterial({ map: scribbleTexture(seed), roughness: 0.9 }));
  pic.position.z = 0.002;
  pic.receiveShadow = true;
  g.add(pic);
  box(g, 0.05, 0.02, 0.001, M('plastic', '#f3eeda', { transparent: true, opacity: 0.7 }), 0, 0.145, 0.003, 0).rotation.z = 0.1;
  return toggle(g, { rot: [0.25, 0, 0.06], sound: 'paperflap' });
}

export function wallClock(parent, x, y, z, ry) {
  const g = group(parent, x, y, z, ry);
  const c = cyl(g, 0.15, 0.15, 0.04, M('paint', '#f4a259', { clearcoat: 0.8 }), 0, 0, 0.02, 40);
  c.rotation.x = Math.PI / 2;
  const f = cyl(g, 0.13, 0.13, 0.004, M('ceramic', '#fbf7ee'), 0, 0, 0.041, 40);
  f.rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    box(g, 0.006, i % 3 ? 0.012 : 0.022, 0.002, M('matte', '#333333'), Math.sin(a) * 0.11, Math.cos(a) * 0.11, 0.044, 0).rotation.z = -a;
  }
  box(g, 0.006, 0.08, 0.003, M('matte', '#222222'), 0.02, 0.035, 0.046, 0).rotation.z = -0.5;
  box(g, 0.005, 0.1, 0.003, M('matte', '#222222'), -0.03, -0.035, 0.048, 0).rotation.z = 2.5;
  return toggle(g, { rot: [0, 0, 0.12], sound: 'frame' });
}

// 墙上的小搁板
export function wallShelf(parent, x, y, z, ry, w = 0.7) {
  const g = group(parent, x, y, z, ry);
  const wood = M('wood', '#d8b48a');
  box(g, w, 0.022, 0.18, wood, 0, 0, 0.09, 0.004);
  for (const sx of [-1, 1]) box(g, 0.02, 0.1, 0.12, M('paint', '#f4f1ea'), sx * (w / 2 - 0.08), -0.06, 0.06, 0.004);
  return g;
}

export function snowGlobe(parent, x, y, z) {
  const g = group(parent, x, y, z);
  cyl(g, 0.05, 0.055, 0.04, M('wood', '#7a4b2a'), 0, 0.02, 0, 24);
  ball(g, 0.055, M('glass', '#eaf6ff', { opacity: 0.25 }), 0, 0.09, 0);
  ball(g, 0.018, M('paint', '#ffffff'), 0, 0.065, 0);
  cyl(g, 0, 0.02, 0.05, M('paint', '#2d6a4f'), 0, 0.085, 0, 10);
  return decoy(g, '摇一摇，下雪啦', 'snowglobe');
}

export function trophy(parent, x, y, z) {
  const g = group(parent, x, y, z);
  const gold = M('brass', '#e3b448');
  box(g, 0.06, 0.03, 0.06, M('wood', '#5b3a29'), 0, 0.015, 0, 0.004);
  cyl(g, 0.008, 0.012, 0.05, gold, 0, 0.055, 0, 12);
  lathe(g, [[0, 0], [0.015, 0], [0.035, 0.03], [0.04, 0.06], [0.036, 0.06], [0.03, 0.032], [0, 0.02]], gold, 0, 0.08, 0, 24);
  return takeable(g, [0, 0], 'metal');
}

// 泡沫字母：贴在浴缸边的瓷砖上
function letterTexture(ch, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.font = 'bold 50px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(ch, 32, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function foamLetter(parent, x, y, z, ry, ch, color, tilt = 0) {
  const g = group(parent, x, y, z, ry);
  g.rotation.z = tilt;
  box(g, 0.075, 0.075, 0.008, M('rubber', color), 0, 0, 0.004, 0.003);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.MeshStandardMaterial({ map: letterTexture(ch, color), roughness: 0.6 }));
  f.position.z = 0.0085;
  g.add(f);
  return takeable(g, [-Math.PI / 2, 0], 'rubber');
}

// 地上的一小滩水：只是摆着，增加刚洗完澡的感觉
export function puddle(parent, x, z, s, seed) {
  const r = rng(seed);
  const shape = new THREE.Shape();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = s * (0.7 + r() * 0.5);
    if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const geo = new THREE.ShapeGeometry(shape, 4);
  geo.rotateX(-Math.PI / 2);
  const m = mesh(geo, M('water', '#cfe8f2', { opacity: 0.22, roughness: 0.02 }), parent, x, 0.0015, z);
  m.castShadow = false;
  return still(m, '水渍');
}

// 搭在边上的毛巾、袖子
export function drapedTowel(parent, x, y, z, ry, color, { w = 0.45, front = 0.3, back = 0.15, r = 0.04, halfW = r, kind = 'terry', seed = 2 } = {}) {
  const g = group(parent, x, y, z, ry);
  mesh(drapeGeo(w, front, back, r, seed, halfW), soft(color, kind), g, 0, 0, 0);
  return takeable(g, [0, 0], 'cloth');
}

export function laundryBasket(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  lathe(g, [[0, 0], [0.2, 0], [0.23, 0.38], [0.24, 0.4], [0.225, 0.4], [0.19, 0.012], [0, 0.012]], M('plastic', '#9ad1d4', { side: THREE.DoubleSide }), 0, 0, 0, 28);
  return g;
}

export function waterBottle(parent, x, y, z, color = '#5ab0e8') {
  const g = group(parent, x, y, z);
  cyl(g, 0.032, 0.032, 0.18, M('plastic', color, { clearcoat: 0.8 }), 0, 0.09, 0, 20);
  cyl(g, 0.026, 0.03, 0.03, M('plastic', '#f4f4f4'), 0, 0.195, 0, 16);
  mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 16), M('plastic', '#f4f4f4'), g, 0, 0.22, 0);
  return takeable(g, [0, Math.PI / 2], 'plastic');
}

export function bouncyBall(parent, x, z, color) {
  const g = group(parent, x, 0.028, z);
  ball(g, 0.028, M('rubber', color, { roughness: 0.45, clearcoat: 0.3 }));
  return takeable(g, [0, 0], 'rubber');
}

// 一堆玩偶：几只靠在一起
export function plushPile(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  teddy(g, 0, 0, 0, 0.2, '#b07d4f', 1.1);
  bunny(g, 0.16, 0, 0.06, -0.5, '#f5d0dc');
  const t2 = teddy(g, -0.13, 0, 0.1, 0.9, '#e8d5b7', 0.75);
  t2.rotation.z = 0.25;
  dino(g, 0.05, 0, 0.2, 2.2, '#8bc34a');
  return g;
}

// 开口的塑料收纳筐，玩具冒出来
export function toyBin(parent, x, z, ry, color = '#ffb4a2') {
  const g = group(parent, x, 0, z, ry);
  const m = M('plastic', color, { side: THREE.DoubleSide });
  box(g, 0.46, 0.012, 0.32, m, 0, 0.006, 0, 0.004);
  for (const [w, d, px, pz] of [[0.46, 0.012, 0, 0.16], [0.46, 0.012, 0, -0.16], [0.012, 0.32, 0.23, 0], [0.012, 0.32, -0.23, 0]]) box(g, w, 0.2, d, m, px, 0.1, pz, 0.004);
  box(g, 0.43, 0.13, 0.29, M('paint', '#5c4d7d'), 0, 0.07, 0, 0.004);
  const r = rng(17);
  for (let i = 0; i < 7; i++) {
    const px = (r() - 0.5) * 0.34;
    const pz = (r() - 0.5) * 0.2;
    const c = COLORS[i % COLORS.length];
    const k = i % 3;
    const o = k === 0 ? brick(g, px, 0.136, pz, r() * 3, c) : k === 1 ? block(g, px, 0.136, pz, r() * 3, c) : toyCar(g, px, 0.136, pz, r() * 3, c);
    o.rotation.x = (r() - 0.5) * 0.6;
    o.rotation.z = (r() - 0.5) * 0.6;
  }
  dino(g, 0.08, 0.14, 0.02, 1, '#e76f51').rotation.z = 0.6;
  return g;
}
const COLORS = ['#e63946', '#f4a300', '#2a9d8f', '#457b9d', '#8e44ad', '#e76f51', '#90be6d', '#ffd166'];

// 墙上挂的一串三角彩旗
export function bunting(parent, x, y, z, ry, len = 1.4, n = 9) {
  const g = group(parent, x, y, z, ry);
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const u = i / 12;
    pts.push([(u - 0.5) * len, -Math.sin(u * Math.PI) * 0.12, 0.02]);
  }
  tube(g, pts, 0.002, M('fabric', '#f4f1ea'), 0, 0, 0).castShadow = false;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const fx = (u - 0.5) * len;
    const fy = -Math.sin(u * Math.PI) * 0.12;
    const tri = new THREE.Shape([new THREE.Vector2(-0.05, 0), new THREE.Vector2(0.05, 0), new THREE.Vector2(0, -0.11)]);
    const f = mesh(new THREE.ShapeGeometry(tri), M('fabric', COLORS[i % COLORS.length], { side: THREE.DoubleSide }), g, fx, fy, 0.022);
    f.rotation.z = Math.cos(u * Math.PI) * 0.25;
    f.castShadow = false;
  }
  return toggle(g, { rot: [0.15, 0, 0], sound: 'paperflap' });
}

// 床底下露出半截的收纳箱
export function underBedBox(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  box(g, 0.55, 0.09, 0.38, M('plastic', '#cfe1ea', { transparent: true, opacity: 0.8 }), 0, 0.045, 0, 0.01);
  box(g, 0.57, 0.015, 0.4, M('plastic', '#7fb3d5'), 0, 0.097, 0, 0.006);
  box(g, 0.5, 0.07, 0.33, M('fabric', '#e9c46a'), 0, 0.04, 0, 0.02);
  return takeable(g, [0, 0], 'plastic');
}

// 卷起来的湿毛巾、倒扣的漱口杯
export function rolledTowel(parent, x, y, z, ry, color) {
  const g = group(parent, x, y, z, ry);
  const t = cyl(g, 0.035, 0.035, 0.24, M('terry', color), 0, 0.035, 0, 20);
  t.rotation.z = Math.PI / 2;
  const sp = mesh(new THREE.TorusGeometry(0.025, 0.012, 8, 20), M('terry', color), g, 0.121, 0.035, 0);
  sp.rotation.y = Math.PI / 2;
  return takeable(g, [0, 0], 'cloth');
}
export function rinseCup(parent, x, y, z, color = '#90e0ef') {
  const g = group(parent, x, y, z);
  lathe(g, [[0, 0.09], [0.034, 0.09], [0.03, 0.0], [0.027, 0.0], [0.031, 0.084], [0, 0.084]], M('plastic', color), 0, 0, 0, 24);
  return takeable(g, [Math.PI / 2, 0], 'plastic');
}

// 掉在地上对折的浴巾：一张有厚度的毛巾，一半翻过来叠在另一半上，折过的地方中间鼓一个包，下面能藏铅笔
export function towelDrop(parent, x, z, ry, color, seed = 1) {
  const g = group(parent, x, 0, z, ry);
  const geo = clothSlabGeo('towel', seed, 1, { thick: 0.008, fold: { axis: 'z', at: 0.06, dir: 1 }, lump: { x: 0, z: -0.08, rx: 0.19, rz: 0.08, h: 0.04 } });
  mesh(geo, M('terry', color), g, 0, 0, 0).castShadow = false;
  return takeable(g, [0, 0], 'cloth');
}

// 浴缸前的地垫：踩过有皱，一角翻起来
export function bathMat(parent, x, z, ry, color) {
  const g = group(parent, x, 0, z, ry);
  const geo = new THREE.PlaneGeometry(0.7, 0.45, 28, 18);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    const pz = p.getZ(i);
    let y = 0.008 + 0.0015 * Math.sin(px * 4 + pz * 2);
    const c = -px + pz - 0.42;
    if (c > 0) y += c * c * 1.6;
    p.setY(i, y);
  }
  geo.computeVertexNormals();
  mesh(geo, M('rug', color, { side: THREE.DoubleSide }), g, 0, 0, 0);
  return takeable(g, [0, 0], 'cloth');
}

export function potty(parent, x, z, ry) {
  const g = group(parent, x, 0, z, ry);
  lathe(g, [[0, 0], [0.14, 0], [0.15, 0.02], [0.13, 0.17], [0.15, 0.2], [0.1, 0.2], [0.1, 0.06], [0, 0.06]], M('plastic', '#f4f4f2', { side: THREE.DoubleSide }), 0, 0, 0, 32).scale.set(1, 1, 1.2);
  const seat = mesh(new THREE.TorusGeometry(0.125, 0.02, 10, 32), M('plastic', '#7ec8e3'), g, 0, 0.205, 0);
  seat.rotation.x = Math.PI / 2;
  seat.scale.set(1, 1.2, 0.6);
  box(g, 0.08, 0.06, 0.02, M('plastic', '#7ec8e3'), 0, 0.2, -0.17, 0.008);
  return takeable(g, [0, 0], 'plastic');
}

export { still };
