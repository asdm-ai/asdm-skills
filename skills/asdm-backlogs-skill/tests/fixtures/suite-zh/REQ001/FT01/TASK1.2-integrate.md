---
schema: 1
kind: "task"
code: "TASK1.2"
title: "联调"
status: "doing"
review: "confirmed"
reviewed_at: "2026-12-18"
reviewed_by: "user"
decision: "DECISION1"
feature: "FT01"
estimate_hours: 6
---

# TASK1.2: 联调

#### 执行和验收步骤

- [ ] **STEP1.2.1** (static · 检查)：检查页面上的文字。
  - verify:
      ```sh
      grep -c '登录' src/pages/Login.tsx
      ```
  - expect:
      - 不少于 `1`
  - assert:
      - grep -c '登录' src/pages/Login.tsx | grep -q -E '^[1-9][0-9]*$'
      - test -f src/pages/Login.tsx
  - record:
      - 2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，输出 `1`
      - 2026-12-25 11:05+08:00 · agent · 重跑 · 结果相同
      - 2026-12-25 11:20+08:00 · tool · 通过 · 断言 2/2；证据 TASK1.2-verify-STEP1.2.1-20261225-1120.log；提交 0f825b2；工作区 干净
- [ ] **STEP1.2.2** (ui · 截图)：打开页面并截图。
  - verify: playwright-cli screenshot --filename TASK1.2-shot.png
  - expect: 截图 `TASK1.2-shot.png` 在位
