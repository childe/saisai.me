# 音乐转轮、猜模块 Implementation Plan

> **For agentic workers:** 在当前会话直接按任务执行（用户选定不用 xdev）。REQUIRED SUB-SKILL: superpowers:executing-plans

**Goal:** 电路实验室加第 8 章「音乐转轮」6 关、第 9 章「猜模块」6 关。

**Architecture:** 第 8 章的判定在 `check` 里逐帧记录音符响起的顺序，记在 `progress` 里。第 9 章的模块是带 `chips` 定义的预置电路，作答走编辑器的两个新动作，答对前编辑器拒绝打开模块。

**Tech Stack:** 原生 ES 模块、SVG、`node --test`，无依赖。

**Spec:** docs/superpowers/specs/2026-12-27-circuit-music-guess-design.md

## Global Constraints

- 第 8 章 id 50–55，第 9 章 id 56–61；章名「音乐转轮」「猜模块」。
- 候选电路只用真实零件；任意两种候选用本关工具都能测出区别。
- 提交前确认作者不是公司身份；合并前发预览给用户。

## Review Focus

- 改音高或接线后，旧的响起记录不能拼成正确顺序（Task 1）。
- 手拖磁铁依次划过三根干簧管：不过关（Task 1）。
- 答对后点「重来」：模块重新锁上，打开着的「看里面」关掉（Task 2）。
- 答错换题后画面继续计时：「错了几个」的提示不能一闪就没（Task 2）。
- 灯、LED 烧坏后能换新，换新不影响作答（Task 2）。

### Task 1: 第 8 章

**Files:** Create `circuit/lib/tasks/ch8-music.js`、`circuit/test/tasks-ch8.test.js`；Modify `circuit/lib/tasks.js`、`circuit/test/tasks.test.js`、`circuit/test/view-tasks.test.js`

**Interfaces:** Produces `CH8`；`trackNotes(progress, ws): progress`，`progress = { rev, on: string[], turn, angle, log: [{ id, note, turn }] }`；`playsLoop(log, notes: string[]): boolean`（最后两圈和 `notes` 的某个循环移位一致）

- [ ] 写测试：六关参考接法过关；反向、错音高、手拖磁铁、改电路后旧记录不过关；第 5 关两种做法都过关；预置版面检查
- [ ] 确认测试失败 → 实现 → `node --test circuit/test/*.test.js` 全过 → 提交

### Task 2: 第 9 章的题目和编辑器

**Files:** Create `circuit/lib/tasks/ch9-guess.js`、`circuit/test/tasks-ch9.test.js`；Modify `circuit/lib/task-kit.js`、`circuit/lib/editor.js`、`circuit/lib/tasks.js`

**Interfaces:**
- `chipDef(id, name, parts, wires, pins)`、`addPresetChip(circuit, def, x, y)`（task-kit）
- `guessTask({ id, name, goal, how, palette, modules, star })`；`modules = { key: { name, parts, wires, pins } }`；生成 `task.guess = { labels: ['A','B','C'], options: [{ key, name }] }`，`variants` 是所有含 star 的三元排列
- `progress = { picks: (key|null)[3], solved, wrong: number|null }`
- 动作 `{ type: 'guessPick', slot, key }`、`{ type: 'guessSubmit' }`

- [ ] 写测试：候选两两可区分；全对过关；每个变体的任意错答不过关并换题；没选满不能提交；答对前 `peekChip` 无效，答对后有效；锁定的模块不能移动、旋转、删除；Review Focus 三条
- [ ] 确认测试失败 → 实现 → 全部测试通过 → 提交

### Task 3: 界面

**Files:** Modify `circuit/lib/taskbar.js`、`circuit/view.js`、`circuit/app.js`、`circuit/styles.css`、`README.md`；Test `circuit/test/view-tasks.test.js`、`circuit/test/chip-view.test.js`

**Interfaces:** `data-guess-slot`、`data-guess-key`、`data-task-action="guess"`；`chipPanelHtml` 在关卡里不给改名、拆开、收进、旋转、删除

- [ ] 写测试：没选满按钮不可点；选中的候选高亮；过关后候选不可点；面板在答对前显示「答对才能打开」、答对后显示「看里面」
- [ ] 确认测试失败 → 实现 → 全部测试通过
- [ ] 浏览器里把两章各玩一遍（桌面和平板宽度）→ 提交 → 发预览
