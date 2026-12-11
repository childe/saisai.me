# 电路实验室 · 自带模块（网页版） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 自由搭建的零件栏里加 6 个自带模块（锁存器、翻转开关、计数开关（3 档）、计数器（0–9）、闪烁器、延时器），能摆放、接线、看里面、拆开、嵌进玩家模块；分享链接和「我的模块」库里只记编号。

**Architecture:** 新文件 `circuit/lib/builtin-chips.js` 用零件表和导线表手写 6 块真实电路，导出一张冻结的「自带表」。`share.js` 的 `unpackDefs` 在校验前从自带表补齐 `b…` 引用；`packCircuit`、`library.js` 写出时滤掉 `b…` 定义；`editor.js` 放置时从自带表取定义，写库动作遇到 `b…` 不处理。画法上定义多一个 `labels` 字段，引脚旁写字。

**Tech Stack:** 原生 ES modules，测试用 `node --test`（无 package.json，无依赖）。

**Spec:** `/Users/jialiu/Projects/saisai.me/.worktrees/20261211-195244-circuit-builtin-modules/docs/superpowers/specs/2026-12-11-circuit-builtin-modules-design.md`

## Global Constraints

- 所有路径相对仓库根 `circuit/`。跑测试：`cd circuit; node --test test/<file>.test.js`，全量：`cd circuit; node --test test/`（基线 535 个测试全过）。用 `;` 连接命令。
- 自带编号固定：`bLatch`、`bToggle`、`bCount3`、`bCounter`、`bFlasher`、`bDelay`，零件栏按这个顺序排。编号判断一律用 `isBuiltinId(id)`（`/^b/`）。
- 名字固定为：`锁存器`、`翻转开关`、`计数开关（3 档）`、`计数器（0–9）`、`闪烁器`、`延时器`。不经过 `cleanName`。
- 引脚顺序和标签（`labels` 与 `pins` 等长、一一对应；负极用 `−` U+2212）：
  - 锁存器 `+ 设 复 出 −`；翻转开关 `+ 按 出 −`；计数开关 `+ 按 出1 出2 出3 −`；计数器 `+ 按 1 2 4 8 −`；闪烁器 `+ 出 −`；延时器 `+ 入 出 −`。
- 自带模块内部不放电池、按钮、开关、灯、显示器，也不放 `FORBIDDEN_IN_CHIP` 里任何零件。
- 电池：计数器按 4 节设计，其余 5 块按 2 节设计。面板文字（定义字段 `note`）：计数器 `接 4 节电池。别和灯共用电池，灯会烧`，其余 `接 2 节电池`。
- 自带定义内部零件 id 必须是 `p<数字>`、导线 id 必须是 `w<数字>`，`circuit.nextId` 大于所有编号（拆开后的零件会进分享链接，`share.js` 的 `idOk` 只认这种 id）。源码里用可读名字写，由 `builtinDef` 换成 `p1…`/`w1…`。
- 布局：内部零件中心和导线拐点的范围宽、高都不超过 50 格，原点落在范围中心；内部任何两个接线点不在同一格点上（同格点会被 `junctionPairs` 当成接通）。
- 自带电路上线后不改；改就换新编号，旧编号保留（Task 7 用指纹测试锁住）。
- 写库、写分享链接时 `b…` 定义永远不出现；读时 `k` 数组里出现 `b…` 编号整份作废（现有 `^k` 正则已拦，不要放宽）。

## Review Focus

1. 玩家模块里嵌了自带模块，收进库后刷新页面：`loadLibrary` 必须能从自带表补齐引用，玩家模块不能因此被当成坏数据丢掉（Task 5 测试）。
2. 链接里 `k` 数组混进 `bToggle` 这种编号想覆盖自带电路：整份链接被拒（Task 4 测试）。
3. 两个自带模块共用一节 2 节电池：各自行为不受影响（Task 3 测试 `two builtins share one battery`）。
4. 删「我的模块」里一个玩家模块时，它通过自带模块间接引用的隐藏定义不能被误删；用 `b…` 编号发 `deleteLibraryChip`、`renameChip`、`collectChip` 时库和电路都不变（Task 5 测试）。
5. 自带模块摆在画布边上再拆开：给出现有的「放不下」提示，电路不变、不抛异常（Task 1 布局测试的反例）。

---

### Task 1: 自带表骨架 + 锁存器、翻转开关

**Files:**
- Create: `circuit/lib/builtin-chips.js`
- Create: `circuit/test/builtin-helpers.js`
- Create: `circuit/test/builtin-chips.test.js`

**Interfaces:**
- Produces（`lib/builtin-chips.js`）：
  - `isBuiltinId(id: string) => boolean` —— `typeof id === 'string' && id.startsWith('b')`。
  - `builtinDef({ id, name, icon, color, note, pins, parts, wires }) => def` —— 构造并深冻结一份定义。`parts` 行 `[名字, type, x, y, params?, extra?]`（同 `presetCircuit`，`extra` 可带 `tag`、`rot`）；`wires` 行 `[a, b, extra?]`，端点写 `'名字.端'`，`extra.via` 是拐点；`pins` 行 `[label, '名字.端', side]`。做的事：零件按出现顺序换成 `p1…`，导线换成 `w<零件数+1>…`；`params` 和 `defaultParams(type)` 合并；算所有零件中心和拐点的包围盒，整体平移 `-Math.round(中点)`，让原点落在中心；`n: 0`；`labels` 取自 `pins` 每行第 1 项；`circuit.nextId = 最大编号 + 1`。返回 `{ id, n: 0, icon, color, name, note, labels, pins: [{ part, term, side }], circuit: { nextId, parts, wires } }`。导线端点或引脚指向不存在的名字时 `throw`。
  - `BUILTIN_ORDER: readonly string[]` —— 6 个编号，按 Global Constraints 的顺序（本任务只先放 `bLatch`、`bToggle`，Task 2、3 追加）。
  - `BUILTIN_CHIPS: Readonly<Record<string, def>>` —— `id → def`。
  - `builtinDefs(refs: Iterable<string>) => Record<string, def> | null` —— 取这些编号以及它们递归引用的自带定义；有任何一个编号不在自带表里返回 `null`。
- Produces（`test/builtin-helpers.js`，Task 2、3 复用）：
  - `benchCircuit(ref, { cells = 2, buttons = [], switches = [], lamps = [], display = false, chips, plus = '+', minus = '−' }) => circuit` —— 造台架电路。实例（`type: 'chip'`，`ref`，放在 (42, 27)）；电池（`cells`）的 `p` 接标签为 `plus` 的引脚、`n` 接标签为 `minus` 的引脚；`buttons`/`switches` 里每个标签一个按钮/开关，`a` 接电池 `p`，`b` 接该标签的引脚；`lamps` 里每个标签一盏灯，`a` 接该引脚、`b` 接电池 `n`；`display` 为真时加显示器，`i1/i2/i4/i8` 接引脚 `1/2/4/8`，`g` 接电池 `n`。`chips` 缺省为 `builtinDefs([ref])`；传入时（嵌套用例，`ref` 是玩家模块）原样用。
    - 标签：`labelsOf(def) = def.labels ?? def.pins.map((_, i) => String(i + 1))`（玩家模块没有 `labels`，就用引脚序号当标签，调用方用 `plus`、`minus` 指明哪两个序号接电池）。标签 → 引脚 term 用 `String(labels.indexOf(label) + 1)`。
    - id 一律满足分享校验（`p<数字>`、`w<数字>`，都小于 `nextId`），这样同一个台架电路能直接走分享往返：电池 `p1`、实例 `p2`、显示器 `p3`；标签下标为 `i` 的灯 `p${20 + i}`、按钮 `p${40 + i}`、开关 `p${60 + i}`；导线从 `w100` 起顺序编号；`nextId = 200`。零件彼此摆开，接线点不重合。
  - `loadBench(circuit) => state` —— `createEditor()` + `{ type: 'loadShared', circuit }`，再 `tick` 10 次（dt 0.05）。
  - `bench(ref, opts) => state` —— `loadBench(benchCircuit(ref, opts))`。
  - `structureChecks(def)` —— 断言：内部没有 `FORBIDDEN_IN_CHIP` 和 `battery`；`chipBudget({ chips: builtinDefs([def.id]), parts: [实例], wires: [] }).ok`；零件 id 匹配 `^p\d+$`、导线 id 匹配 `^w\d+$`、都小于 `nextId`；零件中心和拐点的 x、y 跨度都 ≤ 50，且 `|min + max| ≤ 1`（原点在中心）；内部任何两个接线点不同格点（`terminalPoint(part, term, chips)`）；`labels.length === pins.length`；对 rot 0–3 各造一个空画布电路、实例放在 (42, 27)，`unpackChip(c, 实例id)` 没有 `error`。

- [ ] **Step 1: 写失败的测试 `test/builtin-chips.test.js`**

```js
test('latch & toggle: structure, budget, layout', () => {
  for (const id of ['bLatch', 'bToggle']) structureChecks(BUILTIN_CHIPS[id]);
  assert.deepEqual(BUILTIN_CHIPS.bLatch.labels, ['+', '设', '复', '出', '−']);
  assert.deepEqual(BUILTIN_CHIPS.bToggle.labels, ['+', '按', '出', '−']);
  assert.equal(BUILTIN_CHIPS.bLatch.name, '锁存器');
  assert.equal(BUILTIN_CHIPS.bToggle.note, '接 2 节电池');
  assert.ok(Object.isFrozen(BUILTIN_CHIPS.bToggle.circuit.parts[0]));
});

test('builtinDefs resolves known ids and rejects unknown', () => {
  assert.deepEqual(Object.keys(builtinDefs(['bToggle'])), ['bToggle']);
  assert.equal(builtinDefs(['bNope']), null);
  assert.equal(isBuiltinId('bToggle'), true);
  assert.equal(isBuiltinId('k3'), false);
});

test('latch: 设 sets, 出 stays on, 复 clears', () => {
  let s = bench('bLatch', { buttons: ['设', '复'], lamps: ['出'] });
  assert.equal(lit(s, '出'), false);
  s = tap(s, '设');
  assert.equal(lit(s, '出'), true);
  s = ticks(s, 20);
  assert.equal(lit(s, '出'), true);
  s = tap(s, '复');
  assert.equal(lit(s, '出'), false);
  s = tap(s, '设');
  assert.equal(lit(s, '出'), true);
});

test('toggle: each tap flips 出, holding flips once', () => {
  let s = bench('bToggle', { buttons: ['按'], lamps: ['出'] });
  const got = [];
  for (let i = 0; i < 4; i++) { s = tap(s, '按'); got.push(lit(s, '出')); }
  assert.deepEqual(got, [true, false, true, false]);
  s = ticks(press(s, '按'), 40);
  assert.equal(lit(s, '出'), true);
  s = ticks(release(s, '按'), 10);
  assert.equal(lit(s, '出'), true);
});

test('a builtin at the board edge refuses to unpack without throwing', () => {
  // 实例放在 (5, 5)，rot 0：unpackChip 返回 error.reason === 'offBoard'；
  // 经 editor 的 'unpack' 动作：电路不变，state.notice 有字
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit; node --test test/builtin-chips.test.js`
Expected: FAIL，`Cannot find module '../lib/builtin-chips.js'`

- [ ] **Step 3: 在 `lib/builtin-chips.js` 实现 `builtinDef`、`isBuiltinId`、`builtinDefs`、`BUILTIN_ORDER`、`BUILTIN_CHIPS`，写出锁存器和翻转开关**

文件头注释写清「改电路就换新编号」。每块电路上方用注释写「引脚 → 原关卡里连到的全部内部接线点」对照表。

锁存器 `bLatch`（第 39 关 `ch6-logic.js` 的 `latchPreset`，去掉电池、开关、按钮、灯；关卡的「清零」开关换成继电器 `RR`（tag `复`），主继电器 `R` tag `继电器`，摆放沿用关卡坐标）：
- 内部导线：`RR.nc → R.com`（自锁经过 `复` 的常闭）、`R.no → R.y`（答案线，自锁）、`R.x → RR.x`（两条地线连成一个网络）。
- 引脚：`+ = RR.com`(l)、`设 = R.y`(l)、`复 = RR.y`(l)、`出 = R.no`(r)、`− = R.x`(b)。
- icon 7（🔒），color 3。

翻转开关 `bToggle`（`tasks/toggle-preset.js`，去掉 `D`、`BAT`、`K` 及只连它们的导线；保留 tag）：
- 补两根答案线：`Q.no → PQ.nc`、`Q.nc → PM.nc`。
- 对照表：`按` ← `K.a`：`PM.x`；`−` ← `BAT.n`：`M.x`（`D.g` 外部）；`+` ← `BAT.p`：`M.com`（`K.b` 外部）；`出` ← `D.i1`：`Q.no`。都只有一个点，不用补线。
- 引脚：`+`(l)、`按`(l)、`出`(r)、`−`(b)。icon 3（🔁），color 2。

两块的 `note` 都是 `接 2 节电池`。

- [ ] **Step 4: 写 `test/builtin-helpers.js` 并跑测试**

Run: `cd circuit; node --test test/builtin-chips.test.js`
Expected: PASS（5 个测试）

- [ ] **Step 5: 跑全量确认没碰坏**

Run: `cd circuit; node --test test/`
Expected: 全部 pass，0 fail

- [ ] **Step 6: Commit**

```bash
git add circuit/lib/builtin-chips.js circuit/test/builtin-helpers.js circuit/test/builtin-chips.test.js
git commit -m "feat(circuit): 自带模块表，先放锁存器和翻转开关"
```

---

### Task 2: 计数开关（3 档）、计数器（0–9）

**Files:**
- Modify: `circuit/lib/builtin-chips.js`
- Modify: `circuit/test/builtin-chips.test.js`

**Interfaces:**
- Consumes: Task 1 的 `builtinDef`、`BUILTIN_CHIPS`、`BUILTIN_ORDER`、`bench`、`tap`、`press`、`release`、`ticks`、`lit`、`shown`、`structureChecks`。
- Produces: `BUILTIN_CHIPS.bCount3`、`BUILTIN_CHIPS.bCounter`，`BUILTIN_ORDER` 依次追加。

- [ ] **Step 1: 写失败的测试**

```js
test('count3 & counter: structure, budget, layout', () => {
  for (const id of ['bCount3', 'bCounter']) structureChecks(BUILTIN_CHIPS[id]);
  assert.deepEqual(BUILTIN_CHIPS.bCount3.labels, ['+', '按', '出1', '出2', '出3', '−']);
  assert.deepEqual(BUILTIN_CHIPS.bCounter.labels, ['+', '按', '1', '2', '4', '8', '−']);
  assert.equal(BUILTIN_CHIPS.bCounter.note, '接 4 节电池。别和灯共用电池，灯会烧');
  assert.equal(BUILTIN_CHIPS.bCounter.circuit.parts.filter(p => p.type === 'relay').length, 29);
  // 「现 / 下 / 按」三组 tag 都在
  for (const t of ['现1', '现2', '现4', '现8', '下1', '下2', '下4', '下8', '按']) {
    assert.ok(BUILTIN_CHIPS.bCounter.circuit.parts.some(p => p.tag === t), t);
  }
});

const outs3 = s => ['出1', '出2', '出3'].map(l => lit(s, l));

test('count3: starts on 出1, each tap moves on and wraps, exactly one lit', () => {
  let s = bench('bCount3', { buttons: ['按'], lamps: ['出1', '出2', '出3'] });
  assert.deepEqual(outs3(s), [true, false, false]);
  const got = [];
  for (let i = 0; i < 6; i++) { s = tap(s, '按'); got.push(outs3(s)); }
  assert.deepEqual(got, [
    [false, true, false], [false, false, true], [true, false, false],
    [false, true, false], [false, false, true], [true, false, false],
  ]);
});

test('count3: holding moves only one step', () => {
  let s = bench('bCount3', { buttons: ['按'], lamps: ['出1', '出2', '出3'] });
  s = ticks(press(s, '按'), 40);
  s = ticks(release(s, '按'), 10);
  assert.deepEqual(outs3(s), [false, true, false]);
});

test('counter: 10 taps read 1..9 then 0 on 4 cells', () => {
  let s = bench('bCounter', { cells: 4, buttons: ['按'], display: true });
  assert.equal(shown(s), 0);
  const got = [];
  for (let i = 0; i < 10; i++) { s = tap(s, '按'); got.push(shown(s)); }
  assert.deepEqual(got, [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
});

test('counter: holding adds only 1', () => {
  let s = bench('bCounter', { cells: 4, buttons: ['按'], display: true });
  s = ticks(press(s, '按'), 40);
  assert.equal(shown(s), 1);
  s = ticks(release(s, '按'), 10);
  assert.equal(shown(s), 1);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit; node --test test/builtin-chips.test.js`
Expected: FAIL，`BUILTIN_CHIPS.bCount3` 为 undefined

- [ ] **Step 3: 写出计数开关 `bCount3`**

来源 `tasks/count3-preset.js`，去掉 `D`、`BAT`、`K` 及只连它们的导线，坐标沿用（`builtinDef` 自动居中）。补两根答案线：`Q1.no → PM2.nc`、`Q1.nc → Q2b.com`。

对照表与补线：
- `按` ← `K.a`：`PM1.x`、`PM2.y` → 补内部导线 `PM1.x → PM2.y`，引脚指 `PM1.x`。
- `−` ← `BAT.n`：`M1.x`、`Q2b.x`（`D.g` 外部）→ 补内部导线 `M1.x → Q2b.x`，引脚指 `M1.x`。
- `+` ← `BAT.p`：`M2.com`（`K.b` 外部）。
- 译码直接取现有触点网络，不加继电器（数只会是 0、1、2，`现1`、`现2` 不会同时吸合）：`出1 = Q2b.nc`（现1 常闭 → 现2 常闭，只有数是 0 时接到正极）、`出2 = Q1.no`、`出3 = Q2a.no`。

引脚 side：`+`、`按` 在 l，`出1/出2/出3` 在 r，`−` 在 b。icon 2（🚦），color 0。`note`：`接 2 节电池`。

- [ ] **Step 4: 写出计数器 `bCounter`**

来源 `tasks/counter-preset.js` 的 `COUNTER_PARTS`、`COUNTER_WIRES`，去掉 `D`、`BAT`、`K` 及只连它们的导线（`counter-preset.js:126–136`），零件 tag 照抄。连线拓扑和继电器分组照搬，坐标**重新排**：关卡里继电器中心横跨 56 格，超出 50 格上限。做法：把上排、下排各拆成两排，共 4 排（每排 ≤ 8 个继电器，间距 4 格），旋转方向沿用（上排类 rot 1、下排类 rot 3），导线拐点按新位置重画或去掉（不带 `via` 的导线也合法）。`structureChecks` 是验收标准。

对照表与补线（设计文档原表）：
- `按` ← `K.a`：`PM1.x`、`PM2.y` → 补 `PM1.x → PM2.y`，引脚指 `PM1.x`。
- `−` ← `BAT.n`：`M1.x`、`M2.y` → 补 `M1.x → M2.y`，引脚指 `M1.x`。
- `+` ← `BAT.p`：`M2.com`。
- `1/2/4/8` ← `D.i1/i2/i4/i8`：`Q1a.no`、`Q2a.no`、`Q4a.no`、`Q8a.no`。

引脚 side：`+`、`按` 在 l，`1/2/4/8` 在 r，`−` 在 b。icon 6（🎲），color 4。`note`：`接 4 节电池。别和灯共用电池，灯会烧`。

- [ ] **Step 5: 跑测试确认通过**

Run: `cd circuit; node --test test/builtin-chips.test.js`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add circuit/lib/builtin-chips.js circuit/test/builtin-chips.test.js
git commit -m "feat(circuit): 自带计数开关和计数器"
```

---

### Task 3: 闪烁器、延时器

**Files:**
- Modify: `circuit/lib/builtin-chips.js`
- Modify: `circuit/test/builtin-chips.test.js`

**Interfaces:**
- Consumes: Task 1 的工具和测试 helper。
- Produces: `BUILTIN_CHIPS.bFlasher`、`BUILTIN_CHIPS.bDelay`；`BUILTIN_ORDER` 至此为全部 6 个编号。

- [ ] **Step 1: 写失败的测试**

```js
test('flasher & delay: structure, budget, layout; table complete', () => {
  for (const id of ['bFlasher', 'bDelay']) structureChecks(BUILTIN_CHIPS[id]);
  assert.deepEqual(BUILTIN_ORDER, ['bLatch', 'bToggle', 'bCount3', 'bCounter', 'bFlasher', 'bDelay']);
  assert.deepEqual(Object.keys(BUILTIN_CHIPS).sort(), [...BUILTIN_ORDER].sort());
  assert.deepEqual(BUILTIN_CHIPS.bFlasher.labels, ['+', '出', '−']);
  assert.deepEqual(BUILTIN_CHIPS.bDelay.labels, ['+', '入', '出', '−']);
});

test('flasher: 出 flips on its own at least 4 times in 30 s', () => {
  let s = bench('bFlasher', { lamps: ['出'] });
  let flips = 0, prev = lit(s, '出');
  for (let k = 0; k < 600; k++) {          // 30 s，dt 0.05
    s = ticks(s, 1);
    const now = lit(s, '出');
    if (now !== prev) flips++;
    prev = now;
  }
  assert.ok(flips >= 4, `flips ${flips}`);
});

test('delay: 出 follows 入, stays on > 1 s after 入 opens, off within 15 s', () => {
  let s = bench('bDelay', { switches: ['入'], lamps: ['出'] });
  assert.equal(lit(s, '出'), false);
  s = ticks(toggle(s, '入'), 40);           // 合上，充 2 s
  assert.equal(lit(s, '出'), true);
  s = ticks(toggle(s, '入'), 20);           // 断开后 1 s
  assert.equal(lit(s, '出'), true);
  s = ticks(s, 280);                        // 再 14 s
  assert.equal(lit(s, '出'), false);
});

test('two builtins share one battery', () => {
  // 一节 2 节电池同时接 bLatch 和 bToggle（各自的 + − 都接 B），各配按钮和灯：
  // 按 bToggle 的「按」不影响 bLatch 的「出」，反之亦然；两边行为和单独接时一样。
  // 用 makeCircuit 手搭，chips = builtinDefs(['bLatch', 'bToggle'])，驱动方式同 bench。
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit; node --test test/builtin-chips.test.js`
Expected: FAIL，`BUILTIN_CHIPS.bFlasher` 为 undefined

- [ ] **Step 3: 写出闪烁器 `bFlasher`**

来源 `tasks/ch7-capacitor.js` 的 `flasherPreset`，去掉电池 `B` 及 `B.p → K.com`、`B.n → C.b` 两根线；`R` 47 Ω、`C` 0.5 F 沿用。对照表：`+` ← `B.p`：`K.com`；`−` ← `B.n`：`C.b`（`K.y` 已经由内部导线 `K.y → C.b` 连在同一网络）；`出 = K.no`（继电器吸合时接正极）。引脚 side：`+` l、`出` r、`−` b。icon 4（⚡），color 1。`note`：`接 2 节电池`。如果 2 节电池下 30 s 翻转不到 4 次，在 `ohms` 选项（10/47/100…）和 `farads` 选项（0.1/0.5/1）里换值，保持小朋友看得清（一次亮或灭不短于约 0.5 s）。

- [ ] **Step 4: 写出延时器 `bDelay`**

第 44 关没有预置电路，按 `test/tasks-ch7.test.js` 的 `delayCircuit` 写：继电器 `K`（tag `延时`），电容 `C` 0.1 F 并在线圈上。内部导线：`K.x → C.a`、`K.y → C.b`。对照表：`入` ← 开关那头：`K.x`、`C.a`（已由内部导线连成一个网络）；`−` ← `B.n`：`K.y`、`C.b`（同上）；`+` ← `B.p`：`K.com`；`出 = K.no`。引脚 side：`+`、`入` l，`出` r，`−` b。icon 8（⏱️），color 6。`note`：`接 2 节电池`。2 节电池下理论释放时间约 30 Ω × 0.1 F × ln(10) ≈ 7 s，落在测试窗口里。

- [ ] **Step 5: 补全「两个自带模块共用一节电池」测试，跑测试确认通过**

Run: `cd circuit; node --test test/builtin-chips.test.js`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add circuit/lib/builtin-chips.js circuit/test/builtin-chips.test.js
git commit -m "feat(circuit): 自带闪烁器和延时器"
```

---

### Task 4: 分享链接只记自带编号

**Files:**
- Modify: `circuit/lib/share.js`（`packCircuit`、`unpackDefs`、`unpackCircuit`）
- Create: `circuit/test/share-builtin.test.js`

**Interfaces:**
- Consumes: `isBuiltinId`、`builtinDefs`、`BUILTIN_CHIPS`（Task 1–3）；`test/builtin-helpers.js` 的 `benchCircuit`、`loadBench`、`tap`、`lit`（Task 1）。
- Produces:
  - `unpackDefs(k: unknown[], extraRefs: Iterable<string> = []) => Record<string, def> | null` —— 返回「玩家定义 + 用到的自带定义」合并表。
  - `packCircuit(c)` 写出的 `k` 不含 `b…` 定义；没有玩家定义时不写 `k` 字段。

- [ ] **Step 1: 写失败的测试**

用 `makeDef`、`makeCircuit`、`chipPart`（`test/chip-helpers.js`）和 `builtinDefs` 造电路；`roundTrip = c => unpackCircuit(JSON.parse(JSON.stringify(packCircuit(c))))`。行为往返用真实分享编码：`viaLink = async c => decodeCircuit(await encodeCircuit(c))`（`test/chip-name.test.js` 已在 node 里这样用）。

```js
test('top level only builtins: no k, reads back the same', () => {
  const c = makeCircuit({ parts: [['p1', 'chip', 42, 27, 0, { ref: 'bToggle' }]], chips: builtinDefs(['bToggle']) });
  const packed = packCircuit(c);
  assert.equal(packed.k, undefined);
  assert.deepEqual(packed.p[0][5], { ref: 'bToggle' });
  const back = roundTrip(c);
  assert.ok(back);
  assert.equal(back.chips.bToggle, BUILTIN_CHIPS.bToggle);
});

test('builtin only inside a player chip: k has only the player def', () => {
  // kW 内部一个零件 { ref: 'bToggle' }，顶层只摆 kW 的实例
  // packed.k.map(r => r[0]) 等于 ['kW']；读回后 back.chips 含 kW 和 bToggle
});

test('builtin both at top level and inside a player chip', () => {
  // 顶层摆 bLatch 和 kW（kW 内部有 bToggle）；k 只有 kW；读回成功，chips 含三者
});

test('top level builtin still toggles after a share link round trip', async () => {
  const back = await viaLink(benchCircuit('bToggle', { buttons: ['按'], lamps: ['出'] }));
  assert.ok(back);
  let s = loadBench(back);
  assert.equal(lit(s, '出'), false);
  s = tap(s, '按');
  assert.equal(lit(s, '出'), true);
  s = tap(s, '按');
  assert.equal(lit(s, '出'), false);
});

test('builtin nested in a player chip still toggles after a share link round trip', async () => {
  // kW：内部只有一个 bToggle 实例（id p1），四个引脚依次引出 bToggle 的 + 按 出 −
  // （pins: [['p1','1','l'], ['p1','2','l'], ['p1','3','r'], ['p1','4','b']]），没有 labels。
  // 台架：benchCircuit('kW', { chips: { kW, ...builtinDefs(['bToggle']) }, plus: '1', minus: '4', buttons: ['2'], lamps: ['3'] })。
  // 先断言 packCircuit 的 k 只有 kW；再 viaLink 读回，loadBench 后：
  // lit(s, '3') 初始 false → tap(s, '2') 后 true → 再 tap 后 false。
});

test('unknown b id is rejected', () => {
  // 顶层 ref 'bNope' → unpackCircuit 返回 null
  // 玩家定义内部 ref 'bNope' → unpackDefs 返回 null，unpackCircuit 返回 null
});

test('a k row named like a builtin is rejected', () => {
  // packDef({ ...BUILTIN_CHIPS.bToggle 的结构但 id 'bToggle', n: 1 }) 放进 k → unpackCircuit 返回 null
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit; node --test test/share-builtin.test.js`
Expected: FAIL（`packed.k` 里有 bToggle 定义；读回时 `bToggle` 引用解析不到）

- [ ] **Step 3: 改 `share.js`**

- `packCircuit`：`usedDefs(c)` 的结果滤掉 `isBuiltinId(d.id)`，滤完为空就不写 `k`。
- `unpackDefs(k, extraRefs)` 按设计文档「读的顺序」：
  1. 逐条解析 `k` 行的字段（现有代码），此时内部零件 `chip` 类型只查 `ref` 是字符串，不查是否存在。现有 `unpackPart(..., chips, { inner: true })` 已经不查，保留。
  2. 收集所有玩家定义内部零件的 `ref` 和 `extraRefs`，其中 `isBuiltinId` 的交给 `builtinDefs`；返回 `null` 就整份返回 `null`。合并：`chips = { ...玩家定义, ...自带定义 }`。
  3. 用合并表做现有的 `hasCycle`、内部引用存在、导线端点、引脚校验（现有循环只需改为遍历玩家定义，查找用合并表）。
- `unpackCircuit`：v2 时先从 `obj.p` 里收集顶层 `chip` 行的 `params.ref`（只收字符串，行格式不对的交给后面的 `unpackPart` 拒绝），然后 `chips = unpackDefs(obj.k === undefined ? [] : obj.k, topRefs)`。v1 不变。
- `^k` 编号正则不动。

- [ ] **Step 4: 跑测试确认通过，再跑分享相关老测试**

Run: `cd circuit; node --test test/share-builtin.test.js test/share.test.js test/share-chips.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add circuit/lib/share.js circuit/test/share-builtin.test.js
git commit -m "feat(circuit): 分享链接里自带模块只记编号"
```

---

### Task 5: 库和编辑器：自带定义只由自带表管理

**Files:**
- Modify: `circuit/lib/library.js`（`addDefs`、`removeChip`、`renameInLibrary`、`loadLibrary`、`saveLibrary`，新增 `chipDefById`）
- Modify: `circuit/lib/editor.js`（`placeChip`、`collectChip`、`renameChip`）
- Create: `circuit/test/library-builtin.test.js`

**Interfaces:**
- Consumes: `isBuiltinId`、`BUILTIN_CHIPS`（Task 1–3）；`unpackDefs` 的合并表（Task 4）。
- Produces:
  - `chipDefById(lib, id) => def | undefined` —— 先查 `BUILTIN_CHIPS`，再查 `libraryDefs(lib)`。Task 6 的 `app.js` 用它画拖动预览。
  - `addDefs(lib, defs, visibleId)`：跳过 `isBuiltinId` 的定义，它们的 `n` 不参与 `next`。
  - `removeChip(lib, id)`：算保留集合时用 `{ ...BUILTIN_CHIPS, ...libraryDefs(lib) }` 做 `collectDefs`。
  - `renameInLibrary(lib, id, name)`：`isBuiltinId(id)` 时原样返回 `lib`。
  - `saveLibrary`：写出前滤掉 `b…` 定义和 `b…` 隐藏 id。
  - `loadLibrary`：`chips = obj.chips.map(d => defs[d.id])` 不变；`hidden` 只保留出现在 `chips` 里的 id。

- [ ] **Step 1: 写失败的测试**

```js
test('placing a builtin from an empty library works and does not touch the library', () => {
  let s = createEditor();
  s = reduce(s, { type: 'placeChip', ref: 'bToggle', x: 42, y: 27 });
  const p = s.free.circuit.parts.at(-1);
  assert.equal(p.params.ref, 'bToggle');
  assert.equal(s.free.circuit.chips.bToggle, BUILTIN_CHIPS.bToggle);
  assert.deepEqual(s.library, emptyLibrary());
});

test('collect, rename and delete on a builtin leave library and circuit alone', () => {
  // 放 bToggle 实例 → collectChip 后 s.library 不变；
  // renameChip { id: 'bToggle', name: '新名字' } 返回同一个 state；
  // deleteLibraryChip { id: 'bToggle' } 后 library 内容不变
});

test('packing a region with a builtin stores only the player def', () => {
  // 放 bToggle 实例，框住它 boxDrawn → pack { id: 'kP' }：
  // library.chips 的 id 只有 kP，hidden 为空，next 为 2；kP 内部零件 ref 'bToggle'
});

test('library save/load drops b defs and keeps a player chip that uses a builtin', () => {
  // 上一个测试的库 saveLibrary 到 fake storage：JSON 里没有 '"bToggle"' 作为定义 id 的行（chips 每项 id 以 k 开头）；
  // loadLibrary 回来：visibleChips 只有 kP；再 placeChip kP 成功，chips 含 kP 和 bToggle
});

test('removing one player chip keeps hidden defs another visible chip reaches through a builtin', () => {
  // 库：kA 可见、kB 可见、kH 隐藏；kB 内部引用 bToggle 和 kH；removeChip(lib, 'kA') 后 kH 仍在
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit; node --test test/library-builtin.test.js`
Expected: FAIL（`placeChip` 从空库取不到 `bToggle`，返回原 state）

- [ ] **Step 3: 改 `library.js`、`editor.js`**

- `library.js`：按上面 Interfaces 改。`library.js` 引入 `builtin-chips.js`，不能反过来引用（避免环）。
- `editor.js`：
  - `placeChip`：`collectDefs({ ...libraryDefs(state.library), ...BUILTIN_CHIPS }, action.ref)`。
  - `collectChip`：`isBuiltinId(p.params.ref)` 时返回原 state。
  - `renameChip`：`isBuiltinId(action.id)` 时返回原 state。
  - `pack`：不用改，`addDefs` 已经滤掉 `b…`。

- [ ] **Step 4: 跑测试确认通过，再跑老测试**

Run: `cd circuit; node --test test/library-builtin.test.js test/library.test.js test/editor-chips.test.js test/unpack.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add circuit/lib/library.js circuit/lib/editor.js circuit/test/library-builtin.test.js
git commit -m "feat(circuit): 自带模块不进我的模块库"
```

---

### Task 6: 引脚写字、零件栏「自带模块」组、模块面板

**Files:**
- Modify: `circuit/lib/chip-art.js`（`drawChip`、`chipViewSvg`）
- Modify: `circuit/view.js`（`paletteHtml`、`chipPanelHtml`）
- Modify: `circuit/app.js:414`（拖动预览）
- Modify: `circuit/styles.css`（如需要，引脚标签字号）
- Modify: `circuit/test/chip-view.test.js`（老测试 `palette lists library chips only in free mode` 的 `data-chip="` 计数要加上 6 个自带模块）

**Interfaces:**
- Consumes: `BUILTIN_CHIPS`、`BUILTIN_ORDER`、`isBuiltinId`（Task 1–3）；`chipDefById`（Task 5）。
- Produces: 无新导出。

- [ ] **Step 1: 写失败的测试（加进 `test/chip-view.test.js`）**

```js
test('builtin pins are drawn with their labels, player chips keep numbers', () => {
  const def = BUILTIN_CHIPS.bLatch;
  const svg = drawChip({ id: 'x', type: 'chip', x: 0, y: 0, rot: 0, params: { ref: def.id } }, def, 'cartoon');
  for (const l of ['设', '复', '出', '−']) assert.ok(svg.includes(`>${l}</text>`), l);
  const view = chipViewSvg(def, BUILTIN_CHIPS, 'cartoon');
  for (const l of ['设', '复', '出']) assert.ok(view.includes(`>${l}</text>`), l);
  assert.ok(drawChip({ id: 'y', type: 'chip', x: 0, y: 0, rot: 0, params: { ref: 'kOuter' } }, outer(), 'cartoon').includes('>1</text>'));
});

test('palette shows builtins above my chips in free mode only, without delete buttons', () => {
  const s = createEditor();
  const html = paletteHtml(s, s.free);
  assert.ok(html.indexOf('自带模块') < html.indexOf('我的模块'));
  for (const id of BUILTIN_ORDER) assert.ok(html.includes(`data-chip="${id}"`), id);
  assert.ok(!html.includes('data-chip-del="b'));
  assert.ok(html.includes('计数器（0–9）'));
  const t = reduce(s, { type: 'setMode', mode: 'task' });
  assert.ok(!paletteHtml(t, t.task).includes('自带模块'));
});

test('builtin panel: fixed title and note, no rename input, no collect', () => {
  let s = reduce(createEditor(), { type: 'placeChip', ref: 'bCounter', x: 42, y: 27 });
  const p = s.free.circuit.parts.at(-1);
  const html = chipPanelHtml(s, p, BUILTIN_CHIPS.bCounter);
  assert.ok(!html.includes('class="chip-title"'));
  assert.ok(html.includes('计数器（0–9）'));
  assert.ok(html.includes('接 4 节电池。别和灯共用电池，灯会烧'));
  assert.ok(!html.includes('data-action="collect"'));
  for (const a of ['peek', 'unpack', 'rotate', 'deletePart']) assert.ok(html.includes(`data-action="${a}"`), a);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit; node --test test/chip-view.test.js`
Expected: FAIL（没有「自带模块」组，引脚仍画编号）

- [ ] **Step 3: 实现**

- `chip-art.js`：`drawChip` 的引脚文字用 `def.labels?.[i] ?? t`（`i` 是引脚下标），经 `escapeText`；`chipViewSvg` 的 `pin-tag` 同样。标签最多 2 个字，`pin-tag` 圆圈半径按需要放大或改用圆角矩形，保证「出1」不出框。
- `view.js` `paletteHtml`：自由搭建时在「我的模块」组前加 `<div class="pal-group">自带模块</div>`，按 `BUILTIN_ORDER` 输出 `pal-item chip`（`data-chip="<id>"`，无删除按钮，`chipMiniArt(def)` + `图标 名字`），再接原来的「我的模块」部分（空库时的提示不变）。
- `view.js` `chipPanelHtml`：`isBuiltinId(p.params.ref)` 时标题是 `<h2>图标 名字</h2>`（`escapeText`），标题下加 `<p class="chip-note">${note}</p>`；不出「收进我的模块」；其余按钮照常。
- `app.js:414`：`chipMiniArt(chipDefById(state.library, palDrag.chip))`。
- 更新 `palette lists library chips only in free mode`：`data-chip="` 计数改为 `BUILTIN_ORDER.length + 1`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd circuit; node --test test/chip-view.test.js test/view-sync.test.js test/static.test.js`
Expected: PASS

- [ ] **Step 5: 浏览器里实际看一遍**

在 worktree 根目录起静态服务（`python3 -m http.server 8000`），打开 `http://localhost:8000/circuit/`：零件栏有「自带模块」6 个；拖出翻转开关，接 2 节电池、按钮、灯，按两下灯一亮一灭；选中后面板标题固定、有「接 2 节电池」、无改名框、无「收进我的模块」；「看里面」引脚标字；转 4 个方向都能「拆开」；分享链接复制后在新标签页打开，行为一致；再把翻转开关和它的引脚框住打包成玩家模块，外接电池、按钮、灯，分享后在新标签页打开，按两下灯一亮一灭。

- [ ] **Step 6: Commit**

```bash
git add circuit/lib/chip-art.js circuit/view.js circuit/app.js circuit/styles.css circuit/test/chip-view.test.js
git commit -m "feat(circuit): 零件栏加自带模块，引脚写字"
```

---

### Task 7: 锁住自带电路，防止改了不换编号

**Files:**
- Modify: `circuit/test/builtin-chips.test.js`

**Interfaces:**
- Consumes: `BUILTIN_CHIPS`。

- [ ] **Step 1: 写指纹测试**

```js
import { createHash } from 'node:crypto';
// 自带电路上线后不改。改电路就换新编号（例如 bToggle2），旧编号连同这里的指纹一起保留。
const FINGERPRINTS = {
  bLatch: '<sha256>', bToggle: '<sha256>', bCount3: '<sha256>',
  bCounter: '<sha256>', bFlasher: '<sha256>', bDelay: '<sha256>',
};
const fp = d => createHash('sha256').update(JSON.stringify({ pins: d.pins, circuit: d.circuit })).digest('hex');

test('builtin circuits never change under the same id', () => {
  // 以冻结的指纹表为准逐个检查：零件栏以后去掉旧编号也照样查，旧链接靠它们读回。
  const changed = [];
  for (const [id, want] of Object.entries(FINGERPRINTS)) {
    assert.ok(Object.hasOwn(BUILTIN_CHIPS, id), `${id} 不能从自带表删掉：旧链接还在用`);
    if (fp(BUILTIN_CHIPS[id]) !== want) changed.push(id);
  }
  assert.deepEqual(changed, [], '这些自带电路变了：请换新编号，旧编号保留');
});

test('every builtin has a frozen fingerprint', () => {
  for (const id of Object.keys(BUILTIN_CHIPS)) assert.ok(Object.hasOwn(FINGERPRINTS, id), `${id} 缺指纹`);
});
```

- [ ] **Step 2: 一次拿到全部实际指纹，填进 `FINGERPRINTS`**

Run（在 `circuit/` 下）：

```bash
node --input-type=module -e "import { createHash } from 'node:crypto'; import { BUILTIN_CHIPS } from './lib/builtin-chips.js'; for (const [id, d] of Object.entries(BUILTIN_CHIPS)) console.log(id, createHash('sha256').update(JSON.stringify({ pins: d.pins, circuit: d.circuit })).digest('hex'));"
```

Expected: 6 行 `编号 指纹`。填进 `FINGERPRINTS` 后跑 `cd circuit; node --test test/builtin-chips.test.js`，PASS。

- [ ] **Step 3: 跑全量**

Run: `cd circuit; node --test test/`
Expected: 全部 pass，0 fail（测试数 = 535 + 新增）

- [ ] **Step 4: Commit**

```bash
git add circuit/test/builtin-chips.test.js
git commit -m "test(circuit): 锁住自带模块电路的指纹"
```
