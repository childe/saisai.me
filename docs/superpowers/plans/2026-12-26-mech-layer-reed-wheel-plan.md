# 机械层第一阶段（磁铁、干簧管、指南针、转轮）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `circuit/` 电路实验室里加入磁铁、干簧管、指南针、转轮 4 个元件，打通「电 ↔ 磁 ↔ 机械」，并提供一键打开的「转速表示例」。

**Architecture:** 机械状态（每个转轮的转角、干簧管接通集合）作为工作区 `ws.mech` 并入引擎，与继电器、电容并列：`settle` 用磁铁实际位置算干簧管集合并传给 `solve`；`tick` 在有转轮转动时拆成 ≤10° 的子步，每个子步依次推进转角 → 更新干簧管（变了就 settle）→ 推进损坏/继电器/电容。所有「机械元件实际姿态」只由 `lib/pose.js` 的 `mechPose` 给出，绘制、命中、拖动、距离判断全部共用。指南针无状态，由 `lib/compass.js` 按毕奥–萨伐尔有限长导线公式在画图时算目标角，视图层做平滑。

**Tech Stack:** 原生 ES modules（浏览器 + Node 26），测试用 `node:test` + `node:assert/strict`，无第三方依赖，SVG 字符串绘制。

**Spec:** `/Users/jialiu/Projects/saisai.me/.worktrees/20261225-170709-mech-layer-reed-wheel/docs/superpowers/specs/2026-12-26-mech-layer-reed-wheel-design.md`（执行者必须同时读 spec，本计划只写 spec 没有替你定下来的决定）

## Global Constraints

- 所有命令在 worktree `/Users/jialiu/Projects/saisai.me/.worktrees/20261225-170709-mech-layer-reed-wheel` 下执行；测试命令：`cd circuit && node --test test/`（现有 550 个测试必须保持全绿）。
- 不引入任何依赖、不访问网络、不在 `app.js`、`lib/library.js` 以外碰浏览器存储（`test/static.test.js` 会检查）。
- 注释、界面文字用中文，风格跟现有文件一致（每个文件顶部一行职责注释）。
- 新类型名固定为 `magnet`、`reed`、`compass`、`wheel`；`PART_TYPES` 末尾按这个顺序追加。
- 距离阈值（格，元件中心欧氏距离）：干簧管接通 `≤ 1.5`、已接通时 `> 2` 才断开；转轮被中心 `≤ 3` 格内最近的风扇带动（同距离取 id 数字小的）；磁铁放下时距轮心 `≤ 2` 且 `> 0` 才粘上，`d ≤ 1.5` 取 `r = 1`，否则 `r = 2`；指南针受 `≤ 4` 格内磁铁影响。
- 转速（圈/秒）`= clamp(V / 5, -1, 1)`，`V = result.parts[motor.id].v`；无惯性。
- 子步数 `n = max(1, ceil(dt × 1 × 360 / 10))`（上限转速下每子步 ≤ 10°；`dt = 0.1` → 4，`dt = 1/60` → 1），只在有转轮转速非 0 时拆。
- 角度约定：单位度，画面坐标（x 向右、y 向下），正角 = 画面上顺时针，`0°` = 指向 +x；与 SVG `rotate(deg)` 同向。风扇电压为正时转轮正转。
- 磁铁参数：`wheel`（`''` 或 `p<数字>`）、`r`（1 或 2）、`ang`（0–359 整数）；分享零件行仍是 6 列。
- 转角不进分享、不进撤销记录；编辑和撤销时保留，转轮被删时丢弃。
- 4 个新元件全部加入 `FORBIDDEN_IN_CHIP`。
- 视觉改动合并前必须发预览 artifact 给用户确认（Task 11）。
- 每个任务结束时 `cd circuit && node --test test/` 全绿后再 commit；commit 作者不得是公司身份（GitHub 仓库）。

## Review Focus

1. 磁铁 `wheel` 参数指向一个已经不存在或不是转轮的零件（撤销/编辑留下的脏状态）：应当当作自由磁铁、用存的 `x, y` 和 `rot`，不抛异常、不出 NaN。→ Task 2 测试 `mechPose falls back to free pose when the bound wheel is missing`。
2. 风扇同距离并列时按 id 数字比较：`p9` 必须比 `p10` 小（字符串比较会选错）。→ Task 2 测试 `driverOf breaks ties by numeric id`。
3. 风扇接 100 节电池（约 140V）：转速封顶 1 圈/秒，子步数仍只由 `dt` 决定，不爆炸。→ Task 3 测试 `100-cell fan still spins at most 1 rev/s`。
4. 电路求解失败（`result.ok === false`）时：转轮不转、指南针只受地磁和磁铁影响、角度有限。→ Task 3 测试 `wheels freeze while result is not ok`、Task 7 测试 `compass ignores wires when result is not ok`。
5. 含模块（芯片）的电路里放顶层磁铁和干簧管：展开后 id 不变，干簧管照常被磁铁接通。→ Task 3 测试 `reed next to a chip still closes by a top-level magnet`。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `circuit/lib/parts.js`（改） | 新元件定义、机械常数（`PHYS`）、`isValidParam` 支持 `pattern` |
| `circuit/lib/pose.js`（新） | `mechPose`、`boundWheel`：机械元件实际姿态，唯一入口，无其他依赖 |
| `circuit/lib/mech.js`（新） | 机械状态：创建/清理、干簧管集合（含回差）、风扇带动、转角推进、子步数；绑定编辑（放下粘上、拖走解绑、移动转轮、删除转轮释放磁铁） |
| `circuit/lib/solve.js`（改） | `opts.reeds`、`result.reedKey`、无端点元件读数为 0 |
| `circuit/lib/engine.js`（改） | `settle` 第 5 参 `mech`；`tick` 子步 |
| `circuit/lib/chips.js`（改） | `FORBIDDEN_IN_CHIP`；`settleCircuit`/`tickCircuit` 透传 `mech` |
| `circuit/lib/circuit.js`（改） | `setPartFields` |
| `circuit/lib/editor.js`（改） | 所有 settle 带 `mech`；`place`/`move`/`drop`/`deletePart`/`rotate`/`openExample`/确认流程 |
| `circuit/lib/tachometer.js`（新） | `tachometerPreset()`：参考摆法 = 转速表示例 |
| `circuit/lib/share.js`（改） | 磁铁 `wheel` 引用的整份校验 |
| `circuit/lib/compass.js`（新） | `compassTarget`、`smoothAngle` |
| `circuit/lib/drawings.js`（改） | 4 个新元件两种画法、`drawBelt` |
| `circuit/lib/viewmodel.js`（改） | `partVisual` 第 6 参 `mech`：干簧管 `vis.on` |
| `circuit/lib/specs.js`（改，Task 1） | 4 个新元件规格；无端点元件没有实时读数 |
| `circuit/lib/geometry.js`（改） | `hitTest` 第 5 参 `mech`，机械元件按姿态命中 |
| `circuit/view.js`、`circuit/app.js`（改） | 按姿态绘制、传动带、指针平滑、拖动/放下、示例入口与确认框 |
| `circuit/test/*`（新/改） | 见各任务 |

---

### Task 1: 元件目录、参数校验、模块禁用、规格面板

**Files:**
- Modify: `circuit/lib/parts.js`
- Modify: `circuit/lib/chips.js:7-9`
- Modify: `circuit/lib/specs.js`（4 个新元件的规格与读数规则，本任务一次写成最终形态）
- Modify: `circuit/test/specs.test.js`
- Modify: `circuit/test/circuit.test.js:8`、`circuit/test/node-solve.test.js:27`（17 → 21）
- Test: `circuit/test/parts-mech.test.js`（新）

**Interfaces:**
- Produces:
  - `PHYS.REED_ON_D = 1.5`、`PHYS.REED_OFF_D = 2`、`PHYS.WHEEL_DRIVE_D = 3`、`PHYS.MAGNET_STICK_D = 2`、`PHYS.WHEEL_V_PER_REV = 5`、`PHYS.WHEEL_MAX_REV = 1`、`PHYS.WHEEL_STEP_DEG = 10`
  - `PARTS.magnet = { label: '磁铁', terms: [], termPos: {}, groups: [], params: { wheel: { default: '', pattern: /^(p\d+)?$/ }, r: { default: 2, options: [1, 2] }, ang: { default: 0, min: 0, max: 359, int: true } }, lever: false, mech: true, body: { x0: -1, x1: 1, y0: -0.4, y1: 0.4 } }`
  - `PARTS.reed = { label: '干簧管', ...two('a', 'b'), params: {}, lever: false }`
  - `PARTS.compass = { label: '指南针', terms: [], termPos: {}, groups: [], params: {}, lever: false, mech: true, body: { x0: -1, x1: 1, y0: -1, y1: 1 } }`
  - `PARTS.wheel = { label: '转轮', terms: [], termPos: {}, groups: [], params: {}, lever: false, mech: true, body: { x0: -2.2, x1: 2.2, y0: -2.2, y1: 2.2 } }`
  - `isValidParam(type, key, value)`：参数定义带 `pattern` 时，`typeof value === 'string' && pattern.test(value)`
  - `FORBIDDEN_IN_CHIP` 含 4 个新类型
  - `PHYS.WHEEL_V_EPS = 1e-6`（风扇端电压绝对值低于它按 0 算，吸收求解器 `GMIN` 对地电导留下的残余电压，见 Task 2 `wheelSpeed`）
  - `SPECS.magnet / reed / compass / wheel`：`[['工作', 文案]]`，文案取 spec「元件栏与规格面板」原文；干簧管再加 `['电阻', `接通时 ${formatOhms(PHYS.R_CLOSED)}，断开时不导电`]`，数值用 `PHYS` 常数拼。转轮文案里的「5V」「1 圈」从 `PHYS.WHEEL_V_PER_REV × PHYS.WHEEL_MAX_REV`、`PHYS.WHEEL_MAX_REV` 拼出（Task 5 若降上限，文案自动跟上）
  - `readingText`：`magnet`、`compass`、`wheel` 返回 `null`（判断条件写成「`PARTS[type]?.terms.length === 0`」，与 `display`、`node` 并列）

- [ ] **Step 1: 写失败测试 `test/parts-mech.test.js`**

```js
test('mechanical parts are appended to the palette in order', () => {
  assert.deepEqual(PART_TYPES.slice(-4), ['magnet', 'reed', 'compass', 'wheel']);
  for (const t of ['magnet', 'compass', 'wheel']) { assert.deepEqual(PARTS[t].terms, []); assert.deepEqual(PARTS[t].groups, []); }
  assert.deepEqual(PARTS.reed.terms, ['a', 'b']);
});
test('magnet params validate wheel / r / ang', () => {
  assert.ok(isValidParam('magnet', 'wheel', '')); assert.ok(isValidParam('magnet', 'wheel', 'p12'));
  for (const v of ['x', 'p', 'w3', 3, null]) assert.equal(isValidParam('magnet', 'wheel', v), false);
  assert.ok(isValidParam('magnet', 'r', 1)); assert.equal(isValidParam('magnet', 'r', 3), false);
  assert.ok(isValidParam('magnet', 'ang', 359)); for (const v of [360, -1, 1.5]) assert.equal(isValidParam('magnet', 'ang', v), false);
  assert.deepEqual(defaultParams('magnet'), { wheel: '', r: 2, ang: 0 });
});
test('mechanical parts cannot go into a chip', () => {
  for (const t of ['magnet', 'reed', 'compass', 'wheel']) assert.ok(FORBIDDEN_IN_CHIP.has(t));
});
```

```js
// specs.test.js 追加（同时把 import 改成 `import { PART_TYPES, PARTS, defaultParams } from '../lib/parts.js'`）
test('mechanical parts have specs and only reed has a live reading', () => {
  // row('magnet','工作') 含 '1.5 格'、'指南针'、'转轮'；row('reed','工作') 含 '1.5'、'2 格'；row('reed','电阻') 含 '接通时'；
  // row('compass','工作') 含 '竖着'；row('wheel','工作') 含 '3 格'、'每秒 1 圈'
  // readingText(magnet/compass/wheel, …) === null；readingText(reed, {v:0,i:0,p:0}, true) !== null
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/parts-mech.test.js` → FAIL（`PART_TYPES.slice(-4)` 不等）。
- [ ] **Step 3: 实现**：按 Interfaces 改 `parts.js`（`PART_TYPES` 注释改为「电源｜开关｜用电器｜电阻和保护｜电表｜磁和机械」）、`chips.js`；把两处 `PART_TYPES.length, 17` 改成 21。另外两处让本任务可独立提交：
  - `test/specs.test.js` 的 `every part type has a resistance row` 循环改成 `PART_TYPES.filter(t => PARTS[t].terms.length)`，并补 `PARTS` 导入（无端点元件不接电路、没有电阻行；干簧管有两个端点，靠本任务写的 `SPECS.reed` 电阻行通过；这是最终形态，不要临时排除干簧管）。
  - `lib/drawings.js` 的 `DRAW` 给 4 个类型加占位画法（一个 `<rect>`），Task 8 替换。
- [ ] **Step 4: 全量测试**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: Commit**：`git add circuit && git commit -m "feat(circuit): 机械元件目录与参数校验"`

---

### Task 2: 实际姿态与机械状态核心（`pose.js`、`mech.js` 前半）

**Files:**
- Create: `circuit/lib/pose.js`
- Create: `circuit/lib/mech.js`
- Test: `circuit/test/mech.test.js`（新）

**Interfaces:**
- Consumes: Task 1 的 `PHYS.*`、`PARTS`
- Produces（`pose.js`，不 import 除 `parts.js` 以外的模块）:
  - `boundWheel(circuit, part) -> wheelPart | null`：`part.type === 'magnet'` 且 `params.wheel` 非空且 `circuit.parts` 里有这个 id 且类型是 `wheel` 时返回该转轮
  - `mechPose(circuit, mech, part) -> { x: number, y: number, deg: number }`：
    - 绑定磁铁：`θ = ang + A`，`x = W.x + r·cos θ`，`y = W.y + r·sin θ`，`deg = rot·90 + A`，其中 `A = mech?.angle?.[W.id] ?? 0`
    - 转轮：`{ x, y, deg: A }`（转轮的 `rot` 不参与）
    - 其余：`{ x: p.x, y: p.y, deg: p.rot·90 }`
- Produces（`mech.js`）:
  - `createMech() -> { angle: {}, reed: {} }`（`angle`: 转轮 id → 度，`[0, 360)`；`reed`: 接通的干簧管 id → `true`）
  - `pruneMech(mech, circuit) -> mech`：删掉不存在的转轮/干簧管条目，没变返回同一对象
  - `reedOnSet(mech) -> Set<string>`
  - `updateReeds(mech, circuit) -> mech`：对每个 `reed`，取所有磁铁 `mechPose` 到干簧管中心 `(x, y)` 的最小距离 `d`；已接通时 `d ≤ REED_OFF_D` 保持，否则 `d ≤ REED_ON_D` 接通；没变返回同一对象
  - `driverOf(circuit, wheel) -> motorPart | null`：中心距离 `≤ WHEEL_DRIVE_D` 的风扇里最近的，同距离取 `Number(id.slice(1))` 小的
  - `wheelSpeed(circuit, result, wheel) -> number`：没有 driver 或 `!result.ok` 时 0；`v = result.parts[m.id].v`，`|v| < PHYS.WHEEL_V_EPS` 时 0（风扇只连了一端时求解器仍会给出 1e-8 量级的残余电压）；否则 `clamp(v / WHEEL_V_PER_REV, -WHEEL_MAX_REV, WHEEL_MAX_REV)`
  - `anySpinning(circuit, result) -> boolean`：任一转轮 `wheelSpeed !== 0`（与 `advanceWheels` 共用 `wheelSpeed`，不另判电压）
  - `advanceWheels(mech, circuit, result, h) -> mech`：每个转轮 `angle += 360 × speed × h`，归一到 `[0, 360)`；全部速度为 0 时返回同一对象
  - `substeps(dt) -> integer`：`Math.max(1, Math.ceil(dt * WHEEL_MAX_REV * 360 / WHEEL_STEP_DEG - 1e-9))`

- [ ] **Step 1: 写失败测试 `test/mech.test.js`**（用 `test/helpers.js` 的 `build`，第 3 项 `extra` 覆盖 `x, y`；求解结果可以手写 `{ ok: true, parts: { M: { v } } }`）

```js
test('mechPose of a bound magnet follows wheel angle; free parts use x, y, rot', () => {
  const c = build({ parts: { W: ['wheel', {}, { x: 10, y: 10 }], G: ['magnet', { wheel: 'W', r: 2, ang: 90 }, { x: 10, y: 10, rot: 1 }] } });
  // build 用名字当 id：W、G；pattern 只在 isValidParam 里检查，这里直接构造
  let p = mechPose(c, { angle: { W: 0 } }, c.parts[1]);
  assert.ok(Math.abs(p.x - 10) < 1e-9 && Math.abs(p.y - 12) < 1e-9); assert.equal(p.deg, 90);
  p = mechPose(c, { angle: { W: 90 } }, c.parts[1]);
  assert.ok(Math.abs(p.x - 8) < 1e-9 && Math.abs(p.y - 10) < 1e-9); assert.equal(p.deg, 180);
  assert.deepEqual(mechPose(c, null, c.parts[0]), { x: 10, y: 10, deg: 0 });
});
test('mechPose falls back to free pose when the bound wheel is missing', () => {
  const c = build({ parts: { L: ['lamp'], G: ['magnet', { wheel: 'L', r: 2, ang: 0 }, { x: 4, y: 6, rot: 2 }] } });
  assert.deepEqual(mechPose(c, createMech(), c.parts[1]), { x: 4, y: 6, deg: 180 });
});
test('reed closes at <= 1.5, holds to 2, opens beyond 2', () => {
  const at = (dx, dy) => build({ parts: { R: ['reed', {}, { x: 10, y: 10 }], G: ['magnet', {}, { x: 10 + dx, y: 10 + dy }] } });
  assert.equal(updateReeds(createMech(), at(1, 0)).reed.R, true);
  assert.equal(updateReeds(createMech(), at(2, 0)).reed.R, undefined);
  assert.equal(updateReeds({ angle: {}, reed: { R: true } }, at(2, 0)).reed.R, true);
  assert.equal(updateReeds({ angle: {}, reed: { R: true } }, at(2, 1)).reed.R, undefined);
  const m = createMech(); assert.equal(updateReeds(m, at(5, 0)), m);
});
test('driverOf picks nearest fan within 3', () => { /* 风扇在 3 格 → 带动；在 (3,1) 处（3.16）→ null */ });
test('driverOf breaks ties by numeric id', () => {
  // 两台风扇 id 为 p9、p10，到轮心距离相同 → 选 p9
});
test('wheelSpeed = clamp(V/5, -1, 1)', () => { /* v=2.5 → 0.5；v=-10 → -1；result.ok=false → 0；v=3.75e-8 → 0 且 anySpinning 为 false */ });
test('advanceWheels integrates and normalises angle', () => { /* speed 0.5, h 1 → 180；再 h 1.5 → 90（450 归一） */ });
test('substeps keeps each step under 10 degrees at the cap', () => {
  assert.equal(substeps(0.1), 4); assert.equal(substeps(1 / 60), 1); assert.equal(substeps(1 / 36), 1); assert.equal(substeps(0), 1);
});
test('pruneMech drops entries of removed wheels and reeds', () => { /* 不变时返回同一对象 */ });
```

（注释占位的测试由实现者按注释写出完整断言；数值写死在注释里。）

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/mech.test.js` → FAIL（模块不存在）。
- [ ] **Step 3: 实现 `lib/pose.js` 和 `lib/mech.js`（本任务只写上面列出的函数）。**
- [ ] **Step 4: 运行通过**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 机械状态与实际姿态"`

---

### Task 3: 求解器干簧管集合 + 引擎子步

**Files:**
- Modify: `circuit/lib/solve.js`（`CONDUCTANCES`、`conductancesOf`、`readPart`、`solve`、`failed`）
- Modify: `circuit/lib/engine.js`
- Modify: `circuit/lib/chips.js`（`settleCircuit`、`tickCircuit`）
- Test: `circuit/test/engine-mech.test.js`（新）

**Interfaces:**
- Consumes: Task 2 全部 `mech.js` 函数
- Produces:
  - `solve(circuit, broken, { on, reeds, caps, h, maxIter, linear })`：`reeds` 为 `Set`，默认空；`reed` 的电导 `reeds.has(id) ? [['a','b',1/R_CLOSED]] : []`；结果（含 `failed`）多一项 `reedKey = relayKeyOf(reeds)`；`relayKey` 仍只由 `on` 算。实现上可以把 `on` 与 `reeds` 合成一个集合传进 `conductancesOf`（id 不会冲突）。
  - `readPart`：无端点元件（`PARTS[type].terms.length === 0`）返回 `{ v: 0, i: 0, p: 0 }`
  - `settle(circuit, damage, relays = createRelays(), caps = createCaps(), mech = createMech())`：先 `pruneMech` 再 `updateReeds`，求解时传 `reeds: reedOnSet(mech)`；返回值多 `mech`
  - `tick(ws, dt)`：`ws.mech ?? createMech()`；`anySpinning(ws.circuit, ws.result)` 为真时拆 `substeps(dt)` 个等长子步 `h`，否则 1 步 `h = dt`。每个子步：
    1. 若有转轮在转：`m = updateReeds(advanceWheels(mech, circuit, result, h), circuit)`；`reedKey` 变了就 `settle(circuit, damage, relays, caps, m)`，否则只换 `mech`
    2. 现有的「损坏 + 继电器 + 电容」推进，时长用 `h`；电容那次 `solve` 也传 `reeds`
    3. `result.ok` 变 false 就停止剩余子步
  - `settleCircuit(circuit, damage, relays, caps, mech)`、`tickCircuit(ws, dt)` 透传 `mech`（展开电路保留顶层 id，不过滤机械元件）

- [ ] **Step 1: 写失败测试 `test/engine-mech.test.js`**

```js
// 电池 → 干簧管 → 灯；磁铁放在不同位置
test('magnet near a reed lights the lamp after settle, far magnet does not', () => {});
test('solve treats reed as open unless listed in reeds; reedKey reported', () => {
  // solve(c, new Set(), { reeds: new Set([reedId]) }).parts.L.p > 0.2；默认 opts → 灯不亮；r.reedKey === reedId
});
test('wheel driven by a 2-cell fan turns 360*V/5 degrees per second', () => {
  // 电池 2 节 + 风扇；转轮在风扇中心正下方 3 格；ws = settle(...); 60 次 tick(ws, 1/60)
  // 期望 ws.mech.angle[W] ≈ 360 * ws.result.parts.M.v / 5，误差 < 0.5°
});
test('wheel farther than 3 from every fan stays still', () => {});
test('100-cell fan still spins at most 1 rev/s', () => {
  // 1 次 tick(ws, 0.1) 后 angle ≈ 36°（误差 1e-6）
});
test('dt 0.1 is split into 4 substeps when a wheel spins', () => {
  // 风扇经干簧管供电；转轮上一块磁铁（r=2）初始在干簧管旁边，使干簧管接通、风扇转；
  // 转出 41.4° 后干簧管断开、风扇停：用 dt 0.1 反复 tick 1 秒后，angle 停在 (断开角, 断开角 + 10°] 内，reed 断开
});
test('wheels freeze while result is not ok', () => { /* 构造 ws.result.ok=false，tick 后 mech 不变 */ });
test('reed next to a chip still closes by a top-level magnet', () => {
  // 用 test/chip-helpers.js 造一个含芯片的电路，顶层再放 电池-干簧管-灯 和一块磁铁；settleCircuit 后灯亮
});
test('settle prunes mech entries for deleted wheels', () => {});
test('fan with one lead removed leaves the wheel still and tick returns the same ws', () => {
  // 5 节电池 + 风扇 + 转轮；分别删掉风扇接电池正极、负极的导线后 settle；
  // 两种情况各 tick(ws, 0.1) 20 次：angle 不变；其余状态稳定后 tick 返回同一个 ws 对象
});
test('capacitor charges through a reed closed by a magnet and stops when the magnet leaves', () => {
  // 电池 → 干簧管 → 电阻 → 电容；磁铁在干簧管旁 1 格：settle 后连续 tick，电容电压单调上升；
  // 把磁铁移到 5 格外再 settle，继续 tick：电容电压不再上升（验证电容瞬态那次 solve 也传了 reeds）
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/engine-mech.test.js` → FAIL。
- [ ] **Step 3: 实现**：按 Interfaces 改 `solve.js`、`engine.js`、`chips.js`。`tick` 保持「什么都没变返回同一个 `ws`」的现有语义（`editor` 靠它判断不重绘）。
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿（`engine.test.js`、`engine-relay.test.js`、`engine-cap.test.js` 不改也必须通过）。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 干簧管进入求解，引擎按子步推进转轮"`

---

### Task 4: 绑定编辑与编辑器接入

**Files:**
- Modify: `circuit/lib/circuit.js`（新增 `setPartFields`）
- Modify: `circuit/lib/mech.js`（编辑函数）
- Modify: `circuit/lib/editor.js`
- Test: `circuit/test/editor-mech.test.js`（新）

**Interfaces:**
- Consumes: Task 2 `mechPose`、`boundWheel`；Task 3 `settleCircuit(…, mech)`
- Produces:
  - `circuit.js`: `setPartFields(c, id, { x?, y?, rot?, params? }) -> circuit`：`params` 逐项 `isValidParam`，不合法的项忽略；一次 `bump(c, false)`；无变化返回 `c`
  - `mech.js`:
    - `stickTarget(circuit, mech, x, y) -> { wheel: string, r: 1|2, ang: integer } | null`：按 spec「建立绑定」；`ang = norm360(round(atan2(dy, dx)° − A))`
    - `bindMagnet(circuit, mech, id) -> circuit`：磁铁自由且 `stickTarget` 有结果时写入 `wheel/r/ang`，`rot = norm4(round((rot·90 − A) / 90))`，`x, y` = 轮心；否则原样返回
    - `unbindMagnet(circuit, mech, id, x, y) -> circuit`：已绑定时 `wheel = ''`、`r = 2`、`ang = 0`、`rot = norm4(round(pose.deg / 90))`、`x, y` = 给定值；自由磁铁只移动
    - `moveWheel(circuit, id, x, y) -> circuit`：移动转轮，并把绑定在它上面的磁铁 `x, y` 同步为新轮心
    - `releaseWheel(circuit, mech, id) -> circuit`：绑定在该转轮上的磁铁变成自由磁铁：`x = clamp(Math.round(pose.x), 0, BOARD.w)`、`y = clamp(Math.round(pose.y), 0, BOARD.h)`（不要用 `geometry.snap`：它夹在离边 3 格以内，会让贴边转轮上的磁铁跳位；`share.js` 允许 0 起的坐标）、`rot = norm4(round(pose.deg / 90))`、`wheel = ''`
  - `editor.js`:
    - 所有 `settle(...)` 调用带上 mech：`commit`（`remapState` 的对象里加 `mech: space.mech`，取回 `st.mech`）、`setMode`、`repair`、`repairChip`、`undo` 传 `space.mech`；`makeSpace`、`restartTask`、`confirmClear`、`loadShared` 用新的 `createMech()`
    - `place`：放下后若类型为 `magnet`，同一次 commit 里再 `bindMagnet`
    - `move`：类型 `wheel` → `moveWheel`；绑定磁铁 → `unbindMagnet(c, space.mech, id, x, y)`；其余不变
    - 新 action `drop { id, coalesce }`：`bindMagnet(c, space.mech, id)`，用 `coalesce` 提交（与前面的 `move` 合并成一条撤销记录）
    - `deletePart`：类型 `wheel` 时先 `releaseWheel` 再 `removePart`，同一次 commit
    - `rotate`：类型 `wheel`、`compass` 时返回原 state

- [ ] **Step 1: 写失败测试 `test/editor-mech.test.js`**（用 `createEditor` + `reduce`；参考 `test/editor.test.js` 的 `play` 写法；直接改 `state.free.mech.angle` 来设定转角）

```js
test('magnet placed within 2 of a wheel sticks with r by distance; at centre or 2.24 it stays free', () => {
  // 转轮放在 (20,20)；磁铁放 (21,20) → wheel=转轮id, r=1, ang=0, x,y=(20,20)
  // (22,20) → r=2；(20,22) → r=2, ang=90；(21,21) → r=1, ang=45；(20,20) → 自由；(22,21) → 自由
  // 每次 place 只多 1 条 history
});
test('binding angle subtracts the current wheel angle and rot becomes relative', () => {
  // free.mech.angle[W] = 90；在 (22,20) 放磁铁 → ang = 270，rot = 3
});
test('dragging a bound magnet unbinds on first move and rebinding on drop is one undo step', () => {
  // move(coalesce:false) 到 (30,30) → wheel === ''；move(coalesce:true) 到 (31,30)；drop(coalesce:true)
  // 仍自由；history 只多 1；undo → 恢复原绑定 (wheel, r, ang)
  // 另一次：拖到另一个转轮旁 → drop 后绑到那个转轮
});
test('moving a wheel carries its magnets and never picks up a free magnet', () => {});
test('deleting a wheel leaves its magnets free at their rounded actual pose; undo restores binding', () => {
  // angle 设 90，磁铁 r=2 ang=0 → 删除后磁铁 x,y = (20,22)，rot = 1（原 rot 0 + 90°）
});
test('deleting a wheel at the board edge keeps magnets where they are', () => {
  // 四边各一次：转轮在 (3,20) 磁铁 ang=180（实际 (1,20)）、(81,20) ang=0、(20,3) ang=270、(20,51) ang=90；
  // 删除转轮后磁铁 x,y 等于实际位置（如 (1,20)），撤销后恢复绑定
});
test('unrelated undo keeps the wheel angle', () => {
  // angle 设 123；加一根导线再撤销 → free.mech.angle[W] === 123
});
test('rotate is ignored for wheel and compass', () => {});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/editor-mech.test.js` → FAIL。
- [ ] **Step 3: 实现** `setPartFields`、5 个 `mech.js` 编辑函数、`editor.js` 改动。`norm360`、`norm4` 作为 `mech.js` 内部函数，`round` 后 360 归 0。
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 磁铁粘在转轮上的显式绑定与编辑"`

---

### Task 5: 转速表示例（参考摆法）与验收测试

**Files:**
- Create: `circuit/lib/tachometer.js`
- Create: `circuit/test/layout.js`（从 `test/tasks-ch6.test.js` 把 `checkLayout` 及其依赖 `overlap`、`bodyOf` 搬过来并 export；`tasks-ch6.test.js` 改为 import）
- Test: `circuit/test/tachometer.test.js`（新）

**Interfaces:**
- Consumes: `counterPreset()`（`lib/tasks/counter-preset.js`）、Task 2 `driverOf`、`mechPose`、Task 3 `settle`/`tick`
- Produces: `tachometerPreset() -> circuit`：
  - 从 `counterPreset()` 出发，把按钮 `K`（唯一的 `button`，在 `(77, 5)`，rot 0）原地换成 `reed`（id、x、y、rot、导线都不变，`params = {}`）
  - 加一个转轮，中心到干簧管中心正好 3 格；加一块磁铁 `{ wheel: 转轮id, r: 2, ang: 背向干簧管的方位角 }`，`x, y` = 轮心（即转角 0 时磁铁、轮心、干簧管共线，磁铁离干簧管 5 格）
  - 加一台风扇（中心到轮心 ≤ 3，且它是 `driverOf(转轮)`）和一组 5 节电池，用两根导线直接相连，与计数器电路不共享任何节点
  - 所有零件去掉 `preset` 标记
  - 版面：K 附近已有导线 `x = 75`（y 5→36）、`x = 79`（y 5→18、22→37）、`x = 81`（y 4→23）、`y = 4`、`y = 5`（x 59→75）；新零件选位置由实现者定，但必须满足下面的版面测试

- [ ] **Step 1: 写失败测试 `test/tachometer.test.js`**

```js
const setup = () => { const c = tachometerPreset(); const ws = settle(c, createDamage(), createRelays(), createCaps(), createMech()); return { c, ws, ids: idsOf(c) }; };
// idsOf：reed、wheel、magnet、display、fan(motor) 的 id

test('tachometer layout matches the reference arrangement', () => {
  // reed 在 (77,5) rot 0；|wheel - reed| === 3；magnet.params r=2，mechPose(角0) 到 reed 距离 === 5（误差 1e-9）
  // driverOf(c, wheel).id === fan；风扇电池 cells === 5；风扇电池的两个端点所连导线只到风扇
  // 无 part.preset；checkLayout(c) 通过（无端点元件跳过本体重叠检查：磁铁、转轮）
});

// spin：从 ws 起按 dt 推进 seconds 秒；每个 tick 后读 result.parts[display].value 记入 seq（与上一个相同就不记），
// 统计 mech.reed[reed] 的接通沿、断开沿
function spin(ws, dt, seconds, rec) {}

for (const dt of [1 / 60, 0.1]) for (const dir of ['forward', 'reverse']) {
  test(`10 revolutions count 0..9,0 exactly (${dir}, dt=${dt})`, () => {
    // reverse：把风扇两端导线的端点名 a↔b 互换后 settle
    // 先断言：settle 后 mech.reed[reed] 不为 true，display 为 0
    // 推进到 |转角累计| ≥ 3600°（按 10 秒 + 半个子步算）
    // 断言 seq 恰为 [0,1,2,3,4,5,6,7,8,9,0]，接通沿 10、断开沿 10
    // 再断言转向：第一次 tick 后转角相对 0 的有符号位移（取 (-180,180] 内）forward > 0、reverse < 0
  });
}
test('more cells spin the wheel faster', () => {
  // 风扇电池改成 2 节和 5 节各 settle 一次，同样 tick 1 秒：2 节的累计转角 < 5 节的累计转角，且两者都 > 0
});
test('stopping and restarting the fan mid-way does not lose or add counts', () => {
  // dt 1/60 和 0.1 各一次：转 3.25 秒 → 删掉风扇的一根导线后 settle(带着 damage/relays/caps/mech) → 空转 2 秒（angle 不变）
  // → 再在一次接通沿刚出现时停一次 → 恢复原电路 settle → 继续到累计 3600°；断言同上
  // 恢复供电后的第一次 tick 从停下时的转角继续（转角不归零）
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/tachometer.test.js` → FAIL。
- [ ] **Step 3: 实现 `lib/tachometer.js`，搬 `checkLayout` 到 `test/layout.js`。**
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿。如果计数漏数或多数：按 spec 把 `PHYS.WHEEL_MAX_REV` 降到 0.5，同步 `WHEEL_V_PER_REV`（保持 4 节电池左右达到上限的说法需重算）和 Task 9 的规格文字，不要改计数器电路；在 commit message 里写明。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 转速表示例与参考摆法验收测试"`

---

### Task 6: 分享链接校验磁铁绑定

**Files:**
- Modify: `circuit/lib/share.js`（`unpackCircuit`）
- Test: `circuit/test/share-mech.test.js`（新）

**Interfaces:**
- Consumes: Task 1 `isValidParam` 的 `pattern`
- Produces: `unpackCircuit(obj)` 在零件、导线全部解出之后，检查每块 `params.wheel !== ''` 的磁铁：引用的 id 必须在 `parts` 里且类型为 `wheel`，否则整份返回 `null`。零件行格式不变。

- [ ] **Step 1: 写失败测试**

```js
test('free magnet, bound magnet, reed and wheel survive a share round trip', async () => {
  // 用 tachometerPreset() 加一块自由磁铁；decodeCircuit(await encodeCircuit(c)) 后
  // 每块磁铁的 { wheel, r, ang }、reed、wheel 的 x/y/rot 与原电路相同
});
test('links whose magnet points at a missing part or a non-wheel are rejected', () => {
  // packCircuit 后手改 p 行：wheel 改成不存在的 'p999'（且 < n）→ unpackCircuit 为 null；改成灯的 id → null
});
test('bad magnet params are rejected', () => { /* r:3、ang:360、ang:1.5、wheel:'x' → null */ });
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/share-mech.test.js` → 第二个测试 FAIL。
- [ ] **Step 3: 实现。**
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 分享链接校验磁铁所属转轮"`

---

### Task 7: 指南针物理

**Files:**
- Create: `circuit/lib/compass.js`
- Test: `circuit/test/compass.test.js`（新）

**Interfaces:**
- Consumes: `wirePoints`（`geometry.js`）、Task 2 `mechPose`
- Produces:
  - 常数（模块内 export）：`COMPASS_H = 0.5`、`WIRE_K = 7.217`（使无限长南北导线在水平距离 1 格、0.1A 时偏 30°）、`MAGNET_D = 4`、`MAGNET_K = 1`、`POLE = 0.6`、`NEEDLE_TAU = 0.15`
  - `compassTarget(circuit, result, mech, compass) -> number`：指针目标角，度，`0` = 画面上方，顺时针为正，范围 `(-180, 180]`
    - 地磁 `(0, -1)`
    - 导线（`result.ok` 时才算）：对 `circuit.wires` 每根 `pts = wirePoints(circuit, w)`、`I = result.wires[w.id]?.i ?? 0`（正值沿 `pts` 方向），每段单位向量 `u`（段长 `< 1e-9` 时跳过这一段：风扇挪到两端点重合时 `wirePoints` 会给出两个相同的点，且这根导线仍有电流）：水平分量方向 `(u.y, -u.x)`，大小 `WIRE_K × I × H / ρ² × (sinβ₂ − sinβ₁)`，`ρ² = d⊥² + H²`，`sinβ = t / √(t² + ρ²)`，`t` 为端点相对垂足沿 `u` 的有符号长度
    - 磁铁（`mechPose` 距离 `≤ MAGNET_D`）：N 极在中心 + `POLE × (cos deg, sin deg)`、S 极在反方向；场 `= MAGNET_K × Σ q·(P − pole)/max(|P − pole|, 0.3)³`，N 取 `+1`、S 取 `−1`（rot 0 时 N 在右，即 +x）
    - 返回 `atan2(bx, −by)` 换算成度
  - `smoothAngle(cur, target, dt) -> number`：沿最短弧靠近，比例 `1 − exp(−dt / NEEDLE_TAU)`，结果归到 `(-180, 180]`

- [ ] **Step 1: 写失败测试**（可手写 `result = { ok: true, wires: { w1: { i } } }`；竖导线用两个 `node` 零件 `(5,5)`、`(5,25)` 加一根导线，指南针放 `(6,15)` 或 `(4,15)`）

```js
test('no current points north', () => { assert.equal(compassTarget(c, { ok: true, wires: {} }, null, k), 0); });
test('north-south wire: 0.1A ≈ 30°, 1A ≈ 80°, current up deflects left on either side', () => {
  // 电流沿画面向上（从 (5,25) 流到 (5,5)）：右侧 (6,15) 和左侧 (4,15) 都 < 0
  // |0.1A| ∈ [27, 33]，|1A| ∈ [77, 83]；电流反向 → 符号相反、大小相同
});
test('east-west wire: same direction as earth does nothing, opposite flips only when strong', () => {
  // +x 1A → |deg| < 1；−x 0.1A → |deg| < 1；−x 1A → |deg| > 179
});
test('splitting a wire next to the compass and merging it back keeps the target', () => {
  // splitWire 在指南针正旁边；两半电流相同；前后差 < 1e-9；removePart(连接点) 合并后再比较
});
test('compass sitting on a wire gives a finite angle', () => {});
test('zero-length wire segment is skipped', () => {
  // 用 createEditor：电池接风扇闭合，再 move 风扇使一根导线两端点重合（wirePoints 为两个相同点、result.wires[w].i ≠ 0）；
  // compassTarget 为有限数；另加一根正常竖导线时，结果与去掉零长导线后的结果相同（误差 1e-9）
});
test('magnet within 4 dominates the earth field; beyond 4 it does nothing', () => {
  // 磁铁在指南针东侧 1 格、rot 2（N 朝指南针）→ deg < −60；rot 0（S 朝指南针）→ deg > 60；东侧 5 格 → 0
});
test('compass ignores wires when result is not ok', () => {});
test('smoothAngle takes the short way round and converges', () => {
  // smoothAngle(170, -170, 0.05) 在 (170, 180] ∪ (-180, -170) 之间；dt 0 不动；反复 100 次 dt 0.05 → 与目标差 < 0.01
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/compass.test.js` → FAIL。
- [ ] **Step 3: 实现 `lib/compass.js`。**
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 指南针受导线电流和磁铁影响"`

---

### Task 8: 画法与视觉参数

**Files:**
- Modify: `circuit/lib/drawings.js`（替换 Task 1 的占位画法，新增 `drawBelt`）
- Modify: `circuit/lib/viewmodel.js`（`partVisual`）
- Modify: `circuit/test/drawings.test.js`
- Test: `circuit/test/viewmodel-mech.test.js`（新，或并入现有 viewmodel 测试文件）

**Interfaces:**
- Consumes: 无
- Produces:
  - `DRAW.magnet / reed / compass / wheel`，各有 `cartoon` 和 `symbol` 两种（spec「画法」一节）：
    - 磁铁：rot 0 时 N（红）在右、S（蓝）在左，各标字母，长约 1.6 格
    - 干簧管：玻璃管 + 两片簧片，`vis.on` 时两片相碰；带 `leads`
    - 指南针：圆盘 + 红色 N 指针，指针按 `vis.needle`（度，0 朝上）旋转，放在 `class="needle"` 的 `<g>` 里
    - 转轮：半径约 2.2 格圆盘带辐条（本地坐标画，整体旋转由视图 transform 给）
  - `drawBelt([x1, y1], [x2, y2], style) -> string`：风扇中心到轮心之间的传动带（两条平行线或一条粗线，画法由实现者定），坐标单位格，输出 SVG 单位
  - `partVisual(part, reading, damage, ok, relays, mech)`：`reed` 时 `vis.on = !!mech?.reed?.[part.id]`；其余类型行为不变

- [ ] **Step 1: 写失败测试**

```js
// drawings.test.js 的 'state shows up in drawing' 追加：
assert.notEqual(drawPart(mk('reed'), s, vis({ on: true })), drawPart(mk('reed'), s, vis()));       // s 取两种画法
assert.notEqual(drawPart(mk('compass'), s, vis({ needle: 40 })), drawPart(mk('compass'), s, vis({ needle: 0 })));
assert.match(drawPart(mk('magnet'), s, vis()), />N</); assert.match(drawPart(mk('magnet'), s, vis()), />S</);
assert.doesNotMatch(drawBelt([0, 0], [3, 4], s), /NaN|undefined/);
// viewmodel：
test('reed visual follows mech.reed', () => {
  assert.equal(partVisual({ id: 'R', type: 'reed', params: {} }, { v: 0, i: 0, p: 0 }, createDamage(), true, null, { angle: {}, reed: { R: true } }).on, true);
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/drawings.test.js` → FAIL。
- [ ] **Step 3: 实现。**
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿（含 `every type renders in both styles…`）。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 磁铁、干簧管、指南针、转轮的两种画法"`

---

### Task 9: 命中检测、转速表示例入口（逻辑层）

（规格面板已在 Task 1 完成。）

**Files:**
- Modify: `circuit/lib/geometry.js`（`hitTest`）
- Modify: `circuit/lib/editor.js`（`openExample`、确认流程）
- Test: `circuit/test/geometry.test.js`、`circuit/test/editor-mech.test.js`（追加）

**Interfaces:**
- Consumes: Task 2 `mechPose`、Task 5 `tachometerPreset`
- Produces:
  - `hitTest(circuit, pt, k = 1, selWire = null, mech = null)`：沿用现有 `const info = partInfo(p, circuit.chips)`，`info.mech` 为真的元件（不要直接读 `PARTS[p.type]`：模块 `type: 'chip'` 没有静态定义）用 `mechPose` 的 `x, y, deg` 把 `pt` 转到本地坐标再比 `body`（`grow` 到最小触控尺寸）；转轮用圆（半径 `body.x1`）判断；本体命中顺序：先所有非转轮零件，最后转轮；端点、导线把手、拨杆、导线的现有优先级不变
  - `editor.js`:
    - `openExample { circuit }`：切到 `free`；自由搭建电路没有零件时直接按 `loadShared` 载入；否则 `{ confirmClear: true, pendingLoad: circuit }`
    - `confirmClear`：`state.pendingLoad` 存在**且** `state.mode === 'free'` 时按 `loadShared` 载入它并清掉 `pendingLoad`；否则走现有清空/重来，并清掉 `pendingLoad`
    - 所有关闭或新建确认框的路径都清掉 `pendingLoad`：`cancelClear`、`setMode`、`loadShared`、`askClear`（`askClear` 建立的是普通清空意图，打开时写 `pendingLoad: null`）

- [ ] **Step 1: 写失败测试**

```js
// specs.test.js
test('mechanical parts have specs and only reed has a live reading', () => {
  // row('magnet','工作') 含 '1.5 格'、'指南针'、'转轮'；row('reed','工作') 含 '1.5'、'2 格'；
  // row('compass','工作') 含 '竖着'；row('wheel','工作') 含 '3 格'、'每秒 1 圈'
  // readingText(magnet/compass/wheel, …) === null；readingText(reed, {v:0,i:0,p:0}, true) !== null
});
// geometry.test.js
test('hitTest finds a bound magnet at its actual pose, above the wheel', () => {
  // 转轮 (20,20)，磁铁 r=2 ang=0，mech.angle 90 → 点 (20,22) 命中磁铁；点 (22,20) 命中转轮；不传 mech 时 (22,20) 命中磁铁
});
test('a free magnet listed before a wheel still wins over the wheel', () => {});
// editor-mech.test.js
test('openExample loads directly into an empty free board and asks first otherwise', () => {
  // 空电路 → 直接载入，history 为空；已有零件 → confirmClear true、电路未变；cancelClear → pendingLoad 清掉；
  // 再 openExample + confirmClear → 电路是示例，history 为空，mode 'free'
});
test('a pending example does not leak into a later clear or restart', () => {
  // 自由搭建已有零件 → openExample（确认框出现）→ setMode task → pendingLoad 不存在；askClear + confirmClear → 只重来小任务；
  // setMode free → askClear + confirmClear → 自由电路被清空（零件数 0），不是示例
});
test('module body is still hit when mech is passed', () => {
  // 复用 test/chip-shape.test.js 的模块构造；hitTest(c, 模块本体点, 1, null, createMech()) → { kind: 'part', id: 模块 id }
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/geometry.test.js test/editor-mech.test.js` → FAIL。
- [ ] **Step 3: 实现。**
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: Commit**：`git commit -m "feat(circuit): 按姿态命中、转速表示例入口"`

---

### Task 10: 视图与交互接线

**Files:**
- Modify: `circuit/view.js`
- Modify: `circuit/app.js`
- Modify: `circuit/styles.css`（如需）
- Test: `circuit/test/view-mech.test.js`（新，用 `test/view-sync.test.js` 的假 DOM 方式）

**Interfaces:**
- Consumes: `mechPose`、`driverOf`、`compassTarget`、`smoothAngle`、`drawBelt`、`partVisual(…, mech)`、`hitTest(…, mech)`、`tachometerPreset`
- Produces:
  - `view.js`:
    - `partItems`：机械元件 `transform = translate(pose.x·GRID pose.y·GRID) rotate(pose.deg)`；转轮排在所有零件前面；每个有 driver 的转轮在最前面多一个 item `id: 'belt-' + wheelId`，`html = drawBelt(风扇中心, 轮心, style)`；指南针 `vis.needle` 取视图内保存的平滑角（没有时用目标角）；`partVisual` 传 `space.mech`
    - `stepNeedles(state, dt) -> boolean`：对当前工作区每个指南针用 `smoothAngle` 把保存的角度推向 `compassTarget`；任一变化 ≥ 0.05° 返回 true；删掉已不存在的指南针条目
    - `render(dom, state, force = false)`：`force` 为 true 时跳过 `state === last` 的短路
    - 面板：`wheel`、`compass` 不显示「旋转 90°」；转轮面板加 `<button class="btn" data-action="tachometer">打开转速表示例</button>`
    - `SEL_Y` 加 `wheel: [-96, 96]`（转轮半径 88，默认上下 50 会把元件栏小图、拖动预览、选中框裁掉）；`compass` 若超出 ±50 同样补上
    - 确认框：`state.pendingLoad` 时文字「打开转速表示例？现在的电路会被换掉」，按钮「打开」
  - `app.js`:
    - 所有 `hitTest` 调用传 `activeSpace(state).mech`
    - 按下零件：`gesture.offset = [pose.x − g[0], pose.y − g[1]]`；绑定磁铁 `gesture.last = null`（第一次移动一定派发 `move`）。同步把 `pointermove` 零件分支的判断改成 `if (!gesture.last || x !== gesture.last[0] || y !== gesture.last[1])`，否则第一次移动访问 `null[0]` 抛 `TypeError`
    - 松手：`hit.kind === 'part'`、`moved`、`gs.dragging` 且零件是磁铁 → `dispatch({ type: 'drop', id, coalesce: true })`；没派发过 `move` 时不派发 `drop`
    - 面板 `data-action="tachometer"` → `dispatch({ type: 'openExample', circuit: tachometerPreset() })`；`fitContent()` 只在示例**实际载入**之后调用：`openExample` 直接载入（派发后没有 `pendingLoad`）时立即调用；需要确认时，在 `confirmClear` 派发前记下 `state.pendingLoad` 存在，派发后再调用。`app.js:68–69` 按工作区标识自动调整视野，free → free 不会触发，所以必须显式调用；不要在弹出确认框时调用
    - `frame`：`tick` 之后 `if (stepNeedles(state, dt)) render(dom, state, true)`

- [ ] **Step 1: 写失败测试 `test/view-mech.test.js`**

```js
test('stepNeedles eases toward the compass target and reports when it moved', () => {
  // 编辑器里放指南针和一根竖导线（有电流）；第一次 stepNeedles(state, 0.05) → true；
  // 反复调用到收敛后 → false
});
test('panel for a wheel offers the tachometer example and no rotate button', () => {
  // 如果 renderPanel 不便单测，导出纯函数 partPanelHtml(state, space, p) 再测；断言含 data-action="tachometer"、不含 data-action="rotate"
});
test('wheel mini box fits the whole disc', () => {
  // miniBox('wheel') 的 y ≤ -88 且 y + h ≥ 88
});
```

- [ ] **Step 2: 运行确认失败**：`cd circuit && node --test test/view-mech.test.js` → FAIL。
- [ ] **Step 3: 实现 `view.js`、`app.js` 改动。**
- [ ] **Step 4: 运行**：`cd circuit && node --test test/` → 全绿。
- [ ] **Step 5: 浏览器手动验证**：在仓库根目录运行 `python3 -m http.server 8765`，用浏览器打开 `http://localhost:8765/circuit/`，逐项检查：
  1. 元件栏电表后面出现 磁铁、干簧管、指南针、转轮。
  2. 电池-干簧管-灯，拖磁铁靠近干簧管 → 灯立刻亮；拖远 2 格以上 → 灭。
  3. 竖导线通电，指南针放旁边 → 指针平滑偏转；电池反接 → 反向偏。
  4. 风扇旁 3 格放转轮 → 出现传动带、转轮转；挪远 → 传动带消失、停转。
  5. 把磁铁拖到转轮边上 → 粘住跟着转；按住转动中的磁铁拖走 → 第一次移动无报错、从手指处开始拖、连续移动跟手、松手后自由；撤销一次回到粘住状态。
  6. 选中转轮 → 「打开转速表示例」→ 确认 → 画面自动对准示例，显示器随转轮每圈加 1。
  7. 元件栏的转轮小图、拖动预览、放下后的本体和选中框都完整显示圆盘，卡通、简笔两种画法都检查。
  预期：7 项全部符合；控制台无报错。
- [ ] **Step 6: Commit**：`git commit -m "feat(circuit): 机械元件的绘制、拖动和指针动画"`

---

### Task 11: 视觉预览 artifact 与收尾

**Files:**
- Create（不提交）: `.xdev/preview/mech-preview.mjs`、`.xdev/preview/mech-preview.html`（`.xdev/` 已在 `.gitignore`）

**Interfaces:**
- Consumes: `drawPart`、`drawBelt`、`tachometerPreset`、`mechPose`

- [ ] **Step 1: 写预览生成脚本** `.xdev/preview/mech-preview.mjs`：用 Node import `circuit/lib/*.js`，输出一个自包含 HTML（内联 `circuit/styles.css` 里元件相关的样式），内容：4 个新元件 × 卡通/简笔 × 关键状态（干簧管断开/接通、指南针 0°/−40°/+80°、转轮转角 0°/45° 带两块磁铁、传动带）；以及转速表示例整张画板的静态快照（转角 0）。
- [ ] **Step 2: 生成**：`node .xdev/preview/mech-preview.mjs` → 生成 `.xdev/preview/mech-preview.html`，用浏览器打开确认无缺图、无 NaN。
- [ ] **Step 3: 发布预览**：可用 Artifact 工具时把该 HTML 发布成 artifact，并在最终报告里给出链接；不可用时在报告里写明 HTML 的绝对路径，由编排器发布。合并前等用户确认。
- [ ] **Step 4: 全量回归**：`cd circuit && node --test test/` → 全绿，测试数 = 550 + 新增数，0 fail。
