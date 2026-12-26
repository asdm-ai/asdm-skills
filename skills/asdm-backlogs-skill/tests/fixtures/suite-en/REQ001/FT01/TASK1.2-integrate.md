---
schema: 1
kind: "task"
code: "TASK1.2"
title: "Integrate"
status: "doing"
review: "confirmed"
reviewed_at: "2026-12-18"
reviewed_by: "user"
decision: "DECISION1"
feature: "FT01"
estimate_hours: 6
---

# TASK1.2: Integrate

#### Steps

- [ ] **STEP1.2.1** (static · Check): Check the text on the page.
  - verify:
      ```sh
      grep -c 'Sign in' src/pages/Login.tsx
      ```
  - expect:
      - at least `1`
  - assert:
      - grep -c 'Sign in' src/pages/Login.tsx | grep -q -E '^[1-9][0-9]*$'
      - test -f src/pages/Login.tsx
  - record:
      - 2026-12-25 10:30+08:00 · agent · passed · The command above printed `1`
      - 2026-12-25 11:05+08:00 · agent · rerun · The same result
      - 2026-12-25 11:20+08:00 · tool · passed · 断言 2/2；证据 TASK1.2-verify-STEP1.2.1-20261225-1120.log；提交 0f825b2；工作区 干净
- [ ] **STEP1.2.2** (ui · Screenshot): Open the page and take a screenshot.
  - verify: playwright-cli screenshot --filename TASK1.2-shot.png
  - expect: the screenshot `TASK1.2-shot.png` is there
