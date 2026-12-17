# Changelog / 变更记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

Notable changes of `azure-devops-skill`. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
`azure-devops-skill` 的主要变更。格式依据 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

## [0.1.20261217-1] - 2026-12-17

### Changed / 变更

- **Breaking / 不兼容：** the command is named `asdm-ado` instead of `ado`: every command asdm publishes carries the `asdm-` prefix (`npx asdm-ado`, `npm exec asdm-ado`, `skills/azure-devops-skill/bin/asdm-ado`); the entry script is `scripts/asdm-ado.mjs`. Messages and the help text begin with `asdm-ado:` and `Usage: asdm-ado`.
  **不兼容：**命令由 `ado` 改名为 `asdm-ado`——asdm 发布的每个命令都带 `asdm-` 前缀（`npx asdm-ado`、`npm exec asdm-ado`、`skills/azure-devops-skill/bin/asdm-ado`）；入口脚本是 `scripts/asdm-ado.mjs`；消息与帮助文本以 `asdm-ado:`、`Usage: asdm-ado` 开头。

## [0.1.20261216-2] - 2026-12-16

### Fixed / 修复

- The command line ran nothing — exit code `0`, no message, no output — when its path held a symbolic link: through the `ado` command of the npm package (`npx ado`), through the links `skills sync` creates by default, or from a directory such as a macOS temporary folder. Links are now resolved before the entry decides that it was run directly.
  当路径里有符号链接时，命令行什么都不执行——退出码 `0`，没有消息也没有输出：npm 包的 `ado` 命令（`npx ado`）、`skills sync` 默认建立的链接、或 macOS 的临时目录等都属于这种情况。现在入口在判断自己被直接运行之前先解析链接。

### Changed / 变更

- The English reference documents moved from `references/` to `references/en-US/`, so that every English document and its Chinese counterpart sit at the same depth (`en-US/` beside `zh-CN/`). Links inside `SKILL.md` and the README files follow.
  英文参考文档从 `references/` 移到 `references/en-US/`，每份英文文档与其中文对照位于同一深度（`en-US/` 与 `zh-CN/` 并列）。`SKILL.md` 与 README 里的链接随之更新。

## [0.1.20261216-1] - 2026-12-16

### Added / 新增

- One command line for Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) that calls the REST APIs directly and needs nothing but Node.js 20 or later.
  一套命令行，同时操作 Azure DevOps Services（云端）与 Azure DevOps Server（本地部署），直接调用 REST 接口，只依赖 Node.js 20 或更高版本。
- Identity and configuration: `env`, `whoami`, `doctor` (with `--probe` for a write probe in a sandbox repository), and `rest` for any API.
  身份与配置：`env`、`whoami`、`doctor`（`--probe` 可在沙箱仓库里做写入探测），以及调用任意接口的 `rest`。
- Projects, repositories, branches and files: `project`, `repo`, `branch`, `file push`, `item get`, `commit list`.
  项目、仓库、分支与文件：`project`、`repo`、`branch`、`file push`、`item get`、`commit list`。
- Pull requests: create, show, list and update (including completion with `--wait`), policy evaluations with their runs, re-queueing an evaluation and waiting for all of them, reviewers, votes and comment threads.
  拉取请求：创建、查看、列出与修改（含带 `--wait` 的完成合并），策略评估及其触发的运行，重新触发评估并等待全部评估，审阅人、投票与评论线程。
- Branch policies: list, show, types, build validation, minimum reviewer count, update by sending the whole configuration back, delete, and creation of any type from a JSON file.
  分支策略：列出、查看、类型、生成验证、最少审阅人数、整体发回配置的修改、删除，以及按 JSON 文件创建任意类型。
- Pipelines: create (authorizing the agent queue, as a server requires), update, delete, authorize, variables, runs with template parameters and queue-time variables, wait, cancel, re-run, timeline, logs by task, artifacts and their download, and the test summary.
  流水线：创建（并为代理队列授权，服务器上必须如此）、修改、删除、授权、变量，带模板参数与排队时覆盖变量的运行，等待、取消、重新运行、时间线、按任务读取日志、制品及其下载，以及测试汇总。
- Work items (types matched in any language), WIQL queries, service connections and agent pools.
  工作项（类型名按任意语言匹配）、WIQL 查询、服务连接与代理池。
- Output as JSON, tab-separated values or a table, with `--query` in the JMESPath syntax; `--dry-run` for every write command; secret values passed by the name of an environment variable (`@env:NAME`) and masked in dry-run output.
  JSON、制表符分隔或表格三种输出，`--query` 采用 JMESPath 写法；每条写命令都支持 `--dry-run`；机密取值按环境变量名（`@env:NAME`）传递，并在演练输出里被替换。
- Reference documentation in English and Chinese.
  中英两种语言的参考文档。
