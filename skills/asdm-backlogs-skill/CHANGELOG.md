# Changelog / 变更记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

Notable changes of `asdm-backlogs-skill`. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
`asdm-backlogs-skill` 的主要变更。格式依据 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

## [Unreleased / 未发布]

### Added / 新增

- The skeleton of the skill: `SKILL.md`, this changelog, the README in English and Chinese, and a command line `asdm-backlogs` that answers `--version`.
  skill 的骨架：`SKILL.md`、本变更记录、中英文两份说明文档，以及响应 `--version` 的命令行 `asdm-backlogs`。
- The tracking store in `scripts/lib/schema.mjs`: the five tables (`meta`, `item`, `backlog`, `backlog_item`, `link`) with the indexes that keep the code of a requirement unique and the codes of the other three levels unique inside a requirement, the `meta` table, transactions, and the row operations that raise the revision number of a record with every change.
  `scripts/lib/schema.mjs` 里的跟踪库：五张表（`meta`、`item`、`backlog`、`backlog_item`、`link`），索引保证需求的编号唯一、其余三级的编号在同一个需求里唯一；另有 `meta` 表、事务，以及每次变更都给记录的修订号加一的行操作。
- The codes in `scripts/lib/codes.mjs`: parsing and formatting of `REQ001`, `FT01`, `TASK1.1` and `STEP1.1.1`, and the allocation of the next requirement number and of the next feature number inside a requirement, both inside a transaction.
  `scripts/lib/codes.mjs` 里的编号：`REQ001`、`FT01`、`TASK1.1`、`STEP1.1.1` 的解析与格式化，以及在事务里取下一个需求编号与需求内的下一个特性编号。
- The document parser in `scripts/lib/docs.mjs`: the files of a suite are classified by name (Plan, Solution, feature documents and drafts); a feature document is read into its tasks under level-three headings, their status lines and the steps as checkbox items; an entry is located by document path and code. The symbols and the words of the five statuses are read here as well.
  `scripts/lib/docs.mjs` 里的文档解析：按文件名识别套件里的文件（Plan、Solution、特性文档与草案）；把特性文档读成三级标题下的任务、它们的状态行与勾选项形式的步骤；按“文档路径 + 编号”定位条目。五种状态的符号与文字也在这里读出。
- The status rules in `scripts/lib/status.mjs`: the symbols and the words of the five statuses in both working languages, the status line and the checkbox a document writes, the comparison of a document with the tracking store against their baseline (`use-document`, `write-document`, `none` or `conflict`), and the write-back of a status into a feature document, which changes the target line only.
  `scripts/lib/status.mjs` 里的状态规则：五种状态在两种工作语言里的符号与文字、文档里状态行与勾选框的写法、文档与跟踪库相对基线的比较（采用文档、写入文档、不处理、冲突），以及把状态写回特性文档——只改动目标行。
- The ledger in `scripts/lib/ledger.mjs`: the records of the four tables that carry a revision number are exported as JSON Lines sorted by table and by identifier, and imported back under the revision rules — a record that is missing is inserted, a larger revision number replaces the older record, and the same revision number with different content is a conflict, as is a requirement code that is already taken; the other records are imported all the same.
  `scripts/lib/ledger.mjs` 里的账本：四张带修订号的表的记录导出为 JSON Lines，按表名与标识符排序，并按修订号规则导入——没有的记录插入，修订号更大的覆盖旧记录，修订号相同而内容不同记为冲突，需求的编号已被占用也记为冲突，其余记录照常导入。
