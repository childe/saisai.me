# 电路实验室网页版 · 芯片 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 自由搭建里能把一块电路框选打包成芯片，芯片进「我的芯片」库、当零件用、只读查看、拆开编辑、嵌套，分享链接升到 v2 带上芯片。

**Architecture:** 芯片实例是 `type: 'chip'` 的普通零件，作品电路多一个 `chips` 定义表。新文件 `lib/chips.js` 是「编辑电路 → 运行电路」适配层：求解前 `expand` 把芯片递归展开成普通零件（id 加 `<实例>/` 前缀），编辑器改调 `settleCircuit` / `tickCircuit`，引擎只见普通零件。打包、拆开是 `lib/pack.js` 里的纯函数，返回新电路和 id 映射，编辑器用 `remapState` 迁移运行状态。

**Tech Stack:** 原生 ES modules，`node --test`，无构建、无依赖。

**Spec:** `docs/superpowers/specs/2026-12-03-circuit-chips-design.md`

工作目录：`/Users/jialiu/Projects/saisai.me/.worktrees/20261203-154621-circuit-chips`。全量测试命令：`node --test circuit/test/*.test.js`。

## Global Constraints

- 求解器 `solve`、引擎 `engine`（损坏、继电器、电容）的求解逻辑不改；唯一例外见 Task 2（`junctionWires` 遇到 `circuit.junctionsExplicit` 时返回空数组）。
- 没有芯片的电路：求解结果、现有关卡判定、现有行为完全不变；现有 43 个测试文件一直全绿（Task 8 改一条已失效的断言、Task 11 放开一条静态检查，这两处除外，见对应任务）。
- 芯片里禁止的零件（「要操作或要看」）：`switch` `button` `spdt` `dpdt` `lamp` `led` `motor` `buzzer` `display` `ammeter` `voltmeter` `rheostat`。允许：`battery` `resistor` `fuse` `relay` `capacitor` `node` `chip`。
- 芯片名不用自由文字：只有自动编号「芯片 N」、预设图标下标 `icon`、预设颜色下标 `color`。
- 芯片定义一旦创建不可变；定义 id 形如 `k<随机串>`。
- 规模上限常量：嵌套深度 8 层，展开后零件 ≤ 2000、导线 ≤ 4000。
- `localStorage` 键 `circuit.chips.v1`，读写全部包 try/catch，读失败当空库。
- 芯片功能只在自由搭建模式出现；关卡模式的元件栏、面板不变。
- 分享链接：`v: 1` 照旧能读；新生成的链接是 `v: 2`；短链服务限制 16000 字符，超过时提示「作品太大，没法生成短链接」并退回长链接。不改 Worker。
- 提交作者必须是 `childe <rmself@qq.com>`（`git -c user.name=childe -c user.email=rmself@qq.com commit ...`），不能出现公司身份。
- 完成后发预览给用户看，用户确认后再合并（编排器负责）。

## Review Focus

1. **框里外的接线点叠在同一格点上**（没有导线，靠「画在同一格点就算接上」连着）：打包会把这条连接丢掉。期望：打包被拒绝并提示，电路不变。→ Task 5 `pack rejects terminals touching across the box`。
2. **芯片引脚和画布上别的接线点重合**（玩家把芯片挪到灯的接线点上）：编辑器里看起来接上了，展开后芯片零件消失，连接也必须保留。→ Task 2 `chip pin touching an outer terminal stays connected`。
3. **展开后内部零件的坐标碰巧落在外部零件的接线点上**：不能凭空多出连接。→ Task 2 `inner parts never junction with outer parts`。
4. **拆开时内部零件超出画布、或落到别的零件接线点上**：拒绝并提示，电路和历史都不变。→ Task 6 `unpack refuses off-board and clashes`。
5. **从库里删掉芯片后，作品里已放的同款芯片**：照常显示、求解、撤销（作品自带 `chips` 表）。→ Task 7 `deleting from library keeps placed chips working`。
6. **芯片引脚靠「同一格点」连着外部接线点，没有导线，然后拆开**：引脚消失后这条连接不能丢。期望：拆开时补一根显式导线，求解结果不变，撤销后回到原状态。→ Task 6 `unpack keeps pin junctions as wires`、Task 7 `unpack and undo keep a pin-junction circuit running`。拆开后 `solve` 会按新位置重新生成隐含导线：内部接线点正好还原到引脚位置时，补的显式导线会和重新生成的隐含导线并联（电阻减半）；引脚是星形中心、叠着两个以上外部接线点时，星形会变成三角形。期望：已由隐含导线承接的连接不补线；拆开前后的完整连接边（端点 + 电阻的多重集合）按 `idMap` 比较，不一致就拒绝拆开（`'pinStack'`）并提示。→ Task 6 `unpack does not double a junction when the inner terminal returns to the pin`、`unpack refuses a pin with two stacked terminals`、`unpack keeps a star when the pin is not the center`，Task 7 `unpack and undo keep a centered single-resistor chip equivalent`。
7. **框选只要求零件中心在框内，接线点可能在框外**（窄框框住电阻中心，电阻端点和整条导线都在框外）：引脚分边仍要有确定结果。→ Task 5 `pins: terminal outside a narrow box still gets a side`。

---

## 文件结构

- Create `circuit/lib/chip-shape.js`：`CHIP_ICONS`、`CHIP_COLORS`、`chipShape(def)`、`partInfo(part, chips)`。只依赖 `parts.js`，让 `geometry.js` 能引用而不成环。
- Create `circuit/lib/chips.js`：适配层。`FORBIDDEN_IN_CHIP`、`CHIP_LIMITS`、`junctionPairs`、`expand`、`hasCycle`、`chipBudget`、`collectDefs`、`usedDefs`、`remapState`、`settleCircuit`、`tickCircuit`。
- Create `circuit/lib/pack.js`：框选、引脚识别、`checkPack`、`packChip`、`unpackChip`、`packMessage`。
- Create `circuit/lib/library.js`：「我的芯片」库的纯数据操作和 localStorage 读写。
- Create `circuit/lib/chip-art.js`：芯片画法 `drawChip`、只读查看 `chipViewSvg`。
- Modify `circuit/lib/geometry.js`、`circuit/lib/circuit.js`、`circuit/lib/solve.js`（一行）、`circuit/lib/editor.js`、`circuit/lib/share.js`、`circuit/view.js`、`circuit/app.js`、`circuit/index.html`、`circuit/styles.css`、`circuit/test/static.test.js`、`circuit/test/share.test.js`（一条断言）。
- Tests：`circuit/test/chip-shape.test.js`、`chips-expand.test.js`、`chips-budget.test.js`、`chips-state.test.js`、`pack.test.js`、`unpack.test.js`、`editor-chips.test.js`、`library.test.js`、`share-chips.test.js`、`chip-view.test.js`，以及共用的 `circuit/test/chip-helpers.js`。

---

### Task 1: 芯片外形，几何和连线认得芯片引脚

**Files:**
- Create: `circuit/lib/chip-shape.js`
- Modify: `circuit/lib/geometry.js:19-22,52-69,124-168`
- Modify: `circuit/lib/circuit.js:111-114`
- Create: `circuit/test/chip-helpers.js`
- Test: `circuit/test/chip-shape.test.js`

**Interfaces:**
- Produces:
  - `CHIP_ICONS: string[]`（12 个 emoji）、`CHIP_COLORS: string[]`（8 个颜色值）。
  - `chipShape(def) -> { terms: string[], termPos: {[term]: [x, y]}, body: {x0,x1,y0,y1}, half: number }`，按 `def` 对象用 `WeakMap` 记忆。
  - `partInfo(part, chips) -> { terms, termPos, body?, groups?, lever, label }`：普通零件返回 `PARTS[part.type]`；`chip` 返回 `{ ...chipShape(chips[ref]), lever: false, label: '芯片' }`；定义缺失时返回 `{ terms: [], termPos: {}, lever: false, label: '芯片' }`。
  - `terminalPoint(part, term, chips)`：第三个参数可选。`wirePoints(circuit, wire)`、`hitTest(circuit, ...)` 内部传 `circuit.chips`。
  - `circuit/test/chip-helpers.js`：`makeDef({ id, n = 1, pins, parts, wires, icon = 0, color = 0 })`，用 `build` 的写法造内部电路（零件行 `[id, type, x, y, rot?, params?]`，坐标以芯片中心为原点），返回完整芯片定义；`chipPart(id, ref, x, y, rot = 0)` 返回实例零件。后面所有芯片测试用它。

外形规则（spec 只说「间距一个网格、至少 3×3 格、由引脚最多的一边决定」，这里定死成整数格点）：

- `n` = 四边里引脚最多那一边的引脚数；`h = max(2, ceil((n + 1) / 2))`。引脚在 `x = ±h` 或 `y = ±h` 上，本体 `body = {x0: -h + 0.4, x1: h - 0.4, y0: -h + 0.4, y1: h - 0.4}`（`h = 2` 时本体约 3.2 格）。
- 一边有 `k` 个引脚时，沿边的坐标依次是 `-floor((k - 1) / 2) + i`（`i = 0..k-1`）。左右边沿 y 从上到下，上下边沿 x 从左到右。
- 接线点名 `'1'..'N'` 对应 `def.pins` 的顺序；第 `j` 个引脚按 `pins[j].side` 落到对应边，在该边的引脚里按 `pins` 顺序排位。

- [ ] **Step 1: 写失败的测试** `chip-shape.test.js`：
  - `shape of a 2-pin chip is at least 3x3`：左右各 1 个引脚 → `terms` 为 `['1','2']`，`termPos['1']` 为 `[-2, 0]`，`termPos['2']` 为 `[2, 0]`，`body.x1 - body.x0 >= 3`。
  - `pins spread one grid apart on the busiest side`：左边 4 个引脚 → `h === 3`，左边 y 依次 `-1, 0, 1, 2`，所有坐标是整数。
  - `terminalPoint rotates chip pins`：`rot = 1` 的实例 `(10, 10)`，`'1'` 在 `[10, 8]`（`rotatePoint([-2,0],1)` = `[0,-2]`）。
  - `hitTest finds chip terminals and body`：点在引脚上返回 `{kind:'terminal', part, term:'1'}`；点在中心返回 `{kind:'part', id}`。
  - `addWire accepts chip pins and rejects unknown pins`：`addWire(c, {part: chipId, term: '1'}, ...)` 成功，`term: '9'` 返回 `null`。
  - `chip with missing def has no terminals`：`partInfo` 返回空 `terms`，`hitTest` 不抛异常。

- [ ] **Step 2:** `node --test circuit/test/chip-shape.test.js` → FAIL（模块不存在）。
- [ ] **Step 3:** 实现 `chip-shape.js`；`geometry.js` 的 `terminalPoint`、`hitTest`（端点循环、`lever`、`body`）改用 `partInfo(p, circuit.chips)`；`circuit.js` 的 `validEnd` 改用 `partInfo(p, c.chips).terms`。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → 全部 PASS。
- [ ] **Step 5: Commit** `feat(circuit): 芯片外形和引脚坐标`

---

### Task 2: 展开芯片，连接关系和打包前一致

**Files:**
- Create: `circuit/lib/chips.js`
- Modify: `circuit/lib/solve.js:67-79`（`junctionWires` 开头加一行）
- Test: `circuit/test/chips-expand.test.js`

**Interfaces:**
- Consumes: `partInfo`、`terminalPoint(part, term, chips)`、`rotatePoint`（geometry.js）。
- Produces:
  - `FORBIDDEN_IN_CHIP: Set<string>`（见 Global Constraints）。
  - `junctionPairs(circuit) -> [{a: end, b: end}]`：和 `solve.js` 的 `junctionWires` 同一算法（按格点分组，后来的端点连到该格点第一个端点），但端点坐标用 `terminalPoint(p, t, circuit.chips)`，所以芯片引脚也参与。
  - `expand(circuit) -> circuit`：没有 `chip` 零件时原样返回同一个对象；否则返回 `{ rev, topoRev, nextId, parts, wires, junctionsExplicit: true }`（没有 `chips` 字段），按输入对象身份用 `WeakMap` 缓存。

展开规则：
- 实例 `I` 里的内部零件 `q` 变成 `I/q`，内部导线 `w` 变成 `I/w`，嵌套一层层拼接。坐标 `[I.x, I.y] + rotatePoint([q.x, q.y], I.rot)`，`rot = (q.rot + I.rot) % 4`，`via` 同样变换。
- 每一层（顶层和每个定义的内部电路）先用 `junctionPairs` 把「画在同一格点」的连接变成显式导线，id 为 `<前缀>j<序号>`（顶层前缀为空），不带 `r`（和 solve 的隐含导线一样用 `R_WIRE`）。
- 导线一端是实例 `I` 的引脚 `k`：改接到 `I/<pins[k-1].part>` 的 `pins[k-1].term`；该端仍是芯片引脚时继续往下解析。
- 输出带 `junctionsExplicit: true`；`solve.js` 的 `junctionWires(circuit)` 第一行 `if (circuit.junctionsExplicit) return [];`。这样展开后坐标偶然重合的零件不会多出连接（Review Focus 3），而每一层本来的重合连接已经显式化（Review Focus 2）。这是对「solve 一行不改」的唯一偏离，理由是反目标「打包后电路行为变了」。

- [ ] **Step 1: 写失败的测试** `chips-expand.test.js`。在 `chip-helpers.js` 里加共用断言 `assertSameSolve(flat, chipped, idOf)`：两个电路分别 `solve(expand(x), new Set())`，对 `flat` 的每个零件 `p`，`chipped` 结果里 `idOf(p.id)` 的 `v`、`i` 误差 ≤ 1e-9。
  - `expand leaves chip-free circuits untouched`：`expand(c) === c`。
  - `resistor chip solves like the flat circuit`：电池 + 两个电阻串联；把两个电阻手工做成定义（2 引脚）放在顶层，结果一致，`idOf('p2') === 'p9/p2'`。
  - `rotated chip solves the same at 90/180/270`：同一芯片 `rot = 1, 2, 3` 各求一次，结果和 `rot = 0` 一致；展开后内部零件坐标等于 `rotatePoint` 变换值。
  - `two-level nesting resolves pins through both levels`：外层定义里放一个内层芯片实例，外层引脚指向内层实例的 `'1'`；展开后导线端点是 `outer/inner/p2.a` 这样的三段 id，求解与平铺电路一致。
  - `inner coincident terminals stay connected`：定义内部两个电阻端点画在同一格点、没有导线，展开后仍连通（结果与平铺一致）。
  - `chip pin touching an outer terminal stays connected`：芯片引脚 `'1'` 与外部电池 `p` 端在同一格点、没有导线，展开后电流不为 0，与平铺电路一致。
  - `inner parts never junction with outer parts`：外部一个电阻的端点恰好落在某内部零件展开后的端点坐标上，二者没有导线；展开求解后该外部电阻电流为 0。
  - `expand is cached by circuit identity`：同一对象两次 `expand` 返回同一引用；`setParam` 改了外部电阻后得到新对象，展开结果反映新阻值。

- [ ] **Step 2:** `node --test circuit/test/chips-expand.test.js` → FAIL。
- [ ] **Step 3:** 实现 `junctionPairs`、`expand`；改 `solve.js` 一行。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → 全部 PASS。
- [ ] **Step 5: Commit** `feat(circuit): 求解前把芯片展开成普通零件`

---

### Task 3: 规模上限、循环引用、定义收集

**Files:**
- Modify: `circuit/lib/chips.js`
- Test: `circuit/test/chips-budget.test.js`

**Interfaces:**
- Produces:
  - `CHIP_LIMITS = Object.freeze({ depth: 8, parts: 2000, wires: 4000 })`。
  - `hasCycle(chips) -> boolean`：定义表里沿 `chip` 零件的 `ref` 有环。
  - `chipBudget(circuit) -> { ok: true } | { ok: false, reason: 'missing' | 'cycle' | 'depth' | 'parts' | 'wires' }`：只看定义表和顶层零件，不展开。`size(def) = 自身非芯片零件数/导线数 + Σ size(子芯片)`、`depth(def) = 1 + max depth(子芯片)`，记忆化；顶层实例累加 `size`，顶层非芯片零件和导线也计入。导线数不含 junction 导线。
  - `collectDefs(chips, ref) -> {[id]: def} | null`：`ref` 及它直接、间接引用的所有定义；缺任一个返回 `null`。
  - `usedDefs(circuit) -> {[id]: def}`：顶层芯片实例用到的定义闭包（分享时只带这些）。

- [ ] **Step 1: 写失败的测试**：
  - `budget accepts a small nested chip`：两层嵌套 → `{ ok: true }`。
  - `budget rejects depth over 8`：9 层链式嵌套 → `reason: 'depth'`；8 层 → ok。
  - `budget rejects huge fan-out before expanding`：7 层，每层定义放 10 个下一层实例，最底层 1 个电阻（展开后 10^7 个零件）→ `reason: 'parts'`，且测试在 1 秒内结束（证明没展开）。
  - `budget rejects too many wires`：零件不超、导线超 4000 → `reason: 'wires'`。
  - `budget rejects cycles and missing refs`：A 引用 B、B 引用 A → `'cycle'`；`ref` 不在表里 → `'missing'`。
  - `collectDefs returns the closure`：A 含 B，B 含 C → `collectDefs(chips, 'kA')` 的键是 `kA kB kC`；`usedDefs` 不含没被用到的定义。

- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现。`chipBudget` 先查 `missing`、再查 `cycle`，再记忆化算 `depth`/`size`。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 芯片规模上限和循环引用检查`

---

### Task 4: 运行状态迁移，编辑器改用适配层

**Files:**
- Modify: `circuit/lib/chips.js`
- Modify: `circuit/lib/editor.js`（`import`、`makeSpace`、`commit`、`setMode`、`restartTask`、`repair`、`undo`、`confirmClear`、`tick` 里的 `settle`/`tick` 调用；撤销栈条目结构）
- Test: `circuit/test/chips-state.test.js`

**Interfaces:**
- Consumes: `expand`（Task 2），引擎 `settle`、`tick`。
- Produces:
  - `remapState({ damage, relays, caps }, idMap) -> { damage, relays, caps }`：`idMap: [[旧前缀, 新前缀], ...]`。键 `k` 等于 `旧` 或以 `旧 + '/'` 开头时改成 `新 + k.slice(旧.length)`，取第一个匹配的映射；作用于 `damage.broken/hold/alarm`、`relays.on/hold`（`flips` 不变）、`caps.v`。`idMap` 为空或缺省时原样返回同一对象。
  - `settleCircuit(circuit, damage, relays, caps)`：没有芯片时等于 `settle(...)`；有芯片时 `{ ...settle(expand(circuit), ...), circuit }`（`circuit` 字段换回编辑电路）。
  - `tickCircuit(ws, dt)`：没有芯片时等于 `tick(ws, dt)`；有芯片时对 `{ ...ws, circuit: expand(ws.circuit) }` 调 `tick`，引擎返回传入的同一对象时返回原 `ws`，否则把 `circuit` 换回 `ws.circuit`。
  - editor.js：撤销栈条目从「电路」改成 `{ circuit, idMap }`（`idMap` 是撤销这一步时要用的映射，普通改动为 `null`）。`commit(state, circuit, { coalesce, extra, damage, idMap, undoMap })`：先 `remapState` 用 `idMap` 迁移当前运行状态，再 `settleCircuit`；推入撤销栈的条目带 `undoMap`。`undo` 先用条目的 `idMap` 迁移运行状态再 `settleCircuit`。`confirmClear` 推入 `{ circuit: c, idMap: null }`。

- [ ] **Step 1: 写失败的测试** `chips-state.test.js`：
  - `remapState renames by prefix`：`idMap = [['p4', 'p9/p4'], ['p2', 'p9/p2']]`，`caps.v = {p4: 1.2, p7: 0.3}`、`relays.on = {'p2/x': true}`、`damage.broken = {p4: true}` → `caps.v = {'p9/p4': 1.2, p7: 0.3}`、`relays.on = {'p9/p2/x': true}`、`damage.broken = {'p9/p4': true}`。
  - `settleCircuit keeps the editor circuit`：含芯片电路 `settleCircuit(c, createDamage()).circuit === c`，`result.parts['p9/p2']` 存在。
  - `tickCircuit charges a capacitor inside a chip`：芯片内电池经电阻给电容充电，`tickCircuit` 走 50 步 `dt = 0.05` 后 `caps.v['p9/p3'] > 0`，`ws.circuit` 仍是编辑电路。
  - `toggling an outer switch re-solves a chip circuit`：自由模式放好含芯片的电路，`toggle` 外部开关（只加 `rev`），新结果里芯片内电阻电流从 0 变为非 0；再 `setParam` 外部电阻，电流随之改变（展开缓存不返回旧电路）。
  - `undo entries carry idMap`：一次普通 `move` 后 `history.at(-1)` 形如 `{ circuit, idMap: null }`。

- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现 `remapState`、`settleCircuit`、`tickCircuit`；editor.js 全部 `settle`→`settleCircuit`、`tick`→`tickCircuit`，改撤销栈条目结构。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → 全部 PASS（现有 editor 测试只看 `history.length`，不受影响）。
- [ ] **Step 5: Commit** `feat(circuit): 编辑器经适配层求解，运行状态可按 id 映射迁移`

---

### Task 5: 框选打包（纯函数）

**Files:**
- Create: `circuit/lib/pack.js`
- Test: `circuit/test/pack.test.js`

**Interfaces:**
- Consumes: `wirePoints`、`terminalPoint`、`partInfo`、`FORBIDDEN_IN_CHIP`、`chipBudget`、`chipShape`、`PARTS[type].label`。
- Produces:
  - `normRect(rect) -> {x0, y0, x1, y1}`（`x0 <= x1`、`y0 <= y1`，拖动方向任意）。
  - `partsInRect(circuit, rect) -> Set<id>`：零件中心 `x0 <= x <= x1 && y0 <= y <= y1`。
  - `findPins(circuit, inside, rect) -> [{ part, term, side, at: [x, y] }]`：已按 spec 规则排好序。
  - `checkPack(circuit, rect) -> { ok: true, inside, pins } | { ok: false, reason, part?, other? }`，`reason ∈ 'empty' | 'noPins' | 'forbidden' | 'junction' | 'pinClash' | 'tooBig'`。
  - `packChip(circuit, rect, { id, n, icon, color }) -> { circuit, def, inst, idMap } | { error: <checkPack 的失败对象> }`。
  - `packMessage(circuit, fail) -> string`：`empty` →「框里没有零件」；`noPins` →「框里的零件要用导线连到框外，才有引脚」；`forbidden` →「把${label}移到框外」；`junction` →「${labelA}和${labelB}的接线点叠在一起，先拉开再用导线连」；`pinClash` →「芯片的引脚会碰到别的接线点，先挪开一点」；`tooBig` →「芯片太大了」；`offBoard` →「拆开后会超出画布，先把芯片往中间挪」；`clash` →「拆开的零件会碰到别的接线点，先挪开一点」；`pinStack` →「芯片引脚上叠着别的接线点，拆开后连法会变，先拉开再用导线连」（后三条给 Task 6 用）。

引脚规则（spec「打包」第 3 条，逐条落实）：
- 穿框导线 = 一端零件在 `inside`、另一端不在。同一接线点（`part.term`）多根穿框导线只算一个引脚，用 `circuit.wires` 里最前的那根定边和交点。
- 交点：取辅助折线 `[框内零件中心, ...wirePoints(从框内一端到框外一端), 框外零件中心]`，从起点往后走，**第一次**离开闭矩形的那一点（在边界上，即折线从闭矩形内走到矩形外的那一段与边界的交点）。起点按 `partsInRect` 的定义一定在闭矩形内，终点一定在矩形外，所以交点总存在——包括接线点本身在框外、整条导线都在框外的情况（窄框只框住零件中心），以及框外零件的接线点落进框内的情况。框内零件是芯片实例时同样用它的中心。交点落在哪条边就是哪一边；落在角上时按 左 > 右 > 上 > 下 取第一个包含该角的边。
- 每边内排序：左右边按 `at[1]` 升序，上下边按 `at[0]` 升序；相同时按 零件 id、接线点名 字典序。引脚顺序 = 左、右、上、下 四边拼接。

检查顺序：`empty` → `forbidden`（第一个按 `circuit.parts` 顺序的禁止零件）→ `noPins` → `junction`（框内零件的接线点和框外零件的接线点在同一格点）→ `pinClash`（新芯片放下后某个引脚和框外零件接线点在同一格点，但它们之间没有穿框导线对应）→ `tooBig`（打包后电路的 `chipBudget` 不通过）。

打包结果：
- 芯片中心 `[cx, cy] = [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)]`；实例 id `p${circuit.nextId}`，`rot: 0`，`params: { ref: id }`。
- 定义的 `circuit`：框内零件（只留 `id type x y rot params`，坐标减去中心）、两端都在框内的导线（`via` 减去中心；`r` 保留），`nextId` 取外层 `circuit.nextId`。
- 穿框导线：框内一端改成 `{ part: inst, term: String(k) }`，删掉它落在框内（闭矩形）的 `via` 拐点。
- 新电路 `chips = { ...circuit.chips, [id]: def }`；`nextId + 1`；`rev`、`topoRev` 各加 1。
- `idMap = [[q, `${inst}/${q}`] for q in inside]`（框内的芯片实例 `c2` 同样映射，内部 `c2/x` 随前缀一起改名）。

- [ ] **Step 1: 写失败的测试** `pack.test.js`：
  - `pins: several wires on one terminal make one pin`：框内电阻 `a` 端连两根穿框导线 → 只有 1 个引脚；两端都在框内的导线不成为引脚。
  - `pins: side and order are deterministic`：左边两根、上边一根穿框导线 → 引脚顺序先左（y 升序）后上；把 `circuit.wires` 顺序打乱后结果相同。
  - `pins: route leaving twice uses the first exit`：导线 `via` 先从右边出框、再绕回从上边出 → 这根属于右边。
  - `pins: corner exit prefers left`：交点正好在左上角 → `side === 'l'`。
  - `pins: equal coordinates sort by part id then term`。
  - `pins: terminal outside a narrow box still gets a side`：电阻中心 `(10,10)`、`rot = 0`，框 `[9,9]–[11,11]`，右端点 `(12,10)` 用导线向右连框外电池（整条导线在框外）→ 引脚 `side === 'r'`、`at` 为 `[11, 10]`；同一电阻 `rot = 1`、端点 `(10,12)` 向下连 → `side === 'b'`；框内是芯片实例、它的引脚在框外时同理有确定的边。三种情况打包后 `assertSameSolve` 与打包前一致。
  - `pins: multiple wires on one terminal use the earliest wire`：同一接线点两根穿框导线分别从左、右出框，`circuit.wires` 里靠前的从右出 → `side === 'r'`。
  - `pack rejects empty, forbidden and pinless boxes`：空框 → `'empty'`；框内有灯 → `'forbidden'`，`packMessage` 为「把小灯泡移到框外」；框内电阻没连外面 → `'noPins'`。
  - `pack rejects terminals touching across the box`：框内电阻端点与框外电池端点同格点、无导线 → `'junction'`（Review Focus 1）。
  - `pack rejects a pin landing on an outer terminal`：→ `'pinClash'`。
  - `pack keeps behaviour: resistors`：电池 + 两电阻，框住两电阻打包，`assertSameSolve(flat, packed, id => idMap 映射)`（`assertSameSolve` 来自 `chip-helpers.js`）。
  - `pack keeps behaviour: relay latch from level 40`：用 `togglePreset()`（`lib/tasks/toggle-preset.js`）框住 4 个继电器（不含按钮、显示器、电池），按住按钮前后各 `settle` 到稳定，打包前后继电器吸合集合（按映射比较）和显示器读数一致。
  - `pack keeps behaviour: capacitor`：电池—开关—电阻—电容，框住电阻和电容；两边同样 `tickCircuit` 30 步，电容电压一致。
  - `pack nests an existing chip`：框里有一个芯片实例 → 新定义内部含 `chip` 零件，`chips` 表含两层定义，`idMap` 含 `[c, 'pN/c']`。
  - `pack removes via points inside the box and rect may be dragged backwards`：`normRect({x0: 20, y0: 20, x1: 10, y1: 10})` 等于 `{x0:10,y0:10,x1:20,y1:20}`；穿框导线框内的 `via` 被删除。

- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现 `pack.js`。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 框选打包成芯片`

---

### Task 6: 拆开芯片（纯函数）

**Files:**
- Modify: `circuit/lib/pack.js`
- Test: `circuit/test/unpack.test.js`

**Interfaces:**
- Consumes: `junctionPairs`、`expand`（Task 2）、`rotatePoint`、`BOARD`。
- Produces: `unpackChip(circuit, instId) -> { circuit, idMap } | { error: { ok: false, reason: 'missing' | 'offBoard' | 'pinStack' | 'clash' } }`。
  - `connectionEdges(circuit) -> [{ ends: [endKey, endKey]（排序后）, r }]`：供 `unpackChip` 的等价校验和测试使用，定义见下方「连接等价校验」。

规则：
- 内部零件坐标 `[I.x, I.y] + rotatePoint([q.x, q.y], I.rot)`，`rot = (q.rot + I.rot) % 4`；`via` 同样变换。任一零件中心或 `via` 点超出 `[0, BOARD.w] × [0, BOARD.h]` → `'offBoard'`。
- 内部零件在 `parts` 里替换掉实例 `I` 原来的位置（按定义内部顺序展开），其余零件相对顺序不变——下面「同一格点」规则依赖这一点。
- 内部零件 id 在画布上没被占用就保留，被占用就用 `p${nextId++}` 重新分配；内部导线 id 同理用 `w${nextId++}`。最后 `nextId = max(nextId, 所有保留 id 的数字 + 1)`（分享校验要求 id 数字 < `nextId`）。
- 连到实例引脚 `k` 的外部导线改接 `pins[k-1]` 对应的新 id 接线点，`via` 不动。
- 引脚的「同一格点」连接：拆开前对输入电路调 `junctionPairs`，取一端是实例 `I` 引脚 `k` 的每一对（另一端是别的零件接线点或别的芯片引脚），记 `pins[k-1]` 对应的新 id 接线点为 `A`、另一端为 `X`。如果拆开后 `A` 与 `X` 在同一格点，**不补线**——`solve` 会重新生成这条隐含导线，再补一根就是两根 `R_WIRE` 并联、电阻减半（典型情况：芯片内部只有一个居中电阻，电阻端点的局部坐标 `[-2,0]` 正好等于引脚 `'1'` 的局部坐标）。否则拆开后补一根显式导线 `A—X`；id 用 `w${nextId++}`，不带 `r`、不带 `via`（和隐含导线一样用 `R_WIRE`，电阻不变）。不补这根线，引脚消失、内部接线点还原到别处，这条连接就断了；`clash` 检查看不到这种丢失。
- 拆开后的零件接线点与画布上原有零件的接线点在同一格点，且拆开前没有对应连接 → `'clash'`（Review Focus 4）。
- 连接等价校验 → `'pinStack'`：上面逐对补线的规则只看单条连接，看不到 `solve` 按新位置重新生成的整组隐含导线，所以最后对候选电路做一次整体比较。定义 `connectionEdges(c)`：`e = expand(c)`，边集合 = `e.wires` 加上（`e.junctionsExplicit` 为假时）`junctionPairs(e)`；每条边记为 `{ 无序端点对, r ?? R_WIRE }`，忽略导线 id 和 `via`（`solve` 不看它们）。拆开前的边集合里端点 id 按 `idMap` 前缀映射（`I/q/...` → `newId(q)/...`），与候选电路的边集合按**多重集合**比较，任何一条边多出、缺少或电阻不同都拒绝拆开，输入电路原样不变。会被它拦下的典型情况：引脚是该格点 `junctionPairs` 的星形中心、叠着 ≥2 个外部接线点、内部接线点没还原到引脚位置——拆开前是星形 `引脚—R1、引脚—R2…`，拆开后 `solve` 再生成 `R1—R2…`，加上补的 `A—R1、A—R2…`，星形变三角形。能通过的情况：中心不是引脚（内部零件替换实例原位置，中心仍是 `R1`）、外部接线点只有 1 个、或内部接线点正好还原到引脚位置（`A` 继承引脚在零件顺序里的位置，重新生成的星形与原来逐边相同）。检查顺序：`missing` → `offBoard` → `clash` → `pinStack`（`clash` 情况的边集合同样不一致，放在前面才能给出准确提示）。
- `chips` 表保留（内部嵌套的芯片实例还要用）；`rev`、`topoRev` 加 1。
- `idMap = [[`${I}/${q}`, newId(q)] for 每个内部零件]`（内部芯片实例的前缀映射会带上它更深的零件）。

- [ ] **Step 1: 写失败的测试** `unpack.test.js`：
  - `unpack restores the flat circuit`：Task 5 的电阻例子打包再拆开 → 求解结果与打包前一致；外部导线接回原接线点（`a.part`/`b.part` 是还原后的 id）。
  - `unpack follows rotation`：实例 `rot = 1` 拆开后内部零件 `rot` 加 1，坐标是旋转后的。
  - `unpack reassigns clashing ids and bumps nextId`：画布上已有 `p4`，内部也有 `p4` → 新 id 为 `p${old nextId}`，`idMap` 有 `['p9/p4', 'p<new>']`；结果 `nextId` 大于所有 id 数字。
  - `unpack refuses off-board and clashes`：实例挪到 `(1, 1)` → `'offBoard'`；内部零件会落在别的零件接线点上 → `'clash'`；两种情况输入电路原样不变。
  - `unpack keeps pin junctions as wires`：芯片引脚 `'1'` 与外部电池 `p` 端在同一格点、没有导线（自由模式拖动芯片即可出现），拆开后多出一根连 `pins[0]` 新 id 接线点和电池 `p` 端的导线、没有 `r`；`assertSameSolve` 与拆开前一致（按 `idMap` 映射）；同一芯片两个引脚分别靠重合连到两个外部零件时补两根。
  - `unpack does not double a junction when the inner terminal returns to the pin`：芯片内部只有一个居中电阻（局部 `[0,0]`、`rot = 0`，端点 `[-2,0]`/`[2,0]` 与引脚 `'1'`/`'2'` 坐标相同），外部电池 `p` 端与引脚 `'1'` 同格点、没有导线 → 拆开成功；结果的 `wires` 里**没有**连电阻 `a` 端与电池 `p` 端的显式导线；`connectionEdges` 按 `idMap` 映射后与拆开前相等（该格点上只有一条边）；`assertSameSolve` 一致。同一芯片引脚为星形中心、叠着电池 `p` 端和外部电阻 `B` 一端时同样成功且边集合相等。
  - `unpack refuses a pin with two stacked terminals`：芯片内部电阻**不**居中（端点不落在引脚位置），先放芯片 `I`，再放外部电阻 `B`、`C`，把 `B`、`C` 各一端都挪到 `I` 的引脚 `'1'` 所在格点、没有导线 → `reason === 'pinStack'`，输入电路原样不变，`packMessage` 为「芯片引脚上叠着别的接线点，拆开后连法会变，先拉开再用导线连」。
  - `unpack keeps a star when the pin is not the center`：先放电阻 `B`，再放芯片 `I`，再放电阻 `C`，三个接线点同格点 → 拆开成功；拆开后电路在该格点的连接边（显式导线 + `solve` 生成的隐含导线）与拆开前展开电路的边按 `idMap` 映射后相等，`assertSameSolve` 一致；只有 `B` 一个外部接线点、引脚是中心时同样成功且一致。
  - `unpack one level of a nested chip`：拆外层后，画布上出现内层芯片实例，`chips` 表仍含内层定义。

- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现 `unpackChip`。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 拆开芯片还原成零件`

---

### Task 7: 「我的芯片」库数据和编辑器动作

**Files:**
- Create: `circuit/lib/library.js`（本任务只写纯数据函数；localStorage 读写在 Task 9）
- Modify: `circuit/lib/editor.js`
- Test: `circuit/test/editor-chips.test.js`

**Interfaces:**
- Consumes: `checkPack`、`packChip`、`unpackChip`、`packMessage`（Task 5/6），`chipBudget`、`collectDefs`、`remapState`（Task 3/4），`commit(..., { idMap, undoMap })`（Task 4）。
- Produces（library.js 纯函数）：
  - `emptyLibrary() -> { next: 1, chips: [], hidden: [] }`（`chips` 是定义数组；`hidden` 是只因被嵌套才存着、不在元件栏显示的定义 id）。
  - `libraryDefs(lib) -> {[id]: def}`；`visibleChips(lib) -> def[]`（按 `n` 升序）。
  - `addDefs(lib, defs, visibleId) -> lib`：已存在的 id 跳过；`visibleId` 进可见列表（若原来在 `hidden` 里则移出），其余新加入的进 `hidden`；`next = max(next, 每个定义的 n + 1)`。
  - `removeChip(lib, id) -> lib`：从可见列表删掉 `id`，再删掉不再被任何可见定义引用的 `hidden` 定义；`next` 不变（编号不复用）。
- Produces（editor 状态和动作）：
  - `createEditor()` 增加 `library: emptyLibrary()`、`boxing: false`、`packDraft: null`、`peek: []`、`notice: null`。`notice` 形如 `{ text, seq }`，每次提示 `seq` 加 1。
  - `{ type: 'setLibrary', library }`：整体替换 `state.library`。
  - `{ type: 'startBox' }` / `{ type: 'cancelBox' }`：只在 `mode === 'free'` 生效；`cancelBox` 同时清空 `packDraft`。
  - `{ type: 'boxDrawn', rect }`：`checkPack` 失败 → 设 `notice = packMessage(...)`，保持 `boxing: true`；成功 → `packDraft = { rect, n: library.next }`。
  - `{ type: 'pack', id, icon, color }`：用 `packDraft.rect` 调 `packChip`，`n = library.next`；成功后 `commit(state, circuit, { idMap, undoMap: idMap.map(([a, b]) => [b, a]), extra: { selection: inst, boxing: false, packDraft: null, library: addDefs(library, collectDefs(circuit.chips, id), id) } })`；失败设 `notice`。`id` 由调用方生成（app.js 用 `'k' + 随机串`），测试传固定值。
  - `{ type: 'unpack', id }`：成功后 `commit(..., { idMap, undoMap: 反向映射 })`；失败设 `notice`。
  - `{ type: 'placeChip', ref, x, y }`：定义来自 `collectDefs(libraryDefs(library), ref)`，合并进 `circuit.chips`，`chipBudget` 不通过 → `notice`「芯片太大了」；否则新增实例零件 `p${nextId}`（`params: { ref }`），选中它。内部零件没有运行状态记录，即初始状态。
  - `{ type: 'collectChip', id }`：选中实例的定义闭包 `addDefs` 进库；`chipBudget({ chips: defs, parts: [实例] })` 不通过则 `notice`「芯片太大了」。不进撤销栈。
  - `{ type: 'deleteLibraryChip', id }`：`removeChip`。
  - `setMode`、`loadShared` 同时清 `boxing`、`packDraft`、`peek`。

- [ ] **Step 1: 写失败的测试** `editor-chips.test.js`：
  - `pack then undo restores the circuit`：打包后画布上出现 1 个 `chip` 零件，库 `visibleChips` 长度 1、`next === 2`；`undo` 后零件和导线与打包前 `deepEqual`。
  - `state survives pack, unpack, undo, undo`：电容已充到 >1 V、继电器已自锁（用 `relayCircuit` 的写法加自锁线）、保险丝已熔断；依次 `pack → unpack → undo → undo`，每一步后按当前 id 读出的电容电压（误差 1e-6）、继电器吸合、熔断都和第一步前一致。
  - `unpack and undo keep a centered single-resistor chip equivalent`：Task 6 那个居中单电阻芯片，引脚 `'1'` 只靠同一格点连电池 → `unpack` 后电阻电流与拆开前一致（误差 1e-9），`undo` 后电路与拆开前 `deepEqual`，电流仍一致。
  - `unpack and undo keep a pin-junction circuit running`：电池与芯片引脚只靠同一格点连接、芯片内有已充电电容；`unpack` 后电容电压（按新 id，误差 1e-6）和芯片内电阻电流不变，`undo` 后电路与拆开前 `deepEqual`，电容电压仍一致。
  - `placed chips start from the initial state`：从库拖出同一芯片的新实例，它内部的电容 `caps.v` 没有记录、继电器未吸合。
  - `failed box keeps boxing and shows a notice`：框里有开关 → `boxing === true`、`notice.text === '把开关移到框外'`；再失败一次 `notice.seq` 增加。
  - `chip numbers increase and never repeat`：打包两次 → `n` 为 1、2；删掉芯片 1 后再打包 → `n === 3`。
  - `deleting from library keeps placed chips working`（Review Focus 5）：放好芯片后 `deleteLibraryChip`，作品仍能 `toggle` 外部开关并求解出芯片内电流，`undo` 正常。
  - `budget is checked on pack, place and collect`：用 Task 3 的「10^7 零件」定义：塞进库后 `placeChip` → `notice` 「芯片太大了」且零件数不变；作品里有这种实例时 `collectChip` → 同样提示，库不变；框住多个大芯片 `boxDrawn` → `notice` 「芯片太大了」。三处都在 1 秒内返回。
  - `chip actions are ignored in task mode`：`mode === 'task'` 时 `startBox`、`placeChip` 返回原 state。

- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现 library.js 纯函数和 editor 动作。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 打包、拆开、我的芯片库进编辑器`

---

### Task 8: 分享链接 v2

**Files:**
- Modify: `circuit/lib/share.js`
- Modify: `circuit/test/share.test.js:51`（`o.v = 2` 现在是合法版本，改成 `o.v = 3`）
- Test: `circuit/test/share-chips.test.js`

**Interfaces:**
- Consumes: `partInfo`、`FORBIDDEN_IN_CHIP`、`chipBudget`、`hasCycle`、`usedDefs`、`CHIP_ICONS.length`、`CHIP_COLORS.length`。
- Produces:
  - `packCircuit(c)` 输出 `v: 2`；`usedDefs(c)` 非空时加 `k: [defRow...]`。`defRow = [id, n, icon, color, pins, nextId, p, w]`，`pins = [[part, term, side], ...]`，`p`、`w` 与顶层行格式相同（芯片零件 params 只含 `ref`）。
  - `unpackDefs(k) -> {[id]: def} | null`（导出给 Task 9 的 library.js 用）。
  - `unpackCircuit(obj)`：`v: 1` 走原逻辑；`v: 2` 先 `unpackDefs`，再按 v1 规则解析顶层（`type: 'chip'` 时 params 必须正好是 `{ ref }` 且 `ref` 在表里，接线点用 `partInfo(part, chips)` 校验），最后 `chipBudget` 不通过 → `null`。有芯片时结果带 `chips`。
  - `SHORTLINK_MAX = 16000`。

定义校验（任一不过整条链接作废）：
- `id` 匹配 `/^k[A-Za-z0-9]{1,24}$/` 且表内不重复；`n` 是 ≥ 1 的整数；`icon`、`color` 是合法下标。
- 内部零件 id 匹配 `p\d+` 且数字 < 定义的 `nextId`，导线 id 匹配 `w\d+`；内部坐标是整数且 `|x| <= BOARD.w`、`|y| <= BOARD.h`，`via` 同样。
- 内部零件类型是 `PARTS` 里的类型或 `chip`，且不在 `FORBIDDEN_IN_CHIP`；普通零件 params 用 `isValidParam` 校验。
- 所有定义读完后：`hasCycle` 为假；每个内部 `chip` 零件的 `ref` 在表里；内部导线端点和 `pins` 的 `(part, term)` 用 `partInfo(part, chips)` 校验存在；`side ∈ l r t b`；引脚不重复。

- [ ] **Step 1: 写失败的测试** `share-chips.test.js`：
  - `v1 links still decode`：手写一个 `v: 1` 的对象压缩后 `decodeCircuit` 成功，没有 `chips` 字段。
  - `v2 round trip keeps chips`：含两层嵌套芯片的电路 `decodeCircuit(encodeCircuit(c))` 的 `parts`、`wires`、`chips` 与原电路 `deepEqual`（库外多余的定义不进链接）。
  - `v2 rejects bad defs`：分别构造 循环引用、悬空 `ref`、定义里有开关、引脚指向不存在的接线点、引脚指向内层芯片不存在的引脚号、坐标超范围、`n` 为 0 → 全部 `null`。
  - `v2 rejects oversized chips before expanding`：Task 3 的 10^7 零件定义编码进链接 → `null`，1 秒内返回。
- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现；改 `share.test.js:51`。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 分享链接 v2 带上芯片`

---

### Task 9: 库的 localStorage 读写

**Files:**
- Modify: `circuit/lib/library.js`
- Test: `circuit/test/library.test.js`

**Interfaces:**
- Consumes: `unpackDefs`（Task 8，校验定义）、`emptyLibrary`（Task 7）。
- Produces:
  - `LIBRARY_KEY = 'circuit.chips.v1'`。
  - `loadLibrary(storage) -> lib`：`storage.getItem` 抛异常、值为 `null`、JSON 坏、结构不对、任一定义校验不通过 → `emptyLibrary()`。`hidden` 里不存在的 id 丢掉。
  - `saveLibrary(storage, lib) -> boolean`：`setItem` 抛异常返回 `false`，不抛。
  - 存储格式：`{ next, chips: [def...], hidden: [id...] }`，定义原样存（不用分享的紧凑写法）。

- [ ] **Step 1: 写失败的测试** `library.test.js`（用假 storage 对象）：
  - `load returns empty on missing, broken or throwing storage`：`getItem` 返回 `null` / `'{'` / `'{"next":"x"}'` / 抛异常 → `deepEqual(emptyLibrary())`。
  - `load rejects a library containing a bad def`：定义里有灯 → 空库。
  - `save then load round trips`：`deepEqual`。
  - `save swallows quota errors`：`setItem` 抛异常 → 返回 `false`。

- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 我的芯片库存进浏览器`

---

### Task 10: 芯片的画法、元件栏、面板、只读查看

**Files:**
- Create: `circuit/lib/chip-art.js`
- Modify: `circuit/view.js`（`partItems`、`renderPalette`、`renderPanel`、新增 `renderChipView`、`renderPackBox`、`render` 里调用）
- Modify: `circuit/index.html`（新增 `#chipView`、`#packBox`、顶栏 `#chipBtn`「🧩 做芯片」、`#boxRect` 叠加层放在 `#overlay` 里由 app 画）
- Modify: `circuit/styles.css`
- Test: `circuit/test/chip-view.test.js`

**Interfaces:**
- Consumes: `chipShape`、`CHIP_ICONS`、`CHIP_COLORS`、`visibleChips`、`libraryDefs`、editor 的 `boxing`、`packDraft`、`peek`、`library`。
- Produces:
  - `drawChip(part, def, style) -> string`：`<g class="part-art chip ...">`，矩形本体填 `CHIP_COLORS[def.color]`，中间 `CHIP_ICONS[def.icon]` 和「芯片 N」，每个引脚一段短线、端点圆，旁边小编号（`class="pin-no"`）。文字随 `rot` 保持正向。实物、符号两种 `style` 输出相同。
  - `chipMiniArt(def) -> string`：元件栏小图。
  - `chipViewSvg(def, chips, style) -> string`：只读内部电路的 `<svg>`，复用 `drawPart`、`wirePoints` 画零件和导线；每个 `pins[k-1]` 指向的接线点旁画编号 `k`（`class="pin-no"`）；内部的芯片实例用 `drawChip` 画，并带 `data-peek="<ref>"`。
  - 面板：选中芯片时标题「芯片 N」，按钮 `data-action="peek"`「看里面」、`"unpack"`「拆开」、`"collect"`「收进我的芯片」（定义已在库里时不显示）、`"rotate"`、`"deletePart"`。
  - 元件栏：自由模式在零件列表后加 `<div class="pal-group">我的芯片</div>`，每个可见芯片一项 `class="pal-item chip" data-chip="<id>"`，带删除按钮 `data-chip-del="<id>"`；没有芯片时显示一行说明「点顶栏的做芯片，把一块电路打包」。`paletteKey` 包含 `library`。
  - `#chipView`：`state.peek` 非空时显示栈顶定义的 `chipViewSvg`，有「返回」`data-peek-back`、「关闭」`data-peek-close`。
  - `#packBox`：`state.packDraft` 非空时显示「芯片 N」、12 个图标按钮 `data-icon`、8 个颜色按钮 `data-color`、「确定」`data-pack="ok"`、「取消」`data-pack="cancel"`。
  - 顶栏 `#chipBtn` 只在自由模式显示，`boxing` 时加 `on`。
  - editor 增加动作 `{ type: 'peekChip', ref }`（入栈，`ref` 必须在当前电路 `chips` 里）、`{ type: 'peekBack' }`、`{ type: 'peekClose' }`。

- [ ] **Step 1: 写失败的测试** `chip-view.test.js`（参照 `view-tasks.test.js` 的写法测 HTML 字符串和纯函数）：
  - `drawChip shows icon, number and pin labels`：输出含 `芯片 3`、该图标、`pin-no` 出现次数等于引脚数；两种 `style` 输出相同。
  - `chipViewSvg labels pins and links nested chips`：两层定义 → 含 `data-peek="kInner"`，编号 1..N 都在。
  - `peek stack pushes, pops and closes`：`peekChip` 两次 → `peek.length === 2`；`peekBack` → 1；`peekClose` → 0；不在 `chips` 里的 `ref` 不入栈。
  - `palette lists library chips only in free mode`（用 view-sync 测试里的假 DOM 方式，或把元件栏 HTML 抽成纯函数 `paletteHtml(state, space)` 测）。
- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** `node --test circuit/test/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(circuit): 画出芯片、我的芯片分组和只读查看`

---

### Task 11: app.js 接线、分享提示、静态检查、预览

**Files:**
- Modify: `circuit/app.js`
- Modify: `circuit/test/static.test.js:28-37`
- Modify: `circuit/styles.css`（框选矩形样式）

**Interfaces:**
- Consumes: 上面所有动作；`loadLibrary`、`saveLibrary`、`LIBRARY_KEY`；`SHORTLINK_MAX`；`terminalPoint(part, term, chips)`。

要做的事：
- 启动时 `dispatch({ type: 'setLibrary', library: loadLibrary(globalThis.localStorage) })`（`localStorage` 访问本身可能抛异常，包 try/catch，失败传 `null` 给 `loadLibrary`，它返回空库）。`dispatch` 后 `state.library !== 上一次` 时 `saveLibrary`。
- `state.notice.seq` 变了就 `showToast(notice.text)`。
- `#chipBtn` 点击：`boxing` 时 `cancelBox`，否则 `startBox`。`boxing` 时画布上的指针按下不走原手势：按下记起点，移动时在 `#overlay` 画虚线矩形，松开 `dispatch({ type: 'boxDrawn', rect })`（网格坐标，用现有 `toGrid`）。双指仍然平移画布（沿用现有多指判断）。`Escape` 键 `cancelBox`。
- `#packBox` 点击：选图标、选颜色存在本地变量（默认 0、0），确定时 `dispatch({ type: 'pack', id: 'k' + 随机 10 位 base36, icon, color })`，取消 `cancelBox`。
- 元件栏：`pointerdown` 在 `[data-chip-del]` 上 → `deleteLibraryChip`；在 `.pal-item.chip` 上 → 拖出逻辑同普通零件，松手 `dispatch({ type: 'placeChip', ref, x, y })`，拖动影子用 `chipMiniArt`。
- 面板 `data-action`：`peek` → `peekChip`（ref 取选中实例的 `params.ref`）、`unpack`、`collect` → `collectChip`。`#chipView` 点击：`data-peek` / `data-peek-back` / `data-peek-close`。
- `app.js:131,185` 的 `terminalPoint` 调用传第三个参数 `circuit().chips`。
- 分享：`code.length > SHORTLINK_MAX` 时不请求短链，`showToast('作品太大，没法生成短链接')`，直接用长链接。
- `static.test.js` 的「不许 localStorage」检查放开 `app.js` 和 `lib/library.js` 两个文件（其余文件仍禁止）。

- [ ] **Step 1:** 先实现 app.js 改动，运行 `node --test circuit/test/static.test.js` → FAIL（`app.js` 含 `localStorage`）。
- [ ] **Step 2:** 改 `static.test.js`：放行名单只有 `app.js`、`lib/library.js`，其余文件仍禁止 `localStorage`；再运行 → PASS。
- [ ] **Step 3:** `node --test circuit/test/*.test.js` 与 `node --test tests/*.test.mjs` → 全部 PASS。
- [ ] **Step 4: 手动验证**（本地 `python3 -m http.server` 打开 `circuit/index.html`，桌面宽度和手机宽度各走一遍）：
  1. 搭「电池—开关—电阻—电阻—灯」，点「做芯片」框住两个电阻 → 弹出面板，显示「芯片 1」，确定后两电阻变成一个芯片，灯亮度不变。
  2. 拨开关，灯照常亮灭；撤销回到打包前。
  3. 框住开关 → 提示「把开关移到框外」，仍在框选状态。
  4. 从「我的芯片」拖出第二个芯片，旋转 90°，连线后能用。
  5. 选中芯片点「看里面」，看到两个电阻和引脚编号；两层嵌套时能点进去再返回。
  6. 「拆开」后还原成两个电阻，导线接回原处。
  7. 分享，打开链接（无痕窗口）能看到芯片；面板有「收进我的芯片」。旧的 v1 链接（从 `main` 分支生成一条）照样打开。
  8. 刷新页面，「我的芯片」还在；在无痕窗口禁用存储时不报错。
- [ ] **Step 5: Commit** `feat(circuit): 网页版接上芯片的框选、拖出、查看和分享`
- [ ] **Step 6:** 发预览给用户（编排器负责），用户确认后再合并。
