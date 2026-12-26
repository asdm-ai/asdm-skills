---
schema: 1
kind: "feature"
code: "{{FT_CODE}}"
title: "{{TITLE}}"
status: "todo"
review: "draft"
depends_on: []
owner: "{{OWNER}}"
assignee: "{{ASSIGNEE}}"
deliverables: []
estimate_agent_hours: {{AGENT_HOURS}}
estimate_human_hours: {{HUMAN_HOURS}}
baseline:
  repo: "TODO"
  ref: "main"
branch: "TODO"
env:
  node: "22.13"
env_min:
  node: "22.13"
env_checked_on: "{{DATE}}"
test_data: temporary
production: none
---

# {{REQ_CODE}} 特性 {{FT_NO}}：{{TITLE}}

> 这份概览写前置条件、执行规则和已知环境坑；任务是本目录（`{{REQ_CODE}}/{{FT_CODE}}/`）下各自的文档，用 `task create` 建出。证据放 `{{FT_CODE}}/artifacts/TASK<n.n>/`。

## 前置条件

### 环境汇总表

| 维度 | 本轮使用 | 状态 | 作用 |
|---|---|---|---|
| 代码基线 | 写在 frontmatter 的 `baseline` | ⬜ 待核对 | |
| 工作分支 | 写在 frontmatter 的 `branch` | ⬜ 待创建 | |
| 运行环境 | 写在 frontmatter 的 `env` | ⬜ 待核对 | |
| 进程与端口 | 写在 frontmatter 的 `ports` | — | |
| 产物目录 | `FT<nn>/artifacts/`（`paths <编号>` 给出路径） | ⬜ 待创建 | 证据归档 |
| 外部依赖 | 写在 frontmatter 的 `external` | — | |

### 分项前置条件

| 前置条件 | 判据 | 现状 |
|---|---|---|

### 前置条件门槛

| 步骤类别 | 需要的前置条件组 |
|---|---|

### 已知环境坑

## 方案概要

## 任务分解

### 执行规则（全局）

1. 步骤必做：每一步都执行验证动作并记录实际输出；通过后用 `asdm-backlogs status <步骤> done` 勾选，并在步骤下追加实测记录——一条一行，按日志的格式写。
2. 任务按编号顺序执行；当前任务全部步骤通过并勾选前，下一任务不得开始。
3. 步步有验收：每一步都有验证动作与期望输出；新写的步骤用新的版式（标签单独一行），可以带断言。
4. 状态只用命令改：任务的状态在它自己文档的 frontmatter 里，用 `asdm-backlogs status` 修改，不手工改。
5. 任务收尾时把交付物登记进它的 `deliverables`，并用一句话写 `summary`；每完成一个任务运行 `asdm-backlogs sync`。

## 端到端验证清单

| 场景 | 预期 | 对应任务 |
|---|---|---|
| <场景> | <预期> | <任务编号> |

## 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
