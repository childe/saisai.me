// 编辑器 state 与 reducer：撤销、元件栏上限、清空确认、模式切换。
import {
  createCircuit, addPart, movePart, rotatePart, removePart, setParam, addWire, removeWire, findPart,
  setWireVia, splitWire, resolveEnd,
} from './circuit.js';
import { wirePoints, nearestOnRoute } from './geometry.js';
import { createDamage, repair } from './damage.js';
import { chipOutputs } from './chip-output.js';
import { settleCircuit as settle, tickCircuit as tick, remapState, chipBudget, collectDefs } from './chips.js';
import { checkPack, packChip, unpackChip, packMessage, pinCandidates, defaultPins } from './pack.js';
import { emptyLibrary, libraryDefs, addDefs, removeChip, renameInLibrary } from './library.js';
import { cleanName } from './chip-shape.js';
import { createRelays } from './relay.js';
import { createMech, bindMagnet, unbindMagnet, moveWheel, releaseWheel } from './mech.js';
import { boundWheel } from './pose.js';
import { TASKS, evaluateTask, remainingPalette } from './tasks.js';

const HISTORY_MAX = 100;
// 找故障指认错了：讲规则，不描述读数（孩子可能量的不是该量的两端）。
const WRONG_HINT = '不是它。好的地方是 0 V，坏的地方才是 3 V。换一道再来';

function makeSpace(circuit, damage = createDamage()) {
  return { ...settle(circuit, damage, createRelays(), undefined, createMech()), history: [] };
}

// 从 n 个变体里均匀选一个，排除上一个（prev），让「重来」换一道题。
export function pickVariant(n, prev, rng = Math.random) {
  if (n <= 1) return 0;
  if (!(prev >= 0 && prev < n)) return Math.floor(rng() * n);
  const k = Math.floor(rng() * (n - 1));
  return k >= prev ? k + 1 : k;
}

const variantsOf = task => task.variants ?? [null];

function makeTaskSpace(index, prev = -1) {
  const task = TASKS[index];
  const variants = variantsOf(task);
  const variantIndex = pickVariant(variants.length, prev);
  const variant = variants[variantIndex];
  const progress = task.initProgress();
  const space = { ...makeSpace(task.preset(variant)), index, variantIndex, variant, progress, passed: false, hint: null };
  return evaluate(space);
}

function evaluate(space) {
  const r = evaluateTask(TASKS[space.index], space.progress, space);
  return { ...space, progress: r.progress, hint: r.hint, passed: space.passed || r.passed };
}

export function createEditor() {
  return {
    mode: 'free',
    style: 'cartoon',
    muted: false,
    selection: null,
    confirmClear: false,
    pendingLoad: null, // 等确认后要载入自由搭建的电路（转速表示例）；为空时确认框是普通的清空 / 重来
    free: makeSpace(createCircuit()),
    task: makeTaskSpace(0),
    library: emptyLibrary(),
    boxing: false,
    packDraft: null,
    peek: [],
    notice: null,
  };
}

// 提示一句话：seq 每次加 1，同一句话连说两次也能被看到。
const withNotice = (state, text) => ({ ...state, notice: { text, seq: (state.notice?.seq ?? 0) + 1 } });
const TOO_BIG = '模块太大了';
const CHIP_UI_OFF = { boxing: false, packDraft: null, peek: [] };
const reverseMap = idMap => idMap.map(([a, b]) => [b, a]);

export function activeSpace(state) {
  return state.mode === 'task' ? state.task : state.free;
}

function withSpace(state, space, extra = {}) {
  const s = state.mode === 'task' ? evaluate(space) : space;
  return { ...state, [state.mode]: s, ...extra };
}

// 提交一次电路改动：推入撤销栈（coalesce 时不推），然后 settle。
// 撤销栈条目 { circuit, idMap }：idMap 是撤销这一步时迁移运行状态用的映射（打包、拆开才有）。
// idMap：这一步本身的 id 映射，settle 前先把运行状态迁过去；undoMap：撤销时用的反向映射。
function commit(state, circuit, { coalesce = false, extra = {}, damage, idMap = null, undoMap = null } = {}) {
  const space = activeSpace(state);
  if (circuit === space.circuit) return state;
  let history = space.history;
  if (!coalesce) {
    history = [...history, { circuit: space.circuit, idMap: undoMap }];
    if (history.length > HISTORY_MAX) history = history.slice(history.length - HISTORY_MAX);
  }
  const st = remapState({ damage: damage ?? space.damage, relays: space.relays, caps: space.caps, mech: space.mech }, idMap);
  const ws = settle(circuit, st.damage, st.relays, st.caps, st.mech);
  return withSpace(state, { ...space, ...ws, history }, extra);
}

const currentTask = state => (state.mode === 'task' ? TASKS[state.task.index] : null);

// lockPreset 的关卡里，预置的元件和导线不能改。
const lockedPart = (task, c, id) => !!task?.lockPreset && !!c.parts.find(p => p.id === id)?.preset;
const lockedWire = (task, c, id) => !!task?.lockPreset && !!c.wires.find(w => w.id === id)?.preset;

// 换个变体重开本关；history 清空，不能撤销回旧题（否则可以排除法过关）。
// patch：换题后要留在 progress 里的东西（猜模块的「错了几个」）。
function restartTask(state, space, task, patch = {}) {
  const c = space.circuit;
  const variants = variantsOf(task);
  const variantIndex = pickVariant(variants.length, space.variantIndex);
  const variant = variants[variantIndex];
  const base = task.preset(variant);
  const fresh = { ...base, rev: c.rev + 1, topoRev: c.topoRev + 1, nextId: Math.max(base.nextId, c.nextId) };
  const next = {
    ...space, ...settle(fresh, createDamage(), createRelays(), undefined, createMech()), history: [],
    variantIndex, variant, progress: { ...task.initProgress(), ...patch }, passed: false, hint: null,
  };
  return withSpace(state, next, { confirmClear: false, pendingLoad: null, selection: null, peek: [] });
}

// 松开电路里所有按住的按钮（只换 parts 数组，没有按住的就原样返回）
const releaseButtons = parts => (parts.some(p => p.type === 'button' && p.params.pressed)
  ? parts.map(p => (p.type === 'button' && p.params.pressed ? { ...p, params: { ...p.params, pressed: false } } : p))
  : parts);

const sameSelection = (a, b) => (a === b) || (!!a && !!b && a.kind === b.kind && a.id === b.id);

export function reduce(state, action) {
  const space = activeSpace(state);
  const c = space.circuit;
  const task = currentTask(state);
  switch (action.type) {
    case 'setMode':
      if (action.mode !== 'free' && action.mode !== 'task') return state;
      if (action.mode === state.mode) return state;
      {
        // 手指抬起时的 release 只发给当前空间；离开前先松开这边按住的按钮，不进历史
        const left = state.mode;
        const sp = state[left];
        const parts = releaseButtons(sp.circuit.parts);
        const out = { ...state, mode: action.mode, selection: null, confirmClear: false, pendingLoad: null, ...CHIP_UI_OFF };
        if (parts === sp.circuit.parts) return out;
        const circuit = { ...sp.circuit, parts, rev: sp.circuit.rev + 1, topoRev: sp.circuit.topoRev + 1 };
        // 重新 settle 但保留损坏和继电器状态
        return { ...out, [left]: { ...sp, ...settle(circuit, sp.damage, sp.relays, sp.caps, sp.mech) } };
      }
    case 'setStyle':
      if (action.style !== 'cartoon' && action.style !== 'symbol') return state;
      if (action.style === state.style) return state;
      return { ...state, style: action.style };
    case 'toggleMute':
      return { ...state, muted: !state.muted };
    case 'place': {
      if (task && !(remainingPalette(task, c)[action.partType] > 0)) return state;
      const params = task?.defaults?.[action.partType] ?? {};
      const r = addPart(c, action.partType, action.x, action.y, params);
      if (!r.id) return state;
      // 磁铁放在转轮边上就粘上，和放下是同一条撤销记录。
      const placed = action.partType === 'magnet' ? bindMagnet(r.circuit, space.mech, r.id) : r.circuit;
      return commit(state, placed, { extra: { selection: { kind: 'part', id: r.id } } });
    }
    case 'move': {
      // 挪动、旋转预置元件会让端点重合，等于偷偷接线。
      if (lockedPart(task, c, action.id)) return state;
      const p = findPart(c, action.id);
      let next;
      if (p?.type === 'wheel') next = moveWheel(c, p.id, action.x, action.y);
      else if (boundWheel(c, p)) next = unbindMagnet(c, space.mech, p.id, action.x, action.y);
      else next = movePart(c, action.id, action.x, action.y);
      return commit(state, next, { coalesce: !!action.coalesce });
    }
    case 'drop':
      // 拖动磁铁后松手：落在转轮边上就粘上，和前面的拖动合成一条撤销记录。
      return commit(state, bindMagnet(c, space.mech, action.id), { coalesce: !!action.coalesce });
    case 'rotate': {
      if (lockedPart(task, c, action.id)) return state;
      const t = findPart(c, action.id)?.type;
      if (t === 'wheel') return state;
      return commit(state, rotatePart(c, action.id));
    }
    case 'connect': {
      // 两端可以是端点，也可以是导线上的一点（先分割）；任一步失败，整个动作作废。
      const { from, to } = action;
      if (task?.answer?.kind === 'predict') return state; // 预测题不许接线，免得绕过开关偷看读数
      if (lockedWire(task, c, from?.wire) || lockedWire(task, c, to?.wire)) return state;
      if (from?.wire !== undefined && from.wire === to?.wire) return state;
      const r1 = resolveEnd(c, from);
      const r2 = r1 && resolveEnd(r1.circuit, to);
      const r = r2 && addWire(r2.circuit, r1.end, r2.end, action.via);
      return r ? commit(state, r.circuit) : state;
    }
    case 'splitWire': {
      const w = c.wires.find(x => x.id === action.id);
      if (lockedWire(task, c, action.id)) return state;
      const pts = w && wirePoints(c, w);
      if (!pts) return state;
      const s = splitWire(c, w.id, nearestOnRoute(pts, action.at).P);
      if (!s) return state;
      return commit(state, s.circuit, { extra: { selection: { kind: 'part', id: s.node } } });
    }
    case 'setWireVia':
      return commit(state, setWireVia(c, action.id, action.via), { coalesce: !!action.coalesce });
    case 'toggle': {
      const p = findPart(c, action.id);
      if (p?.type === 'switch') return commit(state, setParam(c, p.id, 'closed', !p.params.closed));
      if (p?.type === 'dpdt') return commit(state, setParam(c, p.id, 'to', p.params.to === 'a' ? 'b' : 'a'));
      if (p?.type === 'spdt') return commit(state, setParam(c, p.id, 'to', p.params.to === 'a' ? 'b' : 'a'));
      return state;
    }
    case 'press':
    case 'release': {
      // 按钮按住不进撤销历史；预置锁定的按钮也能按
      const p = findPart(c, action.id);
      if (p?.type !== 'button') return state;
      return commit(state, setParam(c, p.id, 'pressed', action.type === 'press'), { coalesce: true });
    }
    case 'setParam': {
      const p = findPart(c, action.id);
      if (!p || lockedPart(task, c, p.id)) return state;
      if (task?.locked?.[p.type]?.includes(action.key)) return state;
      return commit(state, setParam(c, action.id, action.key, action.value), { coalesce: !!action.coalesce });
    }
    case 'deletePart': {
      if (lockedPart(task, c, action.id)) return state;
      const sel = sameSelection(state.selection, { kind: 'part', id: action.id }) ? null : state.selection;
      // 删转轮：粘在上面的磁铁先按实际姿态变成自由磁铁，留在原地。
      const base = findPart(c, action.id)?.type === 'wheel' ? releaseWheel(c, space.mech, action.id) : c;
      return commit(state, removePart(base, action.id), { extra: { selection: sel } });
    }
    case 'deleteWire': {
      if (lockedWire(task, c, action.id)) return state;
      const sel = sameSelection(state.selection, { kind: 'wire', id: action.id }) ? null : state.selection;
      return commit(state, removeWire(c, action.id), { extra: { selection: sel } });
    }
    case 'repair': {
      const d = repair(space.damage, action.id);
      if (d === space.damage) return state;
      return withSpace(state, { ...space, ...settle(c, d, space.relays, space.caps, space.mech) });
    }
    case 'repairChip': {
      // 模块里烧坏的零件一次全换新；和单个零件的换新一样不进撤销历史。
      const broken = chipOutputs(c, space.result, space.damage).get(action.id)?.broken ?? [];
      if (!broken.length) return state;
      const d = broken.reduce(repair, space.damage);
      return withSpace(state, { ...space, ...settle(c, d, space.relays, space.caps, space.mech) });
    }
    case 'select': {
      const target = action.target ? { kind: action.target.kind, id: action.target.id } : null;
      if (sameSelection(target, state.selection)) return state;
      return { ...state, selection: target };
    }
    case 'undo': {
      if (!space.history.length) return state;
      const entry = space.history[space.history.length - 1];
      const snap = entry.circuit;
      // 按钮不跟着撤销走：恢复出来的快照里一律是松开的
      const released = releaseButtons(snap.parts);
      const restored = { ...snap, parts: released, rev: c.rev + 1, topoRev: c.topoRev + 1, nextId: Math.max(snap.nextId, c.nextId) };
      const st = remapState({ damage: space.damage, relays: space.relays, caps: space.caps, mech: space.mech }, entry.idMap);
      const ws = settle(restored, st.damage, st.relays, st.caps, st.mech);
      return withSpace(state, { ...space, ...ws, history: space.history.slice(0, -1) }, { selection: null });
    }
    case 'askClear':
      if (state.confirmClear && !state.pendingLoad) return state;
      return { ...state, confirmClear: true, pendingLoad: null };
    case 'cancelClear':
      return state.confirmClear || state.pendingLoad ? { ...state, confirmClear: false, pendingLoad: null } : state;
    case 'openExample': {
      // 打开示例：切到自由搭建；电路是空的直接载入，否则先问一声（和清空同一个确认框）。
      if (!action.circuit || typeof action.circuit !== 'object') return state;
      const free = reduce(state, { type: 'setMode', mode: 'free' });
      if (!free.free.circuit.parts.length) return reduce(free, { type: 'loadShared', circuit: action.circuit });
      return { ...free, confirmClear: true, pendingLoad: action.circuit };
    }
    case 'confirmClear': {
      if (!state.confirmClear) return state;
      if (state.pendingLoad && state.mode === 'free') return reduce(state, { type: 'loadShared', circuit: state.pendingLoad });
      if (task) return restartTask(state, space, task);
      const base = createCircuit();
      const fresh = { ...base, rev: c.rev + 1, topoRev: c.topoRev + 1, nextId: Math.max(base.nextId, c.nextId) };
      const history = [...space.history, { circuit: c, idMap: null }].slice(-HISTORY_MAX);
      return withSpace(state, { ...space, ...settle(fresh, createDamage(), createRelays(), undefined, createMech()), history }, { confirmClear: false, pendingLoad: null, selection: null });
    }
    case 'loadShared': {
      // 打开分享链接：换掉自由搭建的电路，撤销栈清空；小任务那边不动。
      if (!action.circuit || typeof action.circuit !== 'object') return state;
      const old = state.free.circuit;
      const circuit = { ...action.circuit, rev: old.rev + 1, topoRev: old.topoRev + 1 };
      return { ...state, mode: 'free', free: makeSpace(circuit), selection: null, confirmClear: false, pendingLoad: null, ...CHIP_UI_OFF };
    }
    case 'submitAnswer': {
      if (space.passed) return state; // 过关后再答不改结果
      const r = task?.submit?.(space.progress, action.value, space);
      if (!r) return state;
      const ev = evaluate({ ...space, progress: r.progress });
      return { ...state, task: { ...ev, hint: ev.hint ?? r.hint } };
    }
    case 'accuse': {
      if (!task?.accuse || !action.target || space.passed) return state;
      const verdict = task.accuse(space.progress, action.target, space);
      if (verdict === 'right') return withSpace(state, { ...space, progress: { ...space.progress, found: true } });
      if (verdict !== 'wrong') return state;
      const next = restartTask(state, space, task);
      return { ...next, task: { ...next.task, hint: WRONG_HINT } };
    }
    case 'guessPick': {
      const { slot, key } = action;
      if (!task?.guess || space.passed) return state;
      if (!Number.isInteger(slot) || slot < 0 || slot >= task.guess.labels.length) return state;
      if (!task.guess.options.some(o => o.key === key) || space.progress.picks[slot] === key) return state;
      const picks = space.progress.picks.map((k, i) => (i === slot ? key : k));
      return withSpace(state, { ...space, progress: { ...space.progress, picks, wrong: null } });
    }
    case 'guessSubmit': {
      if (!task?.guess || space.passed || space.progress.picks.some(k => k === null)) return state;
      const wrong = space.progress.picks.filter((k, i) => k !== space.variant[i]).length;
      if (wrong) return restartTask(state, space, task, { wrong });
      return withSpace(state, { ...space, progress: { ...space.progress, solved: true } });
    }
    case 'chooseTask': {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= TASKS.length) return state;
      // 重选当前这关等于换一道题，排除现在这个变体。
      const prev = action.index === state.task.index ? state.task.variantIndex : -1;
      return { ...state, task: makeTaskSpace(action.index, prev), selection: state.mode === 'task' ? null : state.selection, peek: state.mode === 'task' ? [] : state.peek };
    }
    case 'nextTask': {
      if (state.task.index >= TASKS.length - 1) return state;
      return reduce(state, { type: 'chooseTask', index: state.task.index + 1 });
    }
    case 'setLibrary':
      if (!action.library || action.library === state.library) return state;
      return { ...state, library: action.library };
    case 'startBox':
      if (state.mode !== 'free' || state.boxing) return state;
      return { ...state, boxing: true, packDraft: null, selection: null };
    case 'cancelBox':
      if (!state.boxing && !state.packDraft) return state;
      return { ...state, boxing: false, packDraft: null };
    case 'boxDrawn': {
      if (state.mode !== 'free' || !state.boxing || !action.rect) return state;
      const check = checkPack(c, action.rect);
      // 没有穿框导线也先打开面板：玩家可以点框里的接线点加引脚。
      if (!check.ok && check.reason !== 'noPins') return withNotice({ ...state, packDraft: null }, packMessage(c, check));
      return { ...state, packDraft: { rect: action.rect, n: state.library.next, extra: defaultPins(c, action.rect) } };
    }
    case 'renameChip': {
      // 改名只改芯片定义的名字：作品里所有这个芯片、我的芯片库一起变。能撤销。
      if (state.mode !== 'free') return state;
      const def = c.chips?.[action.id];
      if (!def) return state;
      const name = cleanName(action.name);
      if ((def.name ?? '') === name) return state;
      const { name: _old, ...rest } = def;
      const next = name ? { ...rest, name } : rest;
      const circuit = { ...c, rev: c.rev + 1, chips: { ...c.chips, [action.id]: next } };
      return commit(state, circuit, { extra: { library: renameInLibrary(state.library, action.id, name) } });
    }
    case 'togglePin': {
      const d = state.packDraft;
      if (state.mode !== 'free' || !d) return state;
      const cand = pinCandidates(c, d.rect).find(p => p.part === action.part && p.term === action.term);
      if (!cand || cand.auto) return state;
      const has = d.extra.some(p => p.part === action.part && p.term === action.term);
      const extra = has
        ? d.extra.filter(p => !(p.part === action.part && p.term === action.term))
        : [...d.extra, { part: action.part, term: action.term }];
      return { ...state, packDraft: { ...d, extra } };
    }
    case 'pack': {
      if (state.mode !== 'free' || !state.packDraft || typeof action.id !== 'string') return state;
      const r = packChip(c, state.packDraft.rect, { id: action.id, n: state.library.next, icon: action.icon ?? 0, color: action.color ?? 0, name: action.name }, state.packDraft.extra ?? []);
      if (r.error) return withNotice(state, packMessage(c, r.error));
      const library = addDefs(state.library, collectDefs(r.circuit.chips, action.id), action.id);
      return commit(state, r.circuit, {
        idMap: r.idMap, undoMap: reverseMap(r.idMap),
        extra: { selection: { kind: 'part', id: r.inst }, boxing: false, packDraft: null, library },
      });
    }
    case 'unpack': {
      if (state.mode !== 'free') return state;
      const r = unpackChip(c, action.id);
      if (r.error) return withNotice(state, packMessage(c, r.error));
      return commit(state, r.circuit, { idMap: r.idMap, undoMap: reverseMap(r.idMap), extra: { selection: null, peek: [] } });
    }
    case 'placeChip': {
      if (state.mode !== 'free') return state;
      const defs = collectDefs(libraryDefs(state.library), action.ref);
      if (!defs) return state;
      const id = `p${c.nextId}`;
      const part = { id, type: 'chip', x: action.x, y: action.y, rot: 0, params: { ref: action.ref } };
      const next = {
        ...c, rev: c.rev + 1, topoRev: c.topoRev + 1, nextId: c.nextId + 1,
        parts: [...c.parts, part], chips: { ...(c.chips ?? {}), ...defs },
      };
      if (!chipBudget(next).ok) return withNotice(state, TOO_BIG);
      return commit(state, next, { extra: { selection: { kind: 'part', id } } });
    }
    case 'collectChip': {
      if (state.mode !== 'free') return state;
      const p = findPart(c, action.id);
      if (p?.type !== 'chip') return state;
      const defs = collectDefs(c.chips, p.params.ref);
      if (!defs) return state;
      if (!chipBudget({ chips: defs, parts: [p], wires: [] }).ok) return withNotice(state, TOO_BIG);
      const library = addDefs(state.library, defs, p.params.ref);
      return { ...state, library };
    }
    case 'peekChip':
      if (!c.chips || !Object.hasOwn(c.chips, action.ref)) return state;
      if (task?.guess && !space.passed) return state; // 猜出来之前不许打开
      return { ...state, peek: [...state.peek, action.ref] };
    case 'peekBack':
      if (!state.peek.length) return state;
      return { ...state, peek: state.peek.slice(0, -1) };
    case 'peekClose':
      if (!state.peek.length) return state;
      return { ...state, peek: [] };
    case 'deleteLibraryChip': {
      const library = removeChip(state.library, action.id);
      return { ...state, library };
    }
    case 'tick': {
      const ws = tick(space, action.dt);
      if (ws === space) return state;
      return withSpace(state, { ...space, ...ws });
    }
    default:
      return state;
  }
}
