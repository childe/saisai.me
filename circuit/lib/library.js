// 「我的芯片」库：定义数组 + 只因被嵌套才存着的隐藏定义 id。编号 next 只增不减。
import { collectDefs } from './chips.js';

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
