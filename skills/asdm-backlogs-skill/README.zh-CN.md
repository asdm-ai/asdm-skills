# asdm-backlogs-skill / ASDM Backlogs Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](README.md) ｜ 中文

用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：从文档里读出需求、特性、任务、步骤，让文档与跟踪库里的状态保持一致，维护计划，并用账本经 Git 同步跟踪数据。

## 要求

- Node.js 22.13 或更高版本（跟踪库使用 Node.js 自带的 `node:sqlite`，从这个版本起可以直接使用）。
- Git，用于文档与账本。
- 没有第三方依赖，不需要安装。

## 命令行

**在本仓库里：** 在入口脚本所在的位置运行，或使用 `bin` 目录下的启动脚本：

```bash
node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs --version
skills/asdm-backlogs-skill/bin/asdm-backlogs --version
```

**用 skill 安装工具：** 本 skill 遵循 [Agent Skills 开放规范](https://agentskills.io)，安装工具可以把它装给你的 agent：

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
```

个人模式的命令：

| 命令 | 作用 |
|---|---|
| `init [--lang zh-CN \| en-US]` | 准备工作区：补齐标准骨架、确定工作语言，建出数据目录 `.asdm/workspace/.data/`（跟踪库与账本）。 |
| `req create --slug <简短标识> --title <标题>` | 取下一个需求编号，建出需求目录及 Solution、Plan 与评审记录。 |
| `ft create --req REQnnn --slug <简短标识> --title <标题> [--after FTnn]` | 在需求内取下一个特性编号，建出特性文档；带 `--after` 时插在所指特性之后，取它的编号后面下一个字母（`FT04` 之后是 `FT04A`）。 |
| `req reserve <编号> <简短标识>` | 为以后要做的需求预留一个编号；取号时跳过它。 |
| `hotfix create --req REQnnn [--title <标题>]` | 没有记录时按模板建出需求的 Hotfix 记录；带标题时追加一个条目并取下一个编号（`HOTFIX1`），同时登记。 |
| `sync` | 导入账本、登记文档里的条目、让文档与跟踪库里的状态保持一致、写每个 Plan 的进度概要、导出账本。 |
| `check` | 只报告工作区的问题，不改动任何东西。 |
| `list [--req REQnnn] [--status <状态>]` | 按层级列出条目与状态；在计划里的需求写明所在计划。 |
| `renumber REQnnn` | 为编号冲突的需求取一个新编号，改名目录与文件。 |
| `board` | 在本机 5279 端口启动个人版看板，打印带本次访问令牌的地址；页面展示计划与需求套件，看板上的每项改动都经程序库写进文档。 |

## 程序库

个人模式经 `scripts/lib/` 下的 ASDM backlogs 共用数据模型程序库把数据存进 SQLite；命令都建在它之上。

| 模块 | 内容 |
|---|---|
| `scripts/lib/schema.mjs` | 跟踪库：五张表、索引与 `meta` 表。 |
| `scripts/lib/codes.mjs` | 四种编号（`REQ001`、`FT01`、`TASK1.1`、`STEP1.1.1`）的解析、格式化与取号。 |
| `scripts/lib/docs.mjs` | 从文档里读出需求套件；按“文档路径 + 编号”定位条目。 |
| `scripts/lib/status.mjs` | 状态值、符号与状态行，以及保持文档与跟踪库一致的三方比较。 |
| `scripts/lib/ledger.mjs` | 把跟踪库导出为 JSON Lines，并按修订号规则导入。 |
| `scripts/lib/progress.mjs` | Plan 的状态行与进度概要。 |
| `scripts/lib/backlogs.mjs` | 计划（名称、说明、时间周期与状态）与工作区的名称和说明：新建、修改、删除计划，把需求放入计划与移出计划。 |
| `scripts/lib/board/server.mjs` | 看板的本地服务与 `board` 命令；看板页面在 `board/` 下，不需要构建。 |
| `scripts/lib/board/watch.mjs` | 看板对工作区文件（需求套件的文档与账本）的监听，文件安静下来后向服务报告一次变化。 |
| `scripts/lib/cli-*.mjs` | 各命令，每组命令一个模块。 |

## 开发

测试使用 Node.js 自带的测试运行器、内存数据库与临时目录，不需要网络。在仓库根目录运行本 skill 的测试：

```bash
node --test skills/asdm-backlogs-skill/tests/*.test.mjs
```

需要 `node:sqlite` 的测试在 Node.js 20 上跳过。

## 许可证

[Apache 2.0](../../LICENSE)。
