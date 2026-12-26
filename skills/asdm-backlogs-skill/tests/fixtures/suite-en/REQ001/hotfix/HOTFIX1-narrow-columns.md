---
schema: 1
kind: "hotfix"
code: "HOTFIX1"
title: "The columns of the board are too narrow"
status: "doing"
review: "confirmed"
reviewed_at: "2026-12-19"
reviewed_by: "user"
decision: "DECISION1"
relates_to:
  - "FT01"
date: "2026-12-19"
found_in: "execution"
reported_by: "agent"
---

# HOTFIX1: The columns of the board are too narrow

### Problem

Every column of the plan view of the board is too narrow.

### Root cause

The column width in the style sheet is too small.

### Fix

Widen the columns.

### Scope

The plan view of the board.

### Verification

- [ ] **HOTFIX1.1**: Open the board → every column is at least 260 pixels wide.
  - verify: playwright-cli eval "document.querySelector('[data-testid=column]').clientWidth"
  - expect: at least `260`
- [x] **HOTFIX1.2**: The style sheet states the column width.
  - expect: the style sheet states the column width

### Relation to the features

It concerns the board check of the feature FT01.
