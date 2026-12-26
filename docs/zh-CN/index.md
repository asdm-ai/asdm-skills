# asdm-skills 文档

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/index.md) ｜ 中文

asdm-skills 是 asdm.ai 官方发布的 agent skill 集合。一个 skill 是一个带 `SKILL.md` 的目录，`SKILL.md` 告诉 agent 什么时候使用它、要遵守哪些规则；集合里有的 skill 自带做实际工作的命令行，所以在脚本或终端里用、不用 agent，它同样有用；另一些 skill 引导 agent 使用另行安装的命令行。各个 skill 互不依赖，单独安装、单独发布。
## 各个 skill 的使用手册

| Skill | What it does | Its guide |
|---|---|---|
| [`azure-devops-skill`](../../skills/azure-devops-skill/) | 用一套命令行操作云端的 Azure DevOps Services 与本地部署的 Azure DevOps Server：拉取请求与分支策略、流水线及其运行、仓库、分支与文件、工作项、服务连接和代理池。 | [User guide](azure-devops/user-guide.md) |
| [`asdm-backlogs-skill`](../../skills/asdm-backlogs-skill/) | 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：需求、特性、任务、步骤的状态、花费的时间与依赖，记在作为事实来源的跟踪库里，另有计划、经 Git 同步的账本与本地看板。 | [User guide](asdm-backlogs/user-guide.md) |
| [`asdm-ke-skill`](../../skills/asdm-ke-skill/) | 引导 AI coding agent 用 ASDM KE 的 `ke` 命令行查询 Java 与前端代码库的代码本体：调用链与反向调用链、变更影响分析、数据库表及其与实体、MyBatis Mapper 的映射，前端的组件、路由、Store 与 API 调用点。本 skill 自身不带命令行；`ke` 需要从 asdm.ai 用户中心另行安装。 | [User guide](asdm-ke/user-guide.md) |

每份手册从安装讲到第一条命令，之后作为这个 skill 日常使用的参考：快速开始、配置说明、基本指令、使用场景与常见问题。

## 由 agent 引导安装

想让 agent 带着你完成安装、配置与最初的几步，把下面这段提示词复制到你用的 agent 的对话框里——CodeBuddy、Claude Code 或其他 agent 都可以。它对这个集合里的每个 skill 都适用：agent 问你需要哪个 skill，把它装好，引导你完成这个 skill 需要的配置，检查它能不能用，再教你基本的用法。各个 skill 的使用手册里另有针对该 skill、更详细的提示词。

```text
请帮我安装并配置 asdm-skills 里的 skill，然后教我怎样使用它们。一步一步来，每一步都等我回答，不要猜任何值。

1. 问我需要哪个 skill（除非我的任务已经说明）：操作 Azure DevOps（云端或本地部署的服务器）用 azure-devops-skill，跟踪工作区里的需求套件用 asdm-backlogs-skill，查询 Java 或前端代码库的代码本体用 asdm-ke-skill，也可以都要。检查是否安装了 Node.js（node --version）：azure-devops-skill 需要 20 或更高版本，asdm-backlogs-skill 需要 22.13 或更高版本，asdm-ke-skill 需要 18 或更高版本。
2. 为你自己安装每个 skill：npx skills add asdm-ai/asdm-skills --skill <skill> -a <你的 agent 名称> -y——然后阅读每个已安装 skill 的 SKILL.md，此后遵守其中的规则。skill 的命令行是它 scripts 目录里的入口脚本（azure-devops-skill 是 asdm-ado.mjs，asdm-backlogs-skill 是 asdm-backlogs.mjs），用 Node.js 运行它，并告诉我它的路径。asdm-ke-skill 自身不带命令行：它引导你，需要由我自己安装的 ke 命令行（见下一步）。
3. 引导我完成每个 skill 的配置；不要在对话里向我要任何密钥。
   - azure-devops-skill：问我使用哪个目标——云端的 Azure DevOps Services 还是本地部署的 Azure DevOps Server——、组织或服务器的地址，以及项目。让我把变量写进文件 ~/.asdm/azure-devops.env（只有我自己的账号能读，放在所有仓库之外），或在 shell 里导出：云端写 ADO_TARGET、ADO_CLOUD_PAT、ADO_CLOUD_ORG_URL 与 ADO_CLOUD_PROJECT；服务器写 ADO_TARGET、ADO_SERVER_PAT、ADO_SERVER_URL 与 ADO_SERVER_PROJECT。
   - asdm-backlogs-skill：问我工作区根目录在哪里——含有管理区 .asdm 的目录，.asdm 是一个独立的 Git 仓库；只有在我同意后才建 .asdm 目录——以及文档用哪种工作语言：zh-CN 或 en-US。然后在这个目录里用命令行运行：init --lang <我选的语言>。
   - asdm-ke-skill：这个 skill 需要 ke 命令行（0.3.16 或更高版本），它不在 npm 上发布。ke 没有安装或版本过低时，不要自行安装或升级，也不要替我签发或填写票据：让我到 https://account.asdm.ai 注册并登录，打开控制台的「KE 个人版」页面，在「一条命令安装」里点「复制命令」，把命令粘贴到终端执行，然后等我确认。
4. 检查一切是否可用，用平实的语言解释结果，帮我解决没通过的地方：azure-devops-skill 运行 asdm-ado env、asdm-ado whoami 与 asdm-ado doctor；asdm-backlogs-skill 给我看 init 建出了什么，并运行 asdm-backlogs check；asdm-ke-skill 运行 ke --version 与 ke server status。
5. 教我基本的用法。azure-devops-skill：先读后写（asdm-ado project list --output table 与 asdm-ado pr list --repo <仓库> --output table），用 --dry-run 预演一次写入，只有在我要求时才真正执行写入或完成拉取请求的合并。asdm-backlogs-skill：用 req create 创建第一个需求，用 sync 登记它，再说明 next、status 与 board 怎样用。asdm-ke-skill：运行就绪检查与 ke server status，用 ke import start --repo <我的仓库的绝对路径> 构建本体，固定快照，再用 ke link calledBy 给我看第一条反向调用链。最后告诉我各个 skill 的使用手册在仓库的文档里（https://github.com/asdm-ai/asdm-skills，docs/ 目录下）。
```

## 各个 skill 通用的页面

- [安装、版本与更新](install.md)——四种安装渠道、安装时固定版本、运行命令行、升级到新版本，以及在哪里获取帮助。

## 文档怎样组织

每个页面都有英文与中文两份，放在 `en-US/` 与 `zh-CN/` 下同样的深度；每页的第一行在两种语言之间切换。一个 skill 的命令参考放在它自己目录下的 `references/` 里，由它的说明文档和这里的使用手册链接过去。agent 要遵守的规则写在各个 skill 的 `SKILL.md` 里。

[仓库说明](../../README.zh-CN.md)简要介绍这个集合；[贡献指南](../../CONTRIBUTING.md)说明怎样新增 skill、怎样发布。
