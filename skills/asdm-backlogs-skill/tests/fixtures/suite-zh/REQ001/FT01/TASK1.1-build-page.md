---
schema: 1
kind: "task"
code: "TASK1.1"
title: "建页"
status: "todo"
review: "confirmed"
reviewed_at: "2026-12-18"
reviewed_by: "user"
decision: "DECISION1"
feature: "FT01"
estimate_hours: 4
---

# TASK1.1: 建页

#### 执行和验收步骤

- [ ] **STEP1.1.1** (build · 建页)：建出登录页。
  - verify: ls src/pages/Login.tsx
  - expect: 列出 `src/pages/Login.tsx`
- [ ] **STEP1.1.2** (process · 启动)：启动开发服务器。
  - verify: curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5273/
  - expect: `200`
