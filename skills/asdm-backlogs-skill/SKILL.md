---
name: asdm-backlogs-skill
description: Tracks requirement suites of a workspace with the asdm-backlogs command line. It reads requirements, features, tasks and steps (codes REQ001, FT01, TASK1.1, STEP1.1.1) out of the documents under .asdm/workspace/backlogs, keeps their status in step between the documents and a tracking store, manages plans (a sprint, an iteration or a version), and carries the tracking data through Git in the ledger backlogs.jsonl. Use when the user asks to create, renumber, check, list or sync a requirement suite or the progress summary of its Plan, to open the local backlogs board, or when a task mentions REQ, FT, TASK or STEP codes, a requirement suite, backlogs.jsonl or a Plan's progress summary.
license: Apache-2.0
compatibility: Requires Node.js 22.13 or later for the built-in node:sqlite, and Git for the documents and the ledger. The skill has no third-party packages. Its tests use in-memory databases and temporary directories only.
metadata:
  author: asdm-ai
  version: "0.1.0"
allowed-tools: Bash(node:*), Bash(git:*), Read, Edit
---

# asdm-backlogs-skill / ASDM Backlogs Skill

## When to use / 使用时机

**English.** Use this skill to track the requirement suites of a workspace — the documents under `.asdm/workspace/backlogs/` — with the `asdm-backlogs` command line. It reads the hierarchy of requirements, features, tasks and steps (codes `REQ001`, `FT01`, `TASK1.1`, `STEP1.1.1`) out of the documents, keeps their status in step between the documents and a tracking store, manages plans (a sprint, an iteration or a version) and the ledger `backlogs.jsonl` that carries the tracking data through Git.

**中文。** 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件——`.asdm/workspace/backlogs/` 下的文档。它从文档里读出需求、特性、任务、步骤的层级（编号 `REQ001`、`FT01`、`TASK1.1`、`STEP1.1.1`），让文档与跟踪库里的状态保持一致，维护计划（sprint、迭代或版本），并靠账本 `backlogs.jsonl` 经 Git 同步跟踪数据。

## Before the first command / 第一条命令之前

**English.** Node.js 22.13 or later is required: the tracking store of the personal mode uses the `node:sqlite` module that Node.js ships from that version on. The skill has no third-party packages and needs no installation step; Git is needed for the documents and the ledger.

**中文。** 需要 Node.js 22.13 或更高版本：个人模式的跟踪库使用 Node.js 自带的 `node:sqlite`，从这个版本起可以直接使用。本 skill 没有第三方依赖，不需要安装；文档与账本需要 Git。

## Command line / 命令行

`asdm-backlogs` below stands for `node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs`, or for `skills/asdm-backlogs-skill/bin/asdm-backlogs` in a checkout.
下文的 `asdm-backlogs` 指 `node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs`，在仓库检出中也可以用 `skills/asdm-backlogs-skill/bin/asdm-backlogs`。

```bash
asdm-backlogs --version
```

**English.** Version 0.1.0 answers `--version` only. It holds the shared data model as a library under `scripts/lib/`; the commands are added on top of that library in later versions.

**中文。** 0.1.0 版只响应 `--version`。这一版提供的是 `scripts/lib/` 下的共用数据模型程序库；命令在后续版本里陆续加在程序库之上。

## Library / 程序库

| Module / 模块 | Contents / 内容 |
|---|---|
| `scripts/lib/schema.mjs` | The tracking store: the five tables, their indexes and the `meta` table / 跟踪库：五张表、索引与 `meta` 表 |
| `scripts/lib/codes.mjs` | Parsing, formatting and allocating the four kinds of codes / 四种编号的解析、格式化与取号 |
| `scripts/lib/docs.mjs` | Reading a requirement suite out of its documents and locating an entry by document path and code / 从文档里读出需求套件，按“文档路径 + 编号”定位条目 |
| `scripts/lib/status.mjs` | The status values, their symbols and lines, and the three-way comparison that keeps documents and the store in step / 状态值、符号与状态行，以及保持文档与跟踪库一致的三方比较 |
| `scripts/lib/ledger.mjs` | Exporting the store to JSON Lines and importing it back with the revision rules / 把跟踪库导出为 JSON Lines，并按修订号规则导入 |

## Rules the agent must follow / agent 必须遵守的规则

1. **Codes come from the tool or from the documents.** A new requirement, feature, task or step gets its code from the command line or from the document that holds it; a code is never typed by hand. `REQ000` is reserved for the suite that describes this mechanism.
   **编号来自工具或文档。** 新的需求、特性、任务、步骤的编号由命令行分配，或取自所在的文档；不要手工编写编号。`REQ000` 保留给描述这套机制的需求套件。
2. **A status conflict is reported, not decided.** When a document and the tracking store both changed the status of an entry and now disagree, report the conflict and change neither side until the user decides.
   **状态冲突只报告、不裁决。** 文档与跟踪库都改了同一个条目的状态且两边不一致时，报告冲突，两边都不改，等用户决定。
3. **A write to a document changes the target line only.** The rest of the document stays as it was, byte for byte.
   **写文档时只改动目标行。** 文档的其余内容逐字节保持不变。
4. **Evidence is kept as it was produced; credentials never enter a product.** Archive the output of a command with its exit code; a token, a password or a key never goes into a document, a log or a ledger.
   **证据按原样保存，凭据不进产物。** 归档命令的输出与退出码；令牌、密码、密钥不写进文档、日志或账本。
