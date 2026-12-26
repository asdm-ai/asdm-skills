# Changelog / 变更记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

Notable changes of `asdm-ke-skill`. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
`asdm-ke-skill` 的主要变更。格式依据 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

## [0.1.20261226-2] - 2026-12-26

### Fixed / 修复

- The examples of a call chain in `SKILL.md`, in the command reference and in the analysis guide now name a method with its parameter types (`mtd:…login(:String)`): without them `ke link` returns an empty array and no error, so an agent took "no callers" for an answer. `SKILL.md` now states the rule, describes the result of `ke import start` as the indented JSON block at the end of stdout (not as its last line), reads the pinned snapshot ID before its first query in the initialization code block, and names `ke server connect --url --token` next to `ke login`.
  `SKILL.md`、命令参考与分析指南里的调用链示例改为带参数类型的方法 ID（`mtd:…login(:String)`）——不带时 `ke link` 返回空数组而不报错，agent 会误以为没有调用方。`SKILL.md` 写明了这条规则，把 `ke import start` 的结果描述为 stdout 末尾那段缩进的 JSON（而不是末行），在初始化代码块里先读取固定的快照 ID 再执行第一条查询，并在 `ke login` 旁边写明作用相同的 `ke server connect --url --token`。

## [0.1.20261226-1] - 2026-12-26

### Added / 新增

- The first version of `asdm-ke-skill`: it guides an AI coding agent to query the code ontology of Java and front-end repositories through the `ke` command line of ASDM KE — packages, classes, interfaces, methods, call chains and reverse call chains, change-impact analysis, database tables, foreign keys, entity-table mapping, MyBatis mappers, and front-end components, routes, stores and API call sites. It ships a bilingual `SKILL.md`, six reference documents in English and in Chinese, two READMEs and two user guides. The skill has no command line of its own; it needs the separately installed `ke` command line 0.3.16 or later, which the README and the user guide tell how to get from the ASDM Account Center.
  `asdm-ke-skill` 的首个版本：它引导 AI coding agent 用 ASDM KE 的 `ke` 命令行查询 Java 与前端代码库的代码本体——包、类、接口、方法、调用链与反向调用链、变更影响分析、数据库表、外键、实体与表的映射、MyBatis Mapper，以及前端的组件、路由、Store 与 API 调用点。它包含中英双语的 `SKILL.md`、中英各六个参考文档、两份 README 与两份使用手册。本 skill 自身不带命令行；它依赖另行安装的 `ke` 命令行（0.3.16 或更高），README 与使用手册写明了怎样从 asdm.ai 用户中心获取它。
