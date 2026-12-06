// 「我的芯片」库：定义数组 + 只因被嵌套才存着的隐藏定义 id。编号 next 只增不减。
import { collectDefs } from './chips.js';
import { packDef, unpackDefs } from './share.js';
import { cleanName } from './chip-shape.js';

export const LIBRARY_KEY = 'circuit.chips.v1';

export function emptyLibrary() {
  return { next: 1, chips: [], hidden: [] };
}

export function libraryDefs(lib) {
  return Object.fromEntries(lib.chips.map(d => [d.id, d]));
}

export function visibleChips(lib) {
  const hidden = new Set(lib.hidden);
  return lib.chips.filter(d => !hidden.has(d.id)).sort((a, b) => a.n - b.n);
}

// defs：{ id: def }。已有的跳过；visibleId 进可见列表，其余新加的进 hidden。
export function addDefs(lib, defs, visibleId) {
  const have = new Set(lib.chips.map(d => d.id));
  const chips = [...lib.chips];
  let hidden = [...lib.hidden];
  let next = lib.next;
  for (const def of Object.values(defs ?? {})) {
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
  const all = libraryDefs(lib);
  const visible = visibleChips(lib).map(d => d.id).filter(x => x !== id);
  const keep = new Set(visible);
  for (const v of visible) for (const k of Object.keys(collectDefs(all, v) ?? { [v]: true })) keep.add(k);
  const chips = lib.chips.filter(d => keep.has(d.id));
  const hidden = [...new Set([...lib.hidden.filter(h => keep.has(h)), ...(keep.has(id) ? [id] : [])])];
  return { next: lib.next, chips, hidden };
}

// 改库里一个芯片的名字；名字清空就回到编号。没有这个芯片、名字没变：原样返回。
export function renameInLibrary(lib, id, name) {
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
    const hidden = [...new Set(obj.hidden.filter(id => typeof id === 'string' && Object.hasOwn(defs, id)))];
    const next = Math.max(obj.next, ...chips.map(d => d.n + 1));
    return { next, chips, hidden };
  } catch {
    return emptyLibrary();
  }
}

export function saveLibrary(storage, lib) {
  try {
    if (!storage) return false;
    storage.setItem(LIBRARY_KEY, JSON.stringify({ next: lib.next, chips: lib.chips, hidden: lib.hidden }));
    return true;
  } catch {
    return false;
  }
}
