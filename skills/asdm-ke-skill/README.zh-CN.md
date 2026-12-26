# asdm-ke-skill / ASDM KE Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](README.md) ｜ 中文

用 ASDM KE（ASDM Knowledge Engine）的 `ke` 命令行查询 Java 与前端代码库的代码本体：包、类、接口、方法、调用链与反向调用链、变更影响分析、数据库表、外键、实体与表的映射、MyBatis Mapper，以及前端的组件、路由、Store 与 API 调用点——不必逐个文件扫描源码。本 skill 自身不带程序：它引导 AI coding agent，依赖另行安装的 `ke` 命令行。

## 要求

- Node.js 18 或更高——它用来运行 `ke` 命令行。
- `ke` 命令行 0.3.16 或更高。它不在 npm 上发布；见[安装 `ke` 命令行](#安装-ke-命令行)。
- Java 代码库（Maven 或 Gradle）、前端代码库（Vue、React、TypeScript 或 Dart），或者聚合了多个仓库的工作区。
- 要在企业版模式下使用团队共享的本体：`aos-server` 的基址和一把 API Key。

## 安装

**用 skill 安装器：** 本 skill 遵循 [Agent Skills 规范](https://agentskills.io)，安装器可以把它装给你的 agent：

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill -a codebuddy -y
```

安装下来的目录是 `asdm-ke-skill/`；以 CodeBuddy 为 agent 时，它在项目里的 `.codebuddy/skills/asdm-ke-skill/`。随 `ke` 命令行自身分发的那个副本仍用旧的目录名 `asdm-aos-skill`。

npm 与两个插件市场的安装办法见[仓库的 README](../../README.zh-CN.md)；从安装到第一条查询的每一步见[使用手册](../../docs/zh-CN/asdm-ke/user-guide.md)。

## 安装 `ke` 命令行

本 skill 需要 `ke` 命令行。它不开源，也不在 npm 上发布——`npm install -g` 安装不了它。个人版用户从 asdm.ai 用户中心获取：

1. 在 `https://account.asdm.ai` 注册账号并登录。
2. 在登录后的引导页同意协议（服务条款、隐私政策、KE 个人版许可）并完善个人信息。
3. 打开控制台的「KE 个人版」页面。
4. 在「一条命令安装」里选择 macOS / Linux 或 Windows 页签，点「复制命令」。命令里的一次性票据在此时填入，15 分钟内有效。
5. 打开终端（Windows 上是 PowerShell），粘贴命令后回车。用 `ke --version` 确认；以后执行 `ke upgrade` 更新。

票据过期时重新复制命令。企业版部署的用户在控制台首页的「工具下载」卡片复制安装命令。agent 不会自行安装或升级 `ke`，它会请你来完成并等待。

## 快速开始

把 skill 装进要分析的代码库，然后对 agent 说：

- 「构建本体。」agent 检查 `ke` 已就绪，执行 `ke import start --repo <仓库>`，把结果里的快照 ID 写进 skill 目录的 `config.json`，并告诉你怎样打开 `ke ui`。
- 「谁调用了这个方法？」「修改这个方法会影响哪些代码？」——用 `ke link calledBy` 回答。
- 「哪些类实现了这个接口？」——用 `ke query Class --where "implementsInterfaceIds=…"` 反查。
- 「这个实体类对应哪张表？」——`ke link entityTable`。

想让 agent 带你走完这几步，复制[使用手册](../../docs/zh-CN/asdm-ke/user-guide.md)里快速开始开头的提示词。

## 文档

| 文档 | 内容 |
|---|---|
| [SKILL.md](SKILL.md) | agent 需要的内容：什么时候用、初始化、就绪检查、必须遵守的规则。 |
| [命令行就绪检查](references/zh-CN/cli-readiness.md) | PowerShell 版的就绪检查脚本；卸载旧一代 npm 包的办法。 |
| [企业版模式](references/zh-CN/enterprise-mode.md) | 初始化、四档角色与权限、快照迁移、daemon、蓝图与分析器。 |
| [导入与快照](references/zh-CN/import-and-snapshots.md) | 数据目录、导入任务、本体可视化、前端分析与多仓聚合。 |
| [本体模型](references/zh-CN/ontology-model.md) | 对象类型、链接与动作。 |
| [命令参考](references/zh-CN/commands.md) | `query`、`count`、`link`、`action` 等命令及其参数。 |
| [分析指南](references/zh-CN/analysis-guide.md) | 按任务组织的工作流，以及技术限制。 |
| [English documentation](README.md) | The same documents in English. |

## 许可证

本 skill 按 [Apache 2.0](../../LICENSE) 授权。只有这个 skill 是开源的：它依赖的 `ke` 命令行不开源，按 ASDM KE 个人版许可提供。
