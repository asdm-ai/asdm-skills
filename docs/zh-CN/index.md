# asdm-skills 文档

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/index.md) ｜ 中文

asdm-skills 是 asdm.ai 官方发布的 agent skill 集合。一个 skill 是一个带 `SKILL.md` 的目录，`SKILL.md` 告诉 agent 什么时候使用它、要遵守哪些规则；集合里的每个 skill 还自带一条做实际工作的命令行，所以在脚本或终端里用、不用 agent，它同样有用。各个 skill 互不依赖，单独安装、单独发布。
## 各个 skill 的使用手册

| Skill | What it does | Its guide |
|---|---|---|
| [`azure-devops-skill`](../../skills/azure-devops-skill/) | 用一套命令行操作云端的 Azure DevOps Services 与本地部署的 Azure DevOps Server：拉取请求与分支策略、流水线及其运行、仓库、分支与文件、工作项、服务连接和代理池。 | [User guide](azure-devops/user-guide.md) |
| [`asdm-backlogs-skill`](../../skills/asdm-backlogs-skill/) | 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：需求、特性、任务、步骤的状态、花费的时间与依赖，记在作为事实来源的跟踪库里，另有计划、经 Git 同步的账本与本地看板。 | [User guide](asdm-backlogs/user-guide.md) |

每份手册从安装讲到第一条命令，之后作为这个 skill 日常使用的参考：快速开始、配置说明、基本指令、使用场景与常见问题。

## 各个 skill 通用的页面

- [安装、版本与更新](install.md)——四种安装渠道、安装时固定版本、运行命令行、升级到新版本，以及在哪里获取帮助。

## 文档怎样组织

每个页面都有英文与中文两份，放在 `en-US/` 与 `zh-CN/` 下同样的深度；每页的第一行在两种语言之间切换。一个 skill 的命令参考放在它自己目录下的 `references/` 里，由它的说明文档和这里的使用手册链接过去。agent 要遵守的规则写在各个 skill 的 `SKILL.md` 里。

[仓库说明](../../README.zh-CN.md)简要介绍这个集合；[贡献指南](../../CONTRIBUTING.md)说明怎样新增 skill、怎样发布。
