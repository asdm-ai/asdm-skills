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

0.1.0 版只响应 `--version`；命令在后续版本里陆续加入。

## 程序库

0.1.0 版提供的是 ASDM backlogs 的共用数据模型程序库，位于 `scripts/lib/`。个人模式经它把数据存进 SQLite，后续版本的命令都建在它之上。

| 模块 | 内容 |
|---|---|
| `scripts/lib/schema.mjs` | 跟踪库：五张表、索引与 `meta` 表。 |
| `scripts/lib/codes.mjs` | 四种编号（`REQ001`、`FT01`、`TASK1.1`、`STEP1.1.1`）的解析、格式化与取号。 |
| `scripts/lib/docs.mjs` | 从文档里读出需求套件；按“文档路径 + 编号”定位条目。 |
| `scripts/lib/status.mjs` | 状态值、符号与状态行，以及保持文档与跟踪库一致的三方比较。 |
| `scripts/lib/ledger.mjs` | 把跟踪库导出为 JSON Lines，并按修订号规则导入。 |

## 开发

测试使用 Node.js 自带的测试运行器、内存数据库与临时目录，不需要网络。在仓库根目录运行本 skill 的测试：

```bash
node --test skills/asdm-backlogs-skill/tests/*.test.mjs
```

需要 `node:sqlite` 的测试在 Node.js 20 上跳过。

## 许可证

[Apache 2.0](../../LICENSE)。
