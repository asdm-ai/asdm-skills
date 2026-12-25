# Changelog / 变更记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

Notable changes of `azure-devops-skill`. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
`azure-devops-skill` 的主要变更。格式依据 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

## [0.1.20261225-1] - 2026-12-25

### Fixed / 修复

- `pipeline test-summary` reported zero passed and failed tests on the cloud: the counts are now read from `resultsByOutcome` when the target does not report them as flat counts, so both shapes are handled, and the new `otherTests` counts the outcomes that are none of passed, failed, aborted or skipped.
  `pipeline test-summary` 在云端报告通过、失败的测试数都是 0：目标没有以平面字段给出各项数目时，改从 `resultsByOutcome` 读取，两种返回形状都兼容；新增的 `otherTests` 是通过、失败、中止、跳过以外的结果的数目。
- `--top N` of `pipeline runs list` returned every run because the listing read every page. A `$top` in the address of a list is now the number of items wanted in all: the pages stop, and the result is cut, once that many are collected.
  `pipeline runs list` 的 `--top N` 返回了全部运行，因为列表把每一页都读了回来。现在地址里的 `$top` 是这次列表的总数上限：收集够数就不再翻页，并把结果截到上限。
- With `-o tsv`, a list projection such as `--query "[].[id,name]"` printed a line of indexes (`0<TAB>1`) ahead of the rows. The rows of a list projection now stand alone, without a header; a list of objects keeps its header.
  `-o tsv` 下，`--query "[].[id,name]"` 这样的列表投影在数据行之前多输出一行序号（`0<TAB>1`）。现在列表投影的数据行单独输出、没有表头；对象的列表仍有表头。
- With `-o table`, a list projection printed a line of indexes (`0  1`) and a rule ahead of the rows. Its rows are now aligned and stand alone, without a header; a list of objects keeps its header.
  `-o table` 下，列表投影在数据行之前多输出一行序号（`0  1`）与一行分隔线。现在列表投影的数据行按列对齐、单独输出，没有表头；对象的列表仍有表头。
- The tests that start the command line, and the tests of `doctor`, read the configuration files of whatever workspace the repository was checked out in. They now run in a directory outside every workspace.
  启动命令行的用例与 `doctor` 的用例会读到仓库检出位置所在工作区的配置文件。现在它们在不在任何工作区里的目录中运行。

### Changed / 变更

- `pipeline create --branch` is the default branch of the new definition as well, as it is with `az pipelines create`, also when `--skip-first-run` is given. The new `--folder` creates the definition in a folder other than the root.
  `pipeline create --branch` 同时成为新定义的缺省分支（与 `az pipelines create` 一致），给出 `--skip-first-run` 时也一样。新增的 `--folder` 把定义建立在根目录以外的目录里。
- `pipeline update --branch` changes the default branch of a definition.
  `pipeline update --branch` 修改定义的缺省分支。
- `pipeline show` and `pipeline list` report the default branch of a definition (`defaultBranch`) and the name of its queue also when the definition carries it under `queue` only.
  `pipeline show` 与 `pipeline list` 返回定义的缺省分支（`defaultBranch`）；定义只在 `queue` 里给出队列名时，也报出队列名。
- `pipeline timeline` names the stage and the job of every task (`stage`, `job`); `--stages` lists the stages alone with their state and result — a stage that was skipped has no tasks to show it by.
  `pipeline timeline` 为每个任务标出所属的阶段与作业（`stage`、`job`）；`--stages` 只列出阶段及其状态与结果——被跳过的阶段下面没有任务，只有在这里看得到。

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
