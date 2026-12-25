---
schema: 1
kind: "hotfix"
code: "HOTFIX1"
title: "看板的列太窄"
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

# HOTFIX1：看板的列太窄

### 问题

看板计划视图里每一列太窄。

### 根因

样式里的列宽太小。

### 修复

把列宽调大。

### 影响范围

看板的计划视图。

### 验证

- [ ] **HOTFIX1.1**：打开看板 → 每一列不窄于 260 像素。
  - verify: playwright-cli eval "document.querySelector('[data-testid=column]').clientWidth"
  - expect: 不小于 `260`
- [x] **HOTFIX1.2**：样式文件里有列宽。
  - expect: 样式文件里有列宽

### 与特性的关系

与特性 FT01 的看板核对有关。
