# 模块里装磁铁、干簧管、转轮、小风扇 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 磁铁、干簧管、转轮、小风扇可以封装进模块，封装前后行为不变。

**Architecture:** 机械层已经在展开后的电路上运行，只要展开、拆开时正确搬运磁铁绑定，并迁移转角和通断状态。画面从展开后的电路汇总。

**Tech Stack:** 原生 ES modules，`node --test`，无依赖。

**Spec:** `docs/superpowers/specs/2026-12-26-circuit-chip-mech-design.md`

## Global Constraints

- 模块里外按实际位置互相影响，不加隔离。
- 开关、按钮、单刀双掷、双刀双掷、显示器、电表、滑动变阻器仍在 `FORBIDDEN_IN_CHIP`。
- 旧分享链接、旧元件库照常打开。
- 测试命令：`node --test circuit/test/*.test.js`，基线 609 个全过。

## Review Focus

- 模块转了方向再拆开：磁铁留在原来的画面位置。
- 转到一半封装再撤销：转角不归零。
- 同一个模块放两份：两份的转轮、磁铁各认各的。
- 恶意链接：模块内磁铁指向别的模块或不存在的转轮，拒绝。
- 模块里外各有一台风扇、距离相同：结果确定，不随零件顺序变。

### Task 1: 电路逻辑

**Files:** Modify `lib/pose.js`、`lib/chips.js`、`lib/pack.js`、`lib/mech.js`、`lib/share.js`；Test: create `test/chips-mech.test.js`，modify `test/parts-mech.test.js`

**Produces:**
- `pose.js`：`carryParams(part, renameWheel, rot)` → params（粘住的磁铁换 `wheel`、`ang` 加 90×rot；其他零件原样返回）；`bindingsOk(parts)` → 每块粘住的磁铁都指向 `parts` 里的转轮
- `chips.js`：`remapState` 迁移 `mech.angle`、`mech.reed`
- `mech.js`：`driverOf` 平手时比 id 最后一段的数字，再比整个 id

- [x] 写测试（设计文档「测试」一节除画面外的各条，加 Review Focus 五条），确认失败
- [x] 实现，确认全部通过
- [x] 提交

### Task 2: 画面

**Files:** Modify `lib/chip-output.js`、`lib/drawings.js`、`lib/chip-art.js`、`view.js`；Test: `test/view-mech.test.js`

**Produces:**
- `chipOutputs` 每项多一个 `spin`（里面最快那台风扇的带符号转速）
- `drawings.js`：`spinArt(art, spin)`，给 `class="fan"` 加旋转动画，`|spin| < 0.05` 时原样返回；顶层风扇和模块标记共用
- `drawChip`：`output.spin` 达到 0.05 时画 `<g class="chip-fan">`
- `partItems`：传动带按展开后的电路判断，模块里的一端连到模块中心
- `chipViewSvg`：转轮、传动带、其他零件依次画，磁铁用 `mechPose`

- [x] 写测试，确认失败
- [x] 实现，确认全部通过
- [x] 提交，在浏览器里试一遍，发预览给用户
