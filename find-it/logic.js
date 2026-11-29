// 找一找：不依赖 three.js 的纯逻辑。随机数、选藏铅笔的位置、计分。

export const PENCIL_COUNT = 2;

export const ROOMS = ['bedroom', 'bathroom'];

export const ROOM_NAMES = { bedroom: '卧室', bathroom: '卫生间' };

export function parseRoom(search) {
  const r = new URLSearchParams(search).get('room');
  return ROOMS.includes(r) ? r : ROOMS[0];
}

// 可复现的随机数，seed 相同则藏法相同，方便测试
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 从藏点里挑 n 个，尽量放在不同的家具里
export function pickSpots(spots, n, rng) {
  if (spots.length < n) throw new Error(`藏点不够：要 ${n} 个，只有 ${spots.length} 个`);
  const order = shuffle(spots, rng);
  const out = [];
  const used = new Set();
  for (const s of order) {
    if (out.length === n) break;
    if (used.has(s.furniture)) continue;
    out.push(s);
    used.add(s.furniture);
  }
  for (const s of order) {
    if (out.length === n) break;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

export function createRound(spots, rng, n = PENCIL_COUNT) {
  const hidden = pickSpots(spots, n, rng);
  const found = new Set();
  return {
    hidden,
    found,
    // 返回这次是否新找到、是否全部找到
    find(spotId) {
      if (!hidden.some((s) => s.id === spotId) || found.has(spotId)) {
        return { added: false, done: found.size === hidden.length };
      }
      found.add(spotId);
      return { added: true, done: found.size === hidden.length };
    },
    // 还没找到的第一支铅笔所在的家具，给提示用
    nextHint() {
      const s = hidden.find((x) => !found.has(x.id));
      return s ? s.furniture : null;
    },
  };
}

export function formatTime(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

// 两次指针位置差小于这个像素数，算点击，不算拖动
export const CLICK_SLOP = 8;

export function isClick(dx, dy) {
  return Math.hypot(dx, dy) < CLICK_SLOP;
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

// 把角度差收到 (-PI, PI]，相机转向提示目标时走近的那一边
export function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
