---
schema: 1
kind: "feature"
code: "FT01"
title: "登录"
status: "doing"
review: "confirmed"
reviewed_at: "2026-12-18"
verified_at: "2026-12-18"
depends_on: []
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
