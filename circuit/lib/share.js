// 分享链接：电路 ⇄ 紧凑 JSON ⇄ 压缩后的 base64url；载入时逐项校验，不信任链接里的数据。
import { PARTS, defaultParams, isValidParam } from './parts.js';
import { BOARD } from './geometry.js';
import { partInfo, CHIP_ICONS, CHIP_COLORS, cleanName } from './chip-shape.js';
import { FORBIDDEN_IN_CHIP, chipBudget, hasCycle, usedDefs } from './chips.js';
import { isBuiltinId, builtinDefs } from './builtin-chips.js';

const VERSION = 2;

// 短链服务一条最多收这么多字符，超过就直接用长链接。
export const SHORTLINK_MAX = 16000;

const partRow = p => [p.id, p.type, p.x, p.y, p.rot,
  p.type === 'button' ? { ...p.params, pressed: false } : p.type === 'chip' ? { ref: p.params.ref } : p.params];
const wireRow = w => {
  const row = [w.id, w.a.part, w.a.term, w.b.part, w.b.term];
  if (w.r !== undefined) row.push(w.via ?? null, w.r);
  else if (w.via !== undefined) row.push(w.via);
  return row;
};
// 有名字的芯片在行尾多一项名字；没名字的还是 8 项，旧链接照样能读。
export const packDef = d => {
  const row = [d.id, d.n, d.icon, d.color, d.pins.map(p => [p.part, p.term, p.side]), d.circuit.nextId,
    d.circuit.parts.map(partRow), d.circuit.wires.map(wireRow)];
  if (d.name) row.push(d.name);
  return row;
};

// 紧凑格式：{ v, n: nextId, p: [[id, type, x, y, rot, params]], w: [[id, aPart, aTerm, bPart, bTerm, via?, r?]], k?: [defRow] }。
// defRow = [id, n, icon, color, pins: [[part, term, side]], nextId, p, w, name?]。按钮一律记成松开；芯片零件 params 只有 ref。
// 自带模块（b 开头）的定义不写进 k，读的时候从自带表补齐。
export function packCircuit(c) {
  const out = { v: VERSION, n: c.nextId, p: c.parts.map(partRow), w: c.wires.map(wireRow) };
  const defs = Object.values(usedDefs(c)).filter(d => !isBuiltinId(d.id));
  if (defs.length) out.k = defs.map(packDef);
  return out;
}

const isInt = v => Number.isInteger(v);
const inBoard = (x, y) => isInt(x) && isInt(y) && x >= 0 && x <= BOARD.w && y >= 0 && y <= BOARD.h;
// 芯片内部坐标以芯片中心为原点。
const inLocal = (x, y) => isInt(x) && isInt(y) && Math.abs(x) <= BOARD.w && Math.abs(y) <= BOARD.h;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const idOk = (id, prefix, n) => typeof id === 'string' && new RegExp(`^${prefix}\\d+$`).test(id) && Number(id.slice(1)) < n;

// chips：已读出的芯片定义（芯片零件的 ref 要在里面）；opts.inner：芯片内部（坐标、禁止零件规则不同）。
function unpackPart(row, n, chips = null, { inner = false } = {}) {
  if (!Array.isArray(row) || row.length !== 6) return null;
  const [id, type, x, y, rot, params] = row;
  const at = inner ? inLocal : inBoard;
  if (!idOk(id, 'p', n) || !at(x, y) || ![0, 1, 2, 3].includes(rot) || !isObj(params)) return null;
  if (type === 'chip') {
    if (!chips) return null;
    const keys = Object.keys(params);
    if (keys.length !== 1 || keys[0] !== 'ref' || typeof params.ref !== 'string') return null;
    if (!inner && !Object.hasOwn(chips, params.ref)) return null;
    return { id, type, x, y, rot, params: { ref: params.ref } };
  }
  if (!Object.hasOwn(PARTS, type) || (inner && FORBIDDEN_IN_CHIP.has(type))) return null;
  for (const [k, v] of Object.entries(params)) if (!isValidParam(type, k, v)) return null;
  return { id, type, x, y, rot, params: { ...defaultParams(type), ...params } };
}

// 端点暂不校验（芯片内部要等所有定义读完），由调用方用 endsOk 校验。
function unpackWireRow(row, { inner = false } = {}, n = Infinity) {
  if (!Array.isArray(row) || row.length < 5 || row.length > 7) return null;
  const [id, ap, at, bp, bt, via, r] = row;
  if (inner ? !(typeof id === 'string' && /^w\d+$/.test(id)) : !idOk(id, 'w', n)) return null;
  if (![ap, at, bp, bt].every(v => typeof v === 'string') || (ap === bp && at === bt)) return null;
  const wire = { id, a: { part: ap, term: at }, b: { part: bp, term: bt } };
  if (via !== undefined && via !== null) {
    const ok = inner ? inLocal : inBoard;
    if (!Array.isArray(via) || !via.every(pt => Array.isArray(pt) && pt.length === 2 && ok(pt[0], pt[1]))) return null;
    wire.via = via.map(pt => [pt[0], pt[1]]);
  }
  if (row.length === 7) {
    if (typeof r !== 'number' || !Number.isFinite(r) || r <= 0) return null;
    wire.r = r;
  }
  return wire;
}

const termOk = (parts, chips, e) => parts.has(e.part) && partInfo(parts.get(e.part), chips).terms.includes(e.term);

function unpackWire(row, n, parts, chips) {
  const w = unpackWireRow(row, {}, n);
  if (!w || !termOk(parts, chips, w.a) || !termOk(parts, chips, w.b)) return null;
  return w;
}

const SIDES = ['l', 'r', 't', 'b'];

// 芯片定义表：任一定义不合法整张表作废（返回 null）。
// 返回「玩家定义 + 用到的自带定义」合并表。extraRefs：定义表外面（顶层零件）引用的编号，其中 b 开头的也从自带表补。
// 读的顺序：先逐条解析玩家定义（不查引用）→ 收集引用里的 b 编号从自带表取 → 用合并表统一校验。
export function unpackDefs(k, extraRefs = []) {
  if (!Array.isArray(k)) return null;
  const chips = {};
  for (const row of k) {
    if (!Array.isArray(row) || (row.length !== 8 && row.length !== 9)) return null;
    const [id, n, icon, color, pins, nextId, p, w, name] = row;
    if (row.length === 9 && (typeof name !== 'string' || !name || cleanName(name) !== name)) return null;
    if (typeof id !== 'string' || !/^k[A-Za-z0-9]{1,24}$/.test(id) || Object.hasOwn(chips, id)) return null;
    if (!isInt(n) || n < 1) return null;
    if (!isInt(icon) || icon < 0 || icon >= CHIP_ICONS.length) return null;
    if (!isInt(color) || color < 0 || color >= CHIP_COLORS.length) return null;
    if (!isInt(nextId) || nextId < 1 || !Array.isArray(pins) || !Array.isArray(p) || !Array.isArray(w)) return null;
    const parts = [];
    const ids = new Set();
    for (const r of p) {
      const part = unpackPart(r, nextId, chips, { inner: true });
      if (!part || ids.has(part.id)) return null;
      ids.add(part.id);
      parts.push(part);
    }
    const wires = [];
    const wids = new Set();
    for (const r of w) {
      const wire = unpackWireRow(r, { inner: true });
      if (!wire || wids.has(wire.id)) return null;
      wids.add(wire.id);
      wires.push(wire);
    }
    const ps = [];
    for (const pin of pins) {
      if (!Array.isArray(pin) || pin.length !== 3 || !pin.every(v => typeof v === 'string') || !SIDES.includes(pin[2])) return null;
      ps.push({ part: pin[0], term: pin[1], side: pin[2] });
    }
    chips[id] = { id, n, icon, color, pins: ps, circuit: { nextId, parts, wires } };
    if (name) chips[id].name = name;
  }
  const players = Object.values(chips);
  const refs = [...extraRefs];
  for (const def of players) for (const q of def.circuit.parts) if (q.type === 'chip') refs.push(q.params.ref);
  const builtins = builtinDefs(refs.filter(isBuiltinId));
  if (!builtins) return null;
  Object.assign(chips, builtins);
  if (hasCycle(chips)) return null;
  for (const def of players) {
    const parts = new Map(def.circuit.parts.map(q => [q.id, q]));
    for (const q of def.circuit.parts) if (q.type === 'chip' && !Object.hasOwn(chips, q.params.ref)) return null;
    for (const wire of def.circuit.wires) if (!termOk(parts, chips, wire.a) || !termOk(parts, chips, wire.b)) return null;
    const seen = new Set();
    for (const pin of def.pins) {
      const key = `${pin.part}.${pin.term}`;
      if (seen.has(key) || !termOk(parts, chips, pin)) return null;
      seen.add(key);
    }
  }
  return chips;
}

export function unpackCircuit(obj) {
  if (!isObj(obj) || (obj.v !== 1 && obj.v !== 2) || !isInt(obj.n) || obj.n < 1 || !Array.isArray(obj.p) || !Array.isArray(obj.w)) return null;
  let chips = null;
  if (obj.v === 2) {
    // 顶层芯片零件引用的编号：自带的要从自带表补齐。行格式不对的交给后面的 unpackPart 拒绝。
    const topRefs = [];
    for (const row of obj.p) if (Array.isArray(row) && row[1] === 'chip' && isObj(row[5]) && typeof row[5].ref === 'string') topRefs.push(row[5].ref);
    chips = unpackDefs(obj.k === undefined ? [] : obj.k, topRefs);
    if (!chips) return null;
  }
  const parts = new Map();
  for (const row of obj.p) {
    const p = unpackPart(row, obj.n, chips);
    if (!p || parts.has(p.id)) return null;
    parts.set(p.id, p);
  }
  const wires = [];
  const wireIds = new Set();
  for (const row of obj.w) {
    const w = unpackWire(row, obj.n, parts, chips);
    if (!w || wireIds.has(w.id)) return null;
    wireIds.add(w.id);
    wires.push(w);
  }
  const c = { rev: 0, topoRev: 0, nextId: obj.n, parts: [...parts.values()], wires };
  if (c.parts.some(p => p.type === 'chip')) {
    c.chips = chips;
    if (!chipBudget(c).ok) return null;
  }
  return c;
}

const toB64url = bytes => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));

const pipe = async (data, stream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeCircuit(c) {
  return toB64url(await pipe(JSON.stringify(packCircuit(c)), new CompressionStream('deflate-raw')));
}

export async function decodeCircuit(s) {
  try {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
    const bytes = await pipe(fromB64url(s), new DecompressionStream('deflate-raw'));
    return unpackCircuit(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

export function shareUrl(href, code) {
  return `${href.split('#')[0]}#c=${code}`;
}

// 请站点上的短链服务（workers/shortlink）把压缩码换成 /s/<id>。离线、本地开发、超时或返回异常都给 null，由调用方退回长链接。
export async function shortLink(origin, code, fetchFn = globalThis.fetch, timeoutMs = 4000) {
  try {
    const res = await fetchFn(`${origin}/s`, { method: 'POST', body: code, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const { id } = await res.json();
    return typeof id === 'string' && /^[A-Za-z0-9_-]{8,43}$/.test(id) ? `${origin}/s/${id}` : null;
  } catch {
    return null;
  }
}

export function codeFromHash(hash) {
  const m = /^#c=(.+)$/.exec(hash ?? '');
  return m ? m[1] : null;
}

// 老浏览器（如 iPadOS 15）没有 CompressionStream，既不能生成也不能打开分享链接。
export const canShare = () => typeof globalThis.CompressionStream === 'function';

// 复制链接。必须在点击回调里同步调用：Safari 只在用户手势当下允许写剪贴板，
// 所以优先把「还没算完的链接」直接交给 ClipboardItem。成功返回 true，任何失败返回 false，不抛异常。
export async function copyLink({ clipboard, ClipboardItem: Item } = {}, urlPromise) {
  try {
    if (clipboard?.write && Item) {
      await clipboard.write([new Item({ 'text/plain': urlPromise.then(u => new Blob([u], { type: 'text/plain' })) })]);
      return true;
    }
    if (!clipboard?.writeText) return false;
    await clipboard.writeText(await urlPromise);
    return true;
  } catch {
    return false;
  }
}
