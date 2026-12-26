---
schema: 1
kind: "task"
code: "TASK1.1"
title: "Build the page"
status: "todo"
review: "confirmed"
reviewed_at: "2026-12-18"
reviewed_by: "user"
decision: "DECISION1"
feature: "FT01"
estimate_hours: 4
---

# TASK1.1: Build the page

#### Steps

- [ ] **STEP1.1.1** (build · Build): Build the login page.
  - verify: ls src/pages/Login.tsx
  - expect: `src/pages/Login.tsx` is listed
- [ ] **STEP1.1.2** (process · Start): Start the development server.
  - verify: curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5273/
  - expect: `200`
