---
schema: 1
kind: "task"
code: "TASK1.2"
title: "联调"
status: "doing"
feature: "FT01"
estimate_hours: 6
---

# TASK1.2: 联调

#### 执行和验收步骤

- [ ] **STEP1.2.1** (static · 检查)：检查页面上的文字。
  - verify: grep -c '登录' src/pages/Login.tsx
  - expect: 不少于 `1`
- [ ] **STEP1.2.2** (ui · 截图)：打开页面并截图。
  - verify: playwright-cli screenshot --filename TASK1.2-shot.png
  - expect: 截图 `TASK1.2-shot.png` 在位
