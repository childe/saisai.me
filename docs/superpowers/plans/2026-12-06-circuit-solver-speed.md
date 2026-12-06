# 电路求解提速 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `solve` 里的稠密高斯消元换成稀疏对称正定求解，物理结果不变，928 个继电器的电路单次 solve ≤ 20ms。

**Architecture:** 新文件 `circuit/lib/sparse.js` 提供 `solveSparseSpd`：按行存非零元素，动态最小度顺序做右视 LDLᵀ 消元。`solve.js` 的 `solveComponent` 直接盖章到稀疏行，求解函数可由 `opts.linear` 替换，测试用它接回旧的稠密 `solveLinear` 做新旧对照。

**Tech Stack:** 纯 ES module JavaScript，`node:test`，无依赖。

**Spec:** `docs/superpowers/specs/2026-12-06-circuit-solver-speed-design.md`

## Global Constraints

- 物理模型和结果不变：所有现有测试（`cd circuit && node --test test/`，当前 425 个）照样通过。
- 928 个继电器的基准电路单次 `solve` ≤ 20ms；1856 个 ≤ 50ms（Node 下测）。
- 不合并导线两端端点；不加数字模式；不用 Web Worker；不改 engine 的 settle / tick；不碰自制元件展开逻辑。
- 保留 `linalg.js` 的 `solveLinear`（测试对照用）。
- 主元 ≤ 1e-18 或非有限时返回 `null`，与 `solveLinear` 遇奇异矩阵一致。
- 代码注释用中文，风格照现有文件（文件头一行说明职责）。
- 每个提交说明末尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`；作者保持仓库配置的 `childe <rmself@qq.com>`。

## Review Focus

1. 没接线的连接点（`node` 类型端点不加 GMIN）让矩阵奇异：新旧都应 `ok: false`。→ Task 2 测试 `isolated node fails like before`。
2. 一根导线直接接在电池两极（1kΩ⁻¹ 量级电导和 GMIN 1e-9 同在一个矩阵）：新旧电压一致、短路电流一致。→ Task 2 测试 `battery shorted by a wire matches dense`。
3. 继电器线圈和触点分属两个分量（`solveComponent` 只盖两端都在本分量的电导）：计数器预置电路在随机吸合集合下新旧一致。→ Task 2 测试 `presets match dense under random relay states`。
4. 电源轨连着上千个端点（星形图）：消元顺序不能先消中心，否则填充爆炸。→ Task 1 测试 `star graph has no fill`。
5. 没有电池、只有带电电容的分量（参考点取电容 b 端）：第 7 章预置电路新旧一致。→ Task 2 的预置电路对照覆盖 CH7。

---

### Task 1: 稀疏对称正定求解器

**Files:**
- Create: `circuit/lib/sparse.js`
- Test: `circuit/test/sparse.test.js`

**Interfaces:**
- Produces: `solveSparseSpd(n: number, rows: Array<Map<number, number>>, b: number[], stats?: { fill: number }) => number[] | null`
  - `rows[i]` 是第 i 行的非零元素（含对角），矩阵对称，调用方保证 `rows[i].get(j) === rows[j].get(i)`。
  - 不修改 `rows`、`b`（内部复制）。
  - `stats` 传入时写回 `stats.fill`：消元过程中新增的非零位置个数（对称只计一次）。
  - `n === 0` 返回 `[]`。

- [ ] **Step 1: 写失败的测试** `circuit/test/sparse.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { solveSparseSpd } from '../lib/sparse.js';
import { solveLinear } from '../lib/linalg.js';

const toRows = A => A.map(r => new Map(r.flatMap((v, j) => (v ? [[j, v]] : []))));
const close = (x, y, tol = 1e-9) => x.every((v, i) => Math.abs(v - y[i]) <= tol * (1 + Math.abs(y[i])));

test('solves a small SPD system', () => {
  const A = [[4, -1, 0], [-1, 4, -1], [0, -1, 4]];
  assert.ok(close(solveSparseSpd(3, toRows(A), [1, 2, 3]), solveLinear(A, [1, 2, 3])));
});

test('empty system', () => assert.deepEqual(solveSparseSpd(0, [], []), []));

test('singular returns null', () => {
  assert.equal(solveSparseSpd(2, toRows([[1, -1], [-1, 1]]), [1, 0]), null);
  assert.equal(solveSparseSpd(2, [new Map([[0, 1]]), new Map()], [1, 0]), null); // 空行
});

test('does not mutate inputs', () => {
  const rows = toRows([[2, -1], [-1, 2]]), b = [1, 1];
  const snap = JSON.stringify([rows.map(r => [...r]), b]);
  solveSparseSpd(2, rows, b);
  assert.equal(JSON.stringify([rows.map(r => [...r]), b]), snap);
});

test('random sparse conductance matrices match dense', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 30; t++) {
    const n = 5 + Math.floor(rnd() * 60);
    const A = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) A[i][i] += 1e-9; // GMIN
    for (let e = 0; e < n * 2; e++) {
      const i = Math.floor(rnd() * n), j = Math.floor(rnd() * n);
      if (i === j) continue;
      const g = [1e3, 1e-1, 1e-3, 1e-7][Math.floor(rnd() * 4)];
      A[i][i] += g; A[j][j] += g; A[i][j] -= g; A[j][i] -= g;
    }
    A[0][0] += 10; // 接地
    const b = Array.from({ length: n }, () => rnd() - 0.5);
    const want = solveLinear(A, b);
    const got = solveSparseSpd(n, toRows(A), b);
    assert.ok(want && got && close(got, want, 1e-6), `case ${t}`);
  }
});

test('star graph has no fill', () => { // 电源轨：中心连着 3000 个端点
  const n = 3001, rows = Array.from({ length: n }, () => new Map());
  for (let i = 1; i < n; i++) { rows[i].set(i, 2); rows[i].set(0, -1); rows[0].set(i, -1); }
  rows[0].set(0, n);
  const stats = {};
  const x = solveSparseSpd(n, rows, new Array(n).fill(1), stats);
  assert.ok(x);
  assert.equal(stats.fill, 0);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit && node --test test/sparse.test.js`
Expected: FAIL，找不到 `../lib/sparse.js`。

- [ ] **Step 3: 实现 `solveSparseSpd`**

算法（这一段签名和测试定不下来，照此实现）：复制 `rows` 成可改的邻接 Map；每步选当前非零数（度）最小的未消节点 k（用带惰性更新的二叉堆，或按度分桶，总体 ≈ n log n），主元 `d = row[k][k]`，`!(d > 1e-18) || !isFinite(d)` 返回 `null`；记录 `(k, d, [[i, a_ik] …])`；对 k 的每对邻居 i、j（含 i = j）做 `row[i][j] -= a_ik * a_kj / d`，原来不存在的 (i,j)（i<j）计入 `fill`；把 k 从邻居行里删掉。之后按记录顺序前代 `b[i] -= a_ik / d * b[k]`，再逆序回代 `x[k] = (b[k] - Σ a_ik x[i]) / d`。结果有非有限值返回 `null`。文件头注释：`// 稀疏对称正定方程组：动态最小度顺序的 LDLᵀ 消元。`

- [ ] **Step 4: 跑测试确认通过**

Run: `cd circuit && node --test test/sparse.test.js`
Expected: 6 个测试全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add circuit/lib/sparse.js circuit/test/sparse.test.js
git commit -m "feat(circuit): 稀疏对称正定求解器"
```

---

### Task 2: solve.js 改用稀疏求解

**Files:**
- Modify: `circuit/lib/solve.js`（`solveComponent`、`solveWithLeds`、`solve` 的 opts 和 `wiresByRoot` 循环）
- Test: `circuit/test/solve-sparse.test.js`

**Interfaces:**
- Consumes: Task 1 的 `solveSparseSpd(n, rows, b)`。
- Produces: `solve(circuit, broken, opts)` 新增 `opts.linear?: (n, rows, b) => number[] | null`，默认 `solveSparseSpd`。其他参数、返回结构不变。

- [ ] **Step 1: 写失败的测试** `circuit/test/solve-sparse.test.js`

测试里定义稠密适配器，并用它对照：

```js
import { solveLinear } from '../lib/linalg.js';
const dense = (n, rows, b) => {
  const A = Array.from({ length: n }, (_, i) => { const r = new Array(n).fill(0); for (const [j, v] of rows[i]) r[j] = v; return r; });
  return solveLinear(A, b);
};
// same(c, broken, opts)：solve(c, broken, opts) 与 solve(c, broken, { ...opts, linear: dense }) 的 ok 相同；
// ok 时每个节点 |Δv| ≤ 1e-6 + 1e-9·|v|，每个零件的 i 同样容差，display 的 value 完全相等。
```

测试项：
- `presets match dense`：`TASKS`（`lib/tasks.js`）里每个关卡的 `preset()`，加上 `counterPreset()`、`count3Preset()`、`togglePreset()`，`broken = new Set()`、`on = new Set()`，逐个 `same`。
- `presets match dense under random relay states`：同一批电路，每个跑 5 组随机继电器吸合集合（固定种子）。
- `random circuits match dense`：固定种子生成 50 个电路（`test/helpers.js` 的 `build`），零件从 battery、resistor、lamp、led、switch(随机 closed)、relay、capacitor、node 里随机挑 4–20 个，随机连 n–2n 根导线，`opts.caps` 给电容随机电压，逐个 `same`。
- `battery shorted by a wire matches dense`：一节电池 p、n 直接一根导线，`same`，且 `result.parts[bat].i > 3`。
- `isolated node fails like before`：一个电池接一个电阻成回路，另一个连接点 `node` 只用一根导线接到电池 p。先用 `dense` 跑出期望的 ok 值，再断言默认路径的 ok 和它相同。
- `opts.linear is used`：传一个包住 `dense` 并计数的函数，对计数器预置电路 solve 后断言计数 > 0。
- `default linear is the sparse solver`：对任一预置电路，不传 `opts.linear` 与传 `linear: solveSparseSpd` 的 `nodes` `deepEqual`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd circuit && node --test test/solve-sparse.test.js`
Expected: FAIL，`opts.linear is used` 计数为 0（`solve` 还不认 `opts.linear`）。

- [ ] **Step 3: 改 `solve.js`**

- `solveComponent` 不再建 `G` 二维数组：`G` 改为 `Array.from({ length: m }, () => new Map())`，`stampG` 改为对 Map 累加（对角 `i,i`、`j,j`，非对角 `i,j`、`j,i` 各自 `-g`），GMIN 同样加在对角。`I` 不变。
- `solveComponent`、`solveWithLeds` 增加参数 `linear`，`solveComponent` 末尾用 `m ? linear(m, G, I) : []`。
- `solve` 里 `const linear = opts.linear ?? solveSparseSpd;` 一路传下去；顶部注释的 opts 说明补一行 `opts.linear：线性方程组求解函数，测试里用来对照稠密解`。
- `wiresByRoot` 循环里 `circuit.parts.some(p => p.id === w.a.part)` 改为查循环外建好的 `const partIds = new Set(circuit.parts.map(p => p.id))`。
- `import { solveLinear } from './linalg.js'` 换成 `import { solveSparseSpd } from './sparse.js'`。

- [ ] **Step 4: 跑全部测试**

Run: `cd circuit && node --test test/`
Expected: 全部 PASS（原 425 个 + Task 1、Task 2 新增）。

- [ ] **Step 5: 提交**

```bash
git add circuit/lib/solve.js circuit/test/solve-sparse.test.js
git commit -m "perf(circuit): 求解改用稀疏消元，去掉零件×导线的查找"
```

---

### Task 3: 基准脚本和达标确认

**Files:**
- Create: `circuit/bench/solve-bench.mjs`（不在 `test/` 下，`node --test test/` 不会跑它）

**Interfaces:**
- Consumes: `counterPreset()`、`solve`、`settle`、`createDamage`。

- [ ] **Step 1: 写基准脚本**

把 `counterPreset()` 复制 k 份（k = 1, 4, 16, 32, 64）：零件、导线 id 加前缀 `c{n}_`，x 平移 `n * 100`；第 1 份之后每份电池的 p、n 各用一根导线接到第 1 份电池的 p、n，连成一个分量。每个 k 先预热一次，再跑 5 次 `solve(c)` 取中位数，输出一行：`x{k} relays={k*29} solve={ms}ms settle={ms}ms ok={bool}`。另加 `--dense` 参数：传入时用 `opts.linear` 接稠密适配器（只跑到 k=32），便于对比。

- [ ] **Step 2: 跑基准**

Run: `cd circuit && node bench/solve-bench.mjs`
Expected: `x32`（928 个继电器）solve ≤ 20ms，`x64`（1856 个）solve ≤ 50ms，全部 `ok=true`。不达标时先用 `node --cpu-prof` 找热点，回到 Task 1 / Task 2 修，不放宽目标。

- [ ] **Step 3: 提交，提交说明里贴新旧耗时**

```bash
git add circuit/bench/solve-bench.mjs
git commit -m "chore(circuit): 求解基准脚本"
```
