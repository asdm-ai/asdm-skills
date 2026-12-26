---
schema: 1
kind: "requirement"
code: "{{REQ_CODE}}"
title: "{{TITLE}}"
status: "todo"
review: "draft"
owner: "{{OWNER}}"
estimate_agent_hours: {{AGENT_HOURS}}
estimate_human_hours: {{HUMAN_HOURS}}
---

# {{REQ_CODE}} Plan：{{TITLE}}

## 接续执行

1. 在「进度概要」里找第一个没有完成的任务，打开对应的特性文档，从该任务的「执行和验收步骤」继续。
2. 每完成一个任务：用 `asdm-backlogs status` 勾选步骤、把任务设为已完成，然后运行 `asdm-backlogs sync`——进度概要随文档的 frontmatter 更新。

## 引用文档

| 文档 | 作用 |
|---|---|
| [{{REQ_CODE}}-Solution-{{SLUG}}.md](./{{REQ_CODE}}-Solution-{{SLUG}}.md) | 总体方案 |
| [review-log.md](./review-log.md) | 评审记录 |

## 背景与动机

## 目标

## 总体安排

（特性怎样划分、按什么顺序执行、哪些事项必须先等用户确认。）

## 进度概要

<!-- backlogs:progress:start -->
| 特性 | 任务 | 状态 | 交付物 |
|---|---|---|---|
<!-- backlogs:progress:end -->

## 产物归档规范

`$ARCHIVE` = `.asdm/workspace/backlogs/{{REQ_CODE}}/artifacts`。

- **按特性分目录：** `artifacts/FT<nn>/` 的顶层只放测试报告、截图集或收口记录。
- **任务证据按任务分子目录：** `artifacts/FT<nn>/TASK<n.n>/`，文件名带 `TASK<n.n>-` 前缀。
- **证据入库、凭据不入产物：** 令牌、密码、密钥只记长度或前 6 位。

## 里程碑门禁

| 里程碑 | 对应特性 | 可判定判据 |
|---|---|---|
| M1 | | |

## 测试账号与数据台账

| 账号或数据 | 产生步骤 | 可用范围 | 禁止的破坏性操作 |
|---|---|---|---|

## 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|

## 设计决策记录

| # | 决策 | 来源 |
|---|---|---|
| 1 | 分支策略：（各仓库在哪条分支上工作，改动经什么方式合入。） | |

## 待裁决清单

| # | 事项 | 建议 | 状态 |
|---|---|---|---|

## 待补充内容（由用户办理的事项）

| 事项 | 触发时点 |
|---|---|

## 工时预估

| 特性 | 任务数 | 主要工作量 |
|---|---|---|
