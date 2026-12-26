# 电路图全屏展示 Implementation Plan

**Goal:** 画布左下角加全屏按钮，全屏时只留电路图。

**Architecture:** 新模块 `circuit/lib/fullscreen.js` 只管全屏开关状态，`app.js` 接按钮、Esc 和视野，`body.fullscreen` 一个类控制布局。

**Tech Stack:** 原生 JS、CSS、node:test

**Spec:** docs/superpowers/specs/2026-12-26-circuit-fullscreen-design.md

## Review Focus

- 全屏请求被拒绝 → 画布仍铺满网页，能退出（Task 1 测试）
- 没有 Fullscreen API（iPhone）→ 同上（Task 1 测试）
- 用浏览器自带方式（Esc、手势）退出 → 各栏回来，按钮文字复原（Task 1 测试）
- 全屏动画期间画布尺寸变几次 → 每次都重新看全电路（浏览器里验证）
- 模块内部图或框选开着时按 Esc → 先关它们，再按才退出铺满（浏览器里验证）

### Task 1: 全屏开关

- [ ] 写 `circuit/test/fullscreen.test.js`，运行，确认失败
- [ ] 实现 `createFullscreen(doc, onChange) -> { active, toggle(), exit() }`；每次状态变化或 `fullscreenchange` 时调用 `onChange(active)`
- [ ] 运行 `node --test circuit/test/fullscreen.test.js`，确认通过

### Task 2: 接到页面

- [ ] `static.test.js` 加断言：`#fullBtn` 在 `.stage` 里；`body.fullscreen` 隐藏 `.topbar`、`#taskbar`、`#palette`
- [ ] 改 `index.html`、`styles.css`、`app.js`
- [ ] 运行 `node --test circuit/test/*.test.js`，确认全部通过
- [ ] 在真实浏览器里验证 Review Focus 后两项，提交
