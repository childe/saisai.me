# 模块里装灯、LED、蜂鸣器 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 小灯泡、LED、蜂鸣器可以封装进模块；模块本体按里面的灯和 LED 混色发光，里面的蜂鸣器发声，烧坏有标记并能一键换新。

**Architecture:** 求解本来就在展开后的电路上做，模块内零件的结果按展开 id（`<实例 id>/<内部 id>`）已在 `result.parts`、`damage.broken` 里。新文件 `lib/chip-output.js` 按 id 前缀把这些结果汇总成每个顶层模块实例的「光、声、坏」，`drawChip` 按汇总结果画光晕、声波、烧坏标记。求解器和引擎不改。

**Tech Stack:** 原生 ES modules，`node --test`，SVG 字符串拼接。

**Spec:** `docs/superpowers/specs/2026-12-18-circuit-chip-glow-design.md`

## Global Constraints

- 只从禁止名单里去掉 `lamp`、`led`、`buzzer`；开关、按钮、单刀/双刀双掷、显示器、电流表、电压表、风扇、滑动变阻器仍然禁止。
- 混色：权重 `w = min(glow, 1)`，RGB 各通道 Σ(w·c)，再整体缩放到最亮通道为 255；模块亮度 = 里面最大的 `glow`。
- 灯的颜色 `#ffd84d`（`glowCircle` 默认色）；LED 颜色取 `drawings.js` 的 `LED_COLORS`。
- 模块换新不进撤销历史（和单个零件的「换新」一致）。
- 面板按钮文字用「换新」，坏零件提示文字「里面坏了 N 个零件」。
- 每次改代码后：`node --test circuit/test/` 全绿。

## Review Focus

- 嵌套模块：最外层模块要汇总所有层里的灯、LED、蜂鸣器、坏零件（id 前缀匹配必须是 `c/` 而不是 `c`，`p1` 不能吃到 `p10/...`）。
- 同一个模块拖出两个实例：一个实例里的 LED 亮，另一个实例不能跟着亮。
- 求解失败（`result.ok === false`，比如短路）：模块不发光、不出声，不报错。
- 模块里同时有亮的和烧坏的 LED：既发光又有烧坏标记。
- 选中模块时 LED 坏了又换新：面板跟着刷新（重建键带坏零件数）。

---

### Task 1: 放开灯、LED、蜂鸣器进模块

**Files:**
- Modify: `circuit/lib/chips.js:7-9`（`FORBIDDEN_IN_CHIP`）
- Test: `circuit/test/pack.test.js:135-150`、`circuit/test/share-chips.test.js`

**Interfaces:**
- Produces: `FORBIDDEN_IN_CHIP` 不再含 `lamp`、`led`、`buzzer`。

- [ ] **Step 1: 改测试**

`pack.test.js` 的 `pack rejects empty, forbidden and pinless boxes`：禁止零件的例子从小灯泡换成开关（框里放 `switch`，`packMessage` 为 `'把开关移到框外'`）。新增：

```js
test('lamp, led and buzzer can go into a chip and solve the same', async () => {
  // 电池 — 电阻 — 灯 — LED — 蜂鸣器 串一圈；框住灯、LED、蜂鸣器
  // checkPack(...).reason === undefined（能打包）
  // packChip 得到的电路和原电路 assertSameSolve，idOf 按 packChip 返回的 idMap 前缀改名
});
```

`share-chips.test.js` 新增：模块定义内部含 `lamp`、`led`（`color: 'green'`）、`buzzer`，`encodeCircuit` → `decodeCircuit` 不为 `null`，内部零件类型和 LED 颜色读回一致。

- [ ] **Step 2: 跑测试，确认新测试失败**

Run: `node --test circuit/test/pack.test.js circuit/test/share-chips.test.js`
Expected: 新测试 FAIL（`reason` 为 `'forbidden'`、`decodeCircuit` 返回 `null`）

- [ ] **Step 3: 从 `FORBIDDEN_IN_CHIP` 去掉 `'lamp'`、`'led'`、`'buzzer'`**

- [ ] **Step 4: 跑全部测试**

Run: `node --test circuit/test/`
Expected: 全部 PASS

- [ ] **Step 5: Commit** `feat(circuit): 灯、LED、蜂鸣器可以封装进模块`

### Task 2: 汇总模块里的光、声、坏

**Files:**
- Create: `circuit/lib/chip-output.js`
- Modify: `circuit/lib/drawings.js:50`（导出 `LED_COLORS`）
- Test: `circuit/test/chip-output.test.js`

**Interfaces:**
- Consumes: `expand(circuit)`（`lib/chips.js`）、`partVisual(part, reading, damage, ok)`（`lib/viewmodel.js`）、`LED_COLORS`（`lib/drawings.js`）
- Produces:
  - `mixGlow(items: { glow: number, color: string }[]) -> { glow: number, color: string | null }`：`color` 为 `#rrggbb` 小写；全部 `glow` 为 0 时 `{ glow: 0, color: null }`。
  - `chipOutputs(circuit, result, damage) -> Map<string, { glow: number, color: string | null, volume: number, broken: string[] }>`：键是顶层模块实例 id；`broken` 是该实例下 `damage.broken` 里的展开 id（任意类型，含保险丝），按字典序。没有模块的电路返回空 Map。

- [ ] **Step 1: 写失败的测试**

```js
test('mixGlow adds colors and scales to the brightest channel', () => {
  assert.deepEqual(mixGlow([{ glow: 1, color: '#ff0000' }]), { glow: 1, color: '#ff0000' });
  assert.deepEqual(mixGlow([{ glow: 1, color: '#ff0000' }, { glow: 1, color: '#00ff00' }]), { glow: 1, color: '#ffff00' });
  assert.deepEqual(mixGlow([{ glow: 0.5, color: '#ff0000' }, { glow: 1.5, color: '#0000ff' }]).glow, 1.5);
  assert.deepEqual(mixGlow([{ glow: 0, color: '#ff0000' }]), { glow: 0, color: null });
  assert.deepEqual(mixGlow([]), { glow: 0, color: null });
});

test('chipOutputs: lit red led inside a chip glows red', () => { /* 电池接模块，模块里电阻 + 红 LED；settleCircuit 后 chipOutputs(...).get(inst).color === LED_COLORS.red，glow > 0 */ });
test('chipOutputs: nested chip counts toward the outermost instance', () => { /* LED 在内层模块里，键只有最外层实例 id */ });
test('chipOutputs: two instances of one def are independent', () => { /* 一个接电、一个不接：只有接电的 glow > 0 */ });
test('chipOutputs: prefix match does not leak p1 into p10', () => { /* 实例 p1 不亮、p10 亮：p1 的 glow === 0 */ });
test('chipOutputs: buzzer volume and broken list', () => { /* 模块里蜂鸣器响：volume > 0；LED 过流烧坏后 broken 含该展开 id 且 glow 为 0 */ });
test('chipOutputs: failed solve gives no glow and no sound', () => { /* result.ok false：每个实例 glow 0、volume 0 */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test circuit/test/chip-output.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `chip-output.js`，导出 `LED_COLORS`**

遍历 `expand(circuit).parts`，按 id 第一个 `/` 前的部分归到顶层实例（只收顶层是 `chip` 的）；灯颜色 `#ffd84d`，LED 颜色 `LED_COLORS[params.color] ?? LED_COLORS.red`；`volume` 取最大值。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test circuit/test/`
Expected: 全部 PASS

- [ ] **Step 5: Commit** `feat(circuit): 汇总模块里灯、LED、蜂鸣器的输出`

### Task 3: 模块发光、声波、烧坏标记

**Files:**
- Modify: `circuit/lib/chip-art.js`（`drawChip` 加第 4 个参数）
- Modify: `circuit/view.js:126-140`（`partItems` 里算一次 `chipOutputs` 传给 `drawChip`）
- Modify: `circuit/styles.css`（光晕、烧坏标记样式）
- Test: `circuit/test/chip-view.test.js`

**Interfaces:**
- Consumes: `chipOutputs`（Task 2）
- Produces: `drawChip(part, def, style, out = null)`；`out` 为 `chipOutputs` 的一项。`out.glow > 0` 时输出含 `class="chip-glow"` 的元素、填色为 `out.color`；`out.volume > 0` 时含 `class="waves"`；`out.broken.length > 0` 时含 `class="chip-burnt"`。`out` 为 `null` 时输出和现在完全一样。

- [ ] **Step 1: 写失败的测试**

```js
test('drawChip draws glow, waves and burnt mark from outputs', () => {
  const def = outer(), p = chipPart('p9', 'kOuter', 0, 0);
  const plain = drawChip(p, def, 'cartoon');
  assert.equal(drawChip(p, def, 'cartoon', null), plain);
  const lit = drawChip(p, def, 'cartoon', { glow: 1, color: '#ffff00', volume: 0, broken: [] });
  assert.ok(lit.includes('class="chip-glow"') && lit.includes('#ffff00'));
  assert.ok(!lit.includes('class="waves"') && !lit.includes('chip-burnt'));
  const loud = drawChip(p, def, 'cartoon', { glow: 0, color: null, volume: 0.5, broken: ['p9/p4'] });
  assert.ok(loud.includes('class="waves"') && loud.includes('chip-burnt') && !loud.includes('chip-glow'));
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test circuit/test/chip-view.test.js`
Expected: 新测试 FAIL

- [ ] **Step 3: 实现**

光晕：本体后面一个比本体大 14px 的圆角矩形，`fill` 为混色，透明度 `min(0.85, 0.3 + glow * 0.35)`；本体上再叠一层同色、透明度 0.25 的矩形。声波沿用蜂鸣器的 `waves` 路径样式，画在本体右上角外侧。烧坏标记：本体右上角一个小圆加「!」（样式实现者定）。光晕和标记都不随模块旋转反向（只有文字需要 `upright`）。`partItems` 每帧调用一次 `chipOutputs(circuit, result, damage)`，按实例 id 取 `out`；`out` 变化时 `html` 变化，`sync` 会刷新。

- [ ] **Step 4: 跑全部测试**

Run: `node --test circuit/test/`
Expected: 全部 PASS

- [ ] **Step 5: Commit** `feat(circuit): 模块按里面的灯和 LED 发光，蜂鸣器响时画声波`

### Task 4: 模块里的蜂鸣器发声

**Files:**
- Modify: `circuit/view.js:342-355`（`buzzerVolumes`）
- Test: `circuit/test/chip-view.test.js`

**Interfaces:**
- Consumes: `expand(circuit)`
- Produces: `buzzerVolumes(state)` 的返回格式不变，蜂鸣器来源改为 `expand(circuit).parts`。

- [ ] **Step 1: 写失败的测试** `buzzerVolumes includes buzzers inside chips`：载入「电池接模块、模块里电阻 + `sound: 'bird'` 蜂鸣器」的电路，`buzzerVolumes(state).bird.volume > 0`。
- [ ] **Step 2: 跑测试确认失败** Run: `node --test circuit/test/chip-view.test.js` Expected: FAIL（`bird` 不存在）
- [ ] **Step 3: 把遍历对象换成 `expand(circuit).parts`**
- [ ] **Step 4: 跑全部测试** Run: `node --test circuit/test/` Expected: 全部 PASS
- [ ] **Step 5: Commit** `feat(circuit): 模块里的蜂鸣器也发声`

### Task 5: 模块换新

**Files:**
- Modify: `circuit/lib/editor.js:215-219`（新增 `repairChip` 动作）
- Modify: `circuit/view.js:202-214`（`chipPanelHtml` 加坏零件行）、`circuit/view.js:265-268`（面板重建键带坏零件数）
- Modify: `circuit/app.js:464-470`（`data-action="repairChip"` → `dispatch({ type: 'repairChip', id })`）
- Test: `circuit/test/editor-chips.test.js`、`circuit/test/chip-view.test.js`

**Interfaces:**
- Consumes: `chipOutputs`（Task 2）、`repair(d, id)`（`lib/damage.js`）
- Produces:
  - 编辑器动作 `{ type: 'repairChip', id }`：对 `chipOutputs(...).get(id).broken` 逐个 `repair`，再 `settle`；没有坏零件时返回原 state。不进撤销历史。
  - `chipPanelHtml(state, p, def, brokenCount = 0)`：`brokenCount > 0` 时多一行 `里面坏了 N 个零件` 和 `<button class="btn on" data-action="repairChip">换新</button>`。

- [ ] **Step 1: 写失败的测试**

`editor-chips.test.js`：模块里 LED 直接接 4 节电池过流烧坏（`ticks` 推进），`chipOutputs` 的 `broken` 非空；`reduce(s, { type: 'repairChip', id })` 后，换成不过流的电池再求解，`broken` 为空、`glow > 0`；`history` 长度不变。
`chip-view.test.js`：`chipPanelHtml(state, p, def, 2)` 含 `里面坏了 2 个零件` 和 `data-action="repairChip"`；`brokenCount` 为 0 时不含。

- [ ] **Step 2: 跑测试确认失败** Run: `node --test circuit/test/` Expected: 新测试 FAIL
- [ ] **Step 3: 实现动作、面板行、app.js 接线；面板重建键加上坏零件数**
- [ ] **Step 4: 跑全部测试** Run: `node --test circuit/test/` Expected: 全部 PASS
- [ ] **Step 5: Commit** `feat(circuit): 模块里的零件烧坏能一键换新`

### Task 6: 浏览器里看效果，给用户预览

- [ ] **Step 1:** 在 worktree 起静态服务器，做一个分享链接：红、绿两个 LED 各接一个开关封装成模块，加一个装蜂鸣器的模块、一个 LED 会烧坏的模块。
- [ ] **Step 2:** 在浏览器里依次检查：只合红 → 红光；红绿都合 → 黄光；蜂鸣器模块有声波；烧坏模块有标记，选中后面板有「换新」，点了恢复。截图。
- [ ] **Step 3:** 把截图和链接交给用户确认，用户同意后再提 PR、合并。
