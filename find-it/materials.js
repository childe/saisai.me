// 找一找：程序化 PBR 材质。贴图全部用代码算出来（颜色细节、粗糙度、法线），不用图片文件。
// 贴图只存明暗细节，颜色由材质的 color 决定，同一张贴图可以给不同颜色的家具用。
// 几何体的 uv 以米为单位（见 metricUV），贴图的 repeat = 1 / 贴图覆盖的米数。
import * as THREE from '../maze-3d/vendor/three.module.js';

// ---------- 可平铺的噪声 ----------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 值噪声，横向 PX 格、竖向 PY 格，两个方向都平铺
function grid(n, r) {
  const g = new Float32Array(n);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return g;
}
function sample(g, PX, PY, x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let u = x - xi;
  let v = y - yi;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const x0 = ((xi % PX) + PX) % PX;
  const y0 = ((yi % PY) + PY) % PY;
  const x1 = (x0 + 1) % PX;
  const y1 = (y0 + 1) % PY;
  const a = g[y0 * PX + x0] + (g[y0 * PX + x1] - g[y0 * PX + x0]) * u;
  const b = g[y1 * PX + x0] + (g[y1 * PX + x1] - g[y1 * PX + x0]) * u;
  return a + (b - a) * v;
}
// 分形噪声：返回 (s, t) -> 0..1，s、t 是 0..1 的贴图坐标，sx、sy 是横竖方向的基础格数
function fbm(seed, sx, sy, octaves = 4) {
  const r = rng(seed);
  const layers = [];
  for (let o = 0; o < octaves; o++) {
    const px = sx << o;
    const py = sy << o;
    layers.push({ g: grid(px * py, r), px, py, amp: 0.5 ** o });
  }
  const norm = layers.reduce((s, l) => s + l.amp, 0);
  return (s, t) => {
    let v = 0;
    for (const l of layers) {
      v += sample(l.g, l.px, l.py, s * l.px, t * l.py) * l.amp;
    }
    return v / norm;
  };
}

// ---------- 生成贴图 ----------

const N = 256;

function dataTexture(bytes, size, srgb) {
  const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// gen(s, t) 返回 [明暗 0..1, 粗糙度 0..1, 高度 0..1]
function bake(gen, size, normalStrength) {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [a, r, ht] = gen(x / size, y / size, x, y);
      const i = y * size + x;
      const av = Math.max(0, Math.min(255, a * 255));
      albedo[i * 4] = albedo[i * 4 + 1] = albedo[i * 4 + 2] = av;
      albedo[i * 4 + 3] = 255;
      // 粗糙度放在 G 通道，three.js 从 G 读
      rough[i * 4 + 1] = Math.max(0, Math.min(255, r * 255));
      rough[i * 4 + 3] = 255;
      h[i] = ht;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x + size - 1) % size)];
      const rr = h[y * size + ((x + 1) % size)];
      const d = h[((y + size - 1) % size) * size + x];
      const u = h[((y + 1) % size) * size + x];
      let nx = (l - rr) * normalStrength;
      let ny = (d - u) * normalStrength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      normal[i] = ((nx / len) * 0.5 + 0.5) * 255;
      normal[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      normal[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      normal[i + 3] = 255;
    }
  }
  return {
    map: dataTexture(albedo, size, true),
    roughnessMap: dataTexture(rough, size, false),
    normalMap: dataTexture(normal, size, false),
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const GENERATORS = {
  // 木地板：8 排木条，每条长度错开，条缝凹下去
  planks() {
    const grain = fbm(11, 2, 64, 4);
    const fine = fbm(12, 128, 128, 2);
    const r = rng(13);
    const rows = 16;
    const tone = Array.from({ length: rows * 4 }, () => 0.82 + r() * 0.18);
    const offs = Array.from({ length: rows }, () => r());
    return bake(
      (s, t) => {
        const row = Math.floor(t * rows);
        const ty = t * rows - row;
        const sx = (s * 2 + offs[row]) % 1;
        const plank = Math.floor(((s * 2 + offs[row]) % 2) * 2);
        const k = tone[row * 4 + plank];
        const g = grain(s, t + plank * 0.37);
        const ring = 0.5 + 0.5 * Math.sin((t * 260 + g * 18) * Math.PI);
        const seam = Math.min(smooth(0, 0.05, ty), smooth(0, 0.05, 1 - ty), smooth(0, 0.004, sx), smooth(0, 0.004, 1 - sx));
        const a = k * (0.86 + 0.08 * ring + 0.06 * fine(s, t)) * (0.8 + 0.2 * seam);
        return [a, 0.4 + 0.2 * (1 - seam) + 0.06 * ring, seam * 0.9 + ring * 0.05];
      },
      512,
      6,
    );
  },
  // 家具木纹：顺着 u 方向的细纹
  grain() {
    const grain = fbm(21, 2, 24, 4);
    return bake(
      (s, t) => {
        const g = grain(s, t);
        const ring = 0.5 + 0.5 * Math.sin((t * 90 + g * 8) * Math.PI);
        return [0.9 + 0.06 * ring + 0.04 * g, 0.5 + 0.08 * ring, ring * 0.2];
      },
      N,
      3,
    );
  },
  // 漆面：橘皮一样的细微起伏
  paint() {
    const n = fbm(31, 16, 16, 3);
    return bake((s, t) => {
      const v = n(s, t);
      return [0.96 + 0.04 * v, 0.35 + 0.15 * v, v];
    }, N, 1.2);
  },
  // 布料：经纬交织加一点起毛
  fabric() {
    const fuzz = fbm(41, 8, 8, 4);
    const threads = 48;
    return bake((s, t) => {
      const u = s * threads;
      const v = t * threads;
      const over = (Math.floor(u) + Math.floor(v)) % 2 === 0;
      const wu = Math.sin((u % 1) * Math.PI);
      const wv = Math.sin((v % 1) * Math.PI);
      const weave = over ? wu * 0.8 + wv * 0.2 : wv * 0.8 + wu * 0.2;
      const f = fuzz(s, t);
      return [0.82 + 0.1 * weave + 0.08 * f, 0.92 + 0.08 * f, weave * 0.6 + f * 0.4];
    }, N, 4);
  },
  // 毛巾：毛圈，起伏大、很粗糙
  terry() {
    const a = fbm(51, 32, 32, 3);
    const b = fbm(52, 64, 64, 2);
    return bake((s, t) => {
      const v = a(s, t) * 0.6 + b(s, t) * 0.4;
      return [0.78 + 0.22 * v, 1, v];
    }, N, 8);
  },
  // 瓷砖：2×2 块，砖缝凹下去，每块颜色略有差别
  tile() {
    const n = fbm(61, 8, 8, 3);
    const r = rng(62);
    const tone = [0.95 + r() * 0.05, 0.95 + r() * 0.05, 0.95 + r() * 0.05, 0.95 + r() * 0.05];
    return bake((s, t) => {
      const cx = (s * 2) % 1;
      const cy = (t * 2) % 1;
      const id = Math.floor(s * 2) + Math.floor(t * 2) * 2;
      const e = Math.min(cx, 1 - cx, cy, 1 - cy);
      const grout = 1 - smooth(0.006, 0.016, e);
      const bevel = smooth(0.006, 0.03, e);
      const v = n(s, t);
      return [grout ? 0.86 - 0.04 * grout + (1 - grout) * tone[id] : tone[id] - 0.02 * v, 0.08 + 0.8 * grout + 0.04 * v, bevel * 0.9 + v * 0.02];
    }, 512, 5);
  },
  // 墙面乳胶漆
  wall() {
    const n = fbm(71, 48, 48, 3);
    return bake((s, t) => {
      const v = n(s, t);
      return [0.985 + 0.015 * v, 0.85 + 0.08 * v, v];
    }, N, 1.5);
  },
  // 地毯：长毛
  rug() {
    const n = fbm(81, 48, 48, 3);
    const m = fbm(82, 4, 4, 3);
    return bake((s, t) => {
      const v = n(s, t);
      return [0.75 + 0.2 * v + 0.05 * m(s, t), 1, v];
    }, N, 10);
  },
  // 纸、书皮
  paper() {
    const n = fbm(91, 32, 32, 3);
    return bake((s, t) => {
      const v = n(s, t);
      return [0.95 + 0.05 * v, 0.75 + 0.1 * v, v];
    }, N, 0.8);
  },
  // 拉丝金属：沿 u 方向的细线，只改粗糙度
  brushed() {
    const n = fbm(101, 2, 128, 2);
    return bake((s, t) => {
      const v = n(s, t);
      return [0.92 + 0.08 * v, 0.25 + 0.2 * v, v];
    }, N, 0.6);
  },
  // 藤编：粗的经纬
  wicker() {
    const fuzz = fbm(111, 8, 8, 3);
    const threads = 14;
    return bake((s, t) => {
      const u = s * threads;
      const v = t * threads * 0.5;
      const over = (Math.floor(u) + Math.floor(v)) % 2 === 0;
      const wu = Math.sin((u % 1) * Math.PI);
      const wv = Math.sin((v % 1) * Math.PI);
      const weave = over ? wu : wv;
      return [0.7 + 0.3 * weave, 0.7 + 0.2 * (1 - weave), weave * 0.8 + fuzz(s, t) * 0.2];
    }, N, 5);
  },
};

const texCache = new Map();
function texSet(name, metersPerTile) {
  const key = `${name}@${metersPerTile}`;
  if (!texCache.has(key)) {
    if (!texCache.has(name)) texCache.set(name, GENERATORS[name]());
    const base = texCache.get(name);
    const set = {};
    for (const k of Object.keys(base)) {
      const t = base[k].clone();
      t.repeat.set(1 / metersPerTile, 1 / metersPerTile);
      t.needsUpdate = true;
      set[k] = t;
    }
    texCache.set(key, set);
  }
  return texCache.get(key);
}

// ---------- 材质种类 ----------

// tex：贴图名；tile：一张贴图覆盖几米；其余是 MeshPhysicalMaterial 的参数
const KINDS = {
  paint: { tex: 'paint', tile: 0.4, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.35, normalScale: 0.12 },
  wood: { tex: 'grain', tile: 0.9, roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.35, normalScale: 0.1 },
  floor: { tex: 'planks', tile: 2.4, roughness: 0.68, clearcoat: 0.12, clearcoatRoughness: 0.45, normalScale: 0.2 },
  fabric: { tex: 'fabric', tile: 0.12, roughness: 1, sheen: 0.25, sheenRoughness: 0.8, normalScale: 0.5 },
  terry: { tex: 'terry', tile: 0.2, roughness: 1, sheen: 0.8, sheenRoughness: 0.8, normalScale: 0.5 },
  rug: { tex: 'rug', tile: 0.3, roughness: 1, sheen: 1, sheenRoughness: 0.9 },
  wall: { tex: 'wall', tile: 1.2, roughness: 0.9, normalScale: 0.05 },
  tile: { tex: 'tile', tile: 0.6, roughness: 1, clearcoat: 0.5, clearcoatRoughness: 0.22 },
  floortile: { tex: 'tile', tile: 0.8, roughness: 1, clearcoat: 0.3, clearcoatRoughness: 0.2 },
  paper: { tex: 'paper', tile: 0.3, roughness: 0.8 },
  wicker: { tex: 'wicker', tile: 0.25, roughness: 0.8 },
  ceramic: { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 },
  plastic: { roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.2 },
  rubber: { roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.1 },
  chrome: { metalness: 1, roughness: 0.12 },
  brushed: { tex: 'brushed', tile: 0.2, metalness: 1, roughness: 1 },
  brass: { metalness: 1, roughness: 0.3 },
  mirror: { metalness: 1, roughness: 0.02 },
  glass: { roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false },
  water: { roughness: 0.03, transparent: true, opacity: 0.55, depthWrite: false, clearcoat: 1 },
  matte: { roughness: 0.9 },
};

const DESAT = new Set(['paint', 'fabric', 'plastic', 'rubber', 'terry', 'rug']);
const matCache = new Map();

// 取材质：kind 是上面的种类，color 是颜色；extra 覆盖参数（比如 emissive）
export function M(kind, color = '#ffffff', extra) {
  const key = `${kind}|${color}|${extra ? JSON.stringify(extra) : ''}`;
  if (matCache.has(key)) return matCache.get(key);
  const { tex, tile, normalScale = 1, ...params } = KINDS[kind];
  // 漆面、布料、塑料的颜色降一点饱和度，看起来像真实的漆和布，不像玩具
  const col = new THREE.Color(color);
  if (DESAT.has(kind)) {
    const hsl = {};
    col.getHSL(hsl);
    col.setHSL(hsl.h, hsl.s * 0.8, hsl.l);
  }
  const opts = { envMapIntensity: 1, ...params, ...extra, color: col };
  if (opts.sheen) opts.sheenColor = col.clone().lerp(new THREE.Color('#ffffff'), 0.4);
  if (tex) {
    Object.assign(opts, texSet(tex, tile));
    opts.normalScale = new THREE.Vector2(normalScale, normalScale);
  }
  const m = new THREE.MeshPhysicalMaterial(opts);
  if (kind === 'glass' || kind === 'water') m.side = THREE.DoubleSide;
  m.userData.kind = kind;
  matCache.set(key, m);
  return m;
}

// 把 uv 换成以米为单位的盒式投影：每个顶点按法线最大的轴，取另外两个轴的坐标。
// 这样不同大小的东西纹理密度一致，木纹、布纹不会被拉伸
export function metricUV(geo) {
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x;
      uv[i * 2 + 1] = z;
    } else if (ax >= az) {
      uv[i * 2] = z;
      uv[i * 2 + 1] = y;
    } else {
      uv[i * 2] = x;
      uv[i * 2 + 1] = y;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// 天空：窗外看到的渐变，不受光照影响
export function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#6fa8e8');
  grad.addColorStop(0.6, '#bfe0ff');
  grad.addColorStop(0.75, '#e8f4ff');
  grad.addColorStop(0.76, '#8fbf6a');
  grad.addColorStop(1, '#5f9447');
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
