---
schema: 1
kind: "feature"
code: "FT01"
title: "登录"
status: "doing"
review: "confirmed"
reviewed_at: "2026-12-18"
reviewed_by: "user"
decision: "DECISION1"
verified_at: "2026-12-18"
depends_on: []
summary: "做出登录页，并在开发服务器上核对"
deliverables:
  - file: "FT01/artifacts/TASK1.1/TASK1.1-report.md"
    summary: "建页的测试记录"
baseline:
  repo: "asdm-account-2026"
  ref: "main"
  commit: "0f825b2"
branch: "feat/login"
env:
  node: "22.23.1"
env_min:
  node: "22.13"
env_checked_on: "2026-12-18"
ports:
  board: 5279
test_data: temporary
external: []
production: none
---

# REQ001 特性 1：登录

> **前置依赖**：无。

## 方案概要

做出登录页并核对。
