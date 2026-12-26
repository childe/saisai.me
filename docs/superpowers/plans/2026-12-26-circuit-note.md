# 音符元件 Implementation Plan

> **For agentic workers:** 在当前会话直接按任务执行（用户选定不用 xdev）。

**Goal:** 新增可设置 21 个音高、通电就响的「音符」元件。

**Architecture:** 音高数据放在 `lib/notes.js`，目录、画法、面板、声音都从这里取。通电判断沿用蜂鸣器。`buzzerVolumes` 用 `note:<音高>` 作键，`sound.js` 为每个键建一路声音。

**Tech Stack:** 原生 ES 模块、SVG、Web Audio、`node --test`。

**Spec:** docs/superpowers/specs/2026-12-26-circuit-note-design.md

## Review Focus

- 旋转 180° 的音符：上下点不能读反。
- 模块里的音符：要响，模块要画声波。
- 分享链接里的非法音高（如 `'0'`、`'+8'`、数字 `1`）：拒绝。
- 反接：不响。
- 静音：正在响的音符要停。

### Task 1: 元件、求解和分享

**Files:** Create `circuit/lib/notes.js`；Modify `parts.js` `solve.js` `viewmodel.js` `specs.js` `chip-output.js`；Test `circuit/test/note.test.js`

**Interfaces:** Produces `NOTES: string[]`、`NOTE_ROWS: [string, string[]][]`、`noteFreq(note): number`、`noteParts(note): { digit, octave }`

- [ ] 写失败的测试 → 实现 → 测试通过

### Task 2: 画法、面板和声音

**Files:** Modify `drawings.js` `view.js` `sound.js` `styles.css` `README.md`；Test `circuit/test/note.test.js`

**Interfaces:** Consumes Task 1；`buzzerVolumes(state)` 多出 `note:<音高>` 键

- [ ] 写失败的测试 → 实现 → 测试通过
- [ ] 端到端测试：转轮加 4 根干簧管，按「1 2 3 1」依次响
- [ ] 浏览器里检查两种画法、面板和旋转
