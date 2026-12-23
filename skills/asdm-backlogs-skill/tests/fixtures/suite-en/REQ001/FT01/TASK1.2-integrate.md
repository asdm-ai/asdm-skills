---
schema: 1
kind: "task"
code: "TASK1.2"
title: "Integrate"
status: "doing"
feature: "FT01"
estimate_hours: 6
---

# TASK1.2: Integrate

#### Steps

- [ ] **STEP1.2.1** (static · Check): Check the text on the page.
  - verify: grep -c 'Sign in' src/pages/Login.tsx
  - expect: at least `1`
- [ ] **STEP1.2.2** (ui · Screenshot): Open the page and take a screenshot.
  - verify: playwright-cli screenshot --filename TASK1.2-shot.png
  - expect: the screenshot `TASK1.2-shot.png` is there
