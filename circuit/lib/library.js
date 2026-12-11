// 「我的芯片」库：定义数组 + 只因被嵌套才存着的隐藏定义 id。编号 next 只增不减。
// 自带模块（b 开头）的定义只由自带表管理，永远不进库；库里的玩家定义可以引用它们。
import { collectDefs } from './chips.js';
import { packDef, unpackDefs } from './share.js';
import { cleanName } from './chip-shape.js';
import { BUILTIN_CHIPS, isBuiltinId } from './builtin-chips.js';

export const LIBRARY_KEY = 'circuit.chips.v1';

export function emptyLibrary() {
  return { next: 1, chips: [], hidden: [] };
}

export function libraryDefs(lib) {
  return Object.fromEntries(lib.chips.map(d => [d.id, d]));
}

// 按编号取定义：先查自带表，再查库。
export function chipDefById(lib, id) {
  if (Object.hasOwn(BUILTIN_CHIPS, id)) return BUILTIN_CHIPS[id];
  return lib.chips.find(d => d.id === id);
}

export function visibleChips(lib) {
  const hidden = new Set(lib.hidden);
  return lib.chips.filter(d => !hidden.has(d.id)).sort((a, b) => a.n - b.n);
}

// defs：{ id: def }。已有的跳过；visibleId 进可见列表，其余新加的进 hidden。自带定义跳过，编号也不算。
export function addDefs(lib, defs, visibleId) {
  const have = new Set(lib.chips.map(d => d.id));
  const chips = [...lib.chips];
  let hidden = [...lib.hidden];
  let next = lib.next;
  for (const def of Object.values(defs ?? {})) {
    if (isBuiltinId(def.id)) continue;
    next = Math.max(next, def.n + 1);
    if (have.has(def.id)) continue;
    chips.push(def);
    have.add(def.id);
    if (def.id !== visibleId) hidden.push(def.id);
  }
  hidden = hidden.filter(id => id !== visibleId);
  return { next, chips, hidden };
}

// 删掉可见芯片 id；不再被任何可见芯片引用的隐藏定义一起删掉。
export function removeChip(lib, id) {
  if (isBuiltinId(id)) return lib;
  // 玩家定义可能经自带模块引用隐藏定义：用「自带表 + 库」算闭包，才不会误删。
  const all = { ...BUILTIN_CHIPS, ...libraryDefs(lib) };
  const visible = visibleChips(lib).map(d => d.id).filter(x => x !== id);
  const keep = new Set(visible);
  for (const v of visible) for (const k of Object.keys(collectDefs(all, v) ?? { [v]: true })) keep.add(k);
  const chips = lib.chips.filter(d => keep.has(d.id));
  const hidden = [...new Set([...lib.hidden.filter(h => keep.has(h)), ...(keep.has(id) ? [id] : [])])];
  return { next: lib.next, chips, hidden };
}

// 改库里一个芯片的名字；名字清空就回到编号。没有这个芯片、名字没变：原样返回。
export function renameInLibrary(lib, id, name) {
  if (isBuiltinId(id)) return lib;
  const clean = cleanName(name);
  const i = lib.chips.findIndex(d => d.id === id);
  if (i < 0 || (lib.chips[i].name ?? '') === clean) return lib;
  const { name: _old, ...rest } = lib.chips[i];
  const chips = [...lib.chips];
  chips[i] = clean ? { ...rest, name: clean } : rest;
  return { ...lib, chips };
}

const isInt = v => Number.isInteger(v);

// 读失败、格式不对、任一定义不合法：都当空库，不报错。
export function loadLibrary(storage) {
  try {
    const text = storage?.getItem(LIBRARY_KEY);
    if (typeof text !== 'string') return emptyLibrary();
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object' || !isInt(obj.next) || obj.next < 1 || !Array.isArray(obj.chips) || !Array.isArray(obj.hidden)) {
      return emptyLibrary();
    }
    const defs = unpackDefs(obj.chips.map(packDef));
    if (!defs) return emptyLibrary();
    const chips = obj.chips.map(d => defs[d.id]);
    // defs 里还有补进来的自带定义：hidden 只认库里真有的。
    const have = new Set(chips.map(d => d.id));
    const hidden = [...new Set(obj.hidden.filter(id => typeof id === 'string' && have.has(id)))];
    const next = Math.max(obj.next, ...chips.map(d => d.n + 1));
    return { next, chips, hidden };
  } catch {
    return emptyLibrary();
  }
}

export function saveLibrary(storage, lib) {
  try {
    if (!storage) return false;
    const chips = lib.chips.filter(d => !isBuiltinId(d.id));
    const hidden = lib.hidden.filter(id => !isBuiltinId(id));
    storage.setItem(LIBRARY_KEY, JSON.stringify({ next: lib.next, chips, hidden }));
    return true;
  } catch {
    return false;
  }
}
