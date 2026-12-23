---
schema: 1
kind: "feature"
code: "FT01"
title: "Login"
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

# REQ001 Feature 1: Login

> **Depends on**: none.

## Outline

Build the login page and verify it.
