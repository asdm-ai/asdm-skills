<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](README.md) ｜ 中文

[![CI](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Release workflow](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml) [![npm](https://img.shields.io/npm/v/@asdm-ai/asdm-skills?logo=npm)](https://www.npmjs.com/package/@asdm-ai/asdm-skills) [![GitHub release](https://img.shields.io/github/v/release/asdm-ai/asdm-skills?label=release)](https://github.com/asdm-ai/asdm-skills/releases) [![Node.js](https://img.shields.io/node/v/@asdm-ai/asdm-skills?logo=node.js)](package.json)
[![License](https://img.shields.io/github/license/asdm-ai/asdm-skills)](LICENSE) [![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8a2be2?logo=github)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Agent Skills](https://img.shields.io/badge/Agent%20Skills-open%20specification-blue)](https://agentskills.io) [![DCO](https://img.shields.io/badge/DCO-signed%20commits-blue)](CONTRIBUTING.md)
# asdm-skills 仓库

asdm.ai 官方发布的 agent skill 集合。一个 skill 是一个带 `SKILL.md` 的目录，遵循 [Agent Skills 开放规范](https://agentskills.io)：`SKILL.md` 告诉 agent 什么时候使用它、要遵守哪些规则。集合里有的 skill 自带做实际工作的命令行，所以在脚本或终端里用、不用 agent，它同样有用；另一些 skill 引导 agent 使用另行安装的命令行，并写明怎样获取它。每个 skill 可以单独安装；整个仓库也是一个插件，通过插件市场安装时会装上全部 skill。

本说明介绍这个集合：每个 skill 做什么、怎样选择与安装、它的文档在哪里。某个 skill 的快速开始、配置与命令写在它自己的说明文档里。

## Skill 列表

| Skill | 功能 | 需要 | 文档 |
|---|---|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | 用一套命令行操作云端的 Azure DevOps Services 与本地部署的 Azure DevOps Server：拉取请求与分支策略、流水线及其运行、仓库、分支与文件、工作项、服务连接和代理池。直接调用 REST 接口，在 `az devops` 扩展连不上的地方也能用。 | Node.js 20 或更高版本；组织或服务器的个人访问令牌 | [说明文档](skills/azure-devops-skill/README.zh-CN.md)：安装、配置与快速开始；[使用手册](docs/zh-CN/azure-devops/user-guide.md)：快速开始与这个 skill 的日常使用 |
| [`asdm-backlogs-skill`](skills/asdm-backlogs-skill/) | 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：需求、特性、任务、步骤的编号；它们的状态、花费的时间与相互的依赖，记在作为事实来源的跟踪库里，文档保留可读的投影；计划；以及经 Git 同步跟踪数据的账本。附带一个本地看板，显示现在可以开始什么。 | Node.js 22.13 或更高版本；Git | [说明文档](skills/asdm-backlogs-skill/README.zh-CN.md)：安装、快速开始与全部命令 |
| [`asdm-ke-skill`](skills/asdm-ke-skill/) | 引导 AI coding agent 用 ASDM KE 的 `ke` 命令行查询 Java 与前端代码库的代码本体：调用链与反向调用链、变更影响分析、数据库表及其与实体、MyBatis Mapper 的映射，前端的组件、路由、Store 与 API 调用点。本 skill 自身不带命令行；`ke` 需要从 asdm.ai 用户中心另行安装。 | Node.js 18 或更高版本；`ke` 命令行 0.3.16 或更高版本 | [说明文档](skills/asdm-ke-skill/README.zh-CN.md)：安装、获取 `ke` 的办法、快速开始与全部命令 |

两个 skill 都只依赖 Node.js，不需要安装任何第三方包。

## 选择 skill

- **你要操作 Azure DevOps**——拉取请求、流水线、工作项，或 `az devops` 扩展连不上的服务器——并且希望脚本与 agent 共用一套命令行：[`azure-devops-skill`](skills/azure-devops-skill/README.zh-CN.md)。
- **你用文档规划工作**——用 Markdown 写在 Git 里的需求、特性、任务与步骤——并且希望由 agent 或命令行维护它们的状态、时间与依赖，并告诉你接下来可以开始什么：[`asdm-backlogs-skill`](skills/asdm-backlogs-skill/README.zh-CN.md)。
- **你想让 agent 理解大型的 Java 或前端代码库**——谁调用了某个方法、一处改动影响什么、某个实体映射哪张表、哪个页面调用哪个接口——而不必逐个文件扫描：[`asdm-ke-skill`](skills/asdm-ke-skill/README.zh-CN.md)。

两个 skill 互不依赖，可以按任意组合安装。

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

## 安装 skill

skill 用 Agent Skills 规范的安装工具安装：`--skill` 指明 skill，`-a` 指明留给哪个 agent。不带 `-a` 时安装工具会询问 agent；`-g` 表示装到用户目录而不是项目里：

```bash
npx skills add asdm-ai/asdm-skills --skill <skill> -a <agent>
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill
```

npm 包 `@asdm-ai/asdm-skills` 与两个插件市场装的是同样的文件；它们的用法和安装时固定版本的办法写在[安装、版本与更新](docs/zh-CN/install.md)里。

安装之后的事情各不相同，由每个 skill 的说明文档带过：

| 安装之后 | `azure-devops-skill` | `asdm-backlogs-skill` | `asdm-ke-skill` |
|---|---|---|---|
| 配置 | 目标、地址与个人访问令牌从环境变量读取，命令行不询问。 | 不需要配置：命令行从运行时所在的目录找到工作区。 | 不需要配置。这个 skill 需要另行安装的 `ke` 命令行，它的说明文档写明了怎样从 asdm.ai 用户中心获取。 |
| 第一条命令 | `node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs whoami` | `node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs init` | `ke server status`——`ke` 命令行的一条命令，它另行安装 |
| 命令行的路径 | agent 是 CodeBuddy 时在 `.codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs`；换成别的 agent 时，安装工具的摘要会写明目录 | 同理在 `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs` | 没有自己的命令行：agent 运行的是装在仓库之外的 `ke` |

任务与 `SKILL.md` 里的描述相符时，agent 会自己选用这个 skill；它随后要遵守的规则也写在那里。

## 文档

| 文档 | 内容 |
|---|---|
| [`azure-devops-skill` 的说明文档](skills/azure-devops-skill/README.zh-CN.md) | 这个 skill 的安装、配置与快速开始，并指向每条命令的参考文档。 |
| [`asdm-backlogs-skill` 的说明文档](skills/asdm-backlogs-skill/README.zh-CN.md) | 这个 skill 的安装、快速开始、全部命令与程序库。 |
| [`asdm-ke-skill` 的说明文档](skills/asdm-ke-skill/README.zh-CN.md) | 这个 skill 的安装、获取 `ke` 命令行的办法、快速开始与参考文档。 |
| 各 skill 的 `SKILL.md` | agent 需要的内容：什么时候用这个 skill、命令与要遵守的规则。 |
| [文档索引](docs/zh-CN/index.md) | 仓库全部使用手册的索引。 |
| [安装、版本与更新](docs/zh-CN/install.md) | 各个 skill 通用：安装渠道、怎样运行命令行、安装时固定版本、升级到新版本与获取帮助。 |
| [azure-devops-skill 使用手册](docs/zh-CN/azure-devops/user-guide.md) | 这个 skill 的快速开始、配置说明、基本指令、使用场景与常见问题。 |
| [asdm-backlogs-skill 使用手册](docs/zh-CN/asdm-backlogs/user-guide.md) | 这个 skill 的快速开始、配置说明、基本指令、使用场景与常见问题。 |
| [asdm-ke-skill 使用手册](docs/zh-CN/asdm-ke/user-guide.md) | 这个 skill 的快速开始、配置说明、基本指令、使用场景与常见问题。 |
| [贡献指南](CONTRIBUTING.md) | 怎样新增 skill、仓库的约定、各项检查与发布流程。 |

每个 skill 有自己的 `CHANGELOG.md`，单独定版本、单独发布。

## 仓库结构

```
asdm-skills/
├── skills/
│   ├── azure-devops-skill/   SKILL.md、scripts/、两种语言的 references/ 与 README
│   ├── asdm-backlogs-skill/  SKILL.md、scripts/、board/、assets/ 与 README
│   └── asdm-ke-skill/        SKILL.md、两种语言的 references/、tests/ 与 README
├── docs/                     使用手册，分 en-US/ 与 zh-CN/
├── scripts/                  测试运行器、疑似凭据检查、发布与签署声明检查
├── .codebuddy-plugin/        CodeBuddy 的插件清单
├── .claude-plugin/           Claude Code 的插件清单
└── package.json              npm 包，带各条命令行的启动脚本
```

## 版本与发布

每个 skill 有自己的版本号，写在它的 `SKILL.md` 与 `CHANGELOG.md` 里，标签的形式是 `<skill>/v<版本号>`。发布按 skill 进行，由 `release.yml` 流程完成：它更新版本号、给提交打标签、写发布说明并发布 npm 包。流程写在[贡献指南](CONTRIBUTING.md)里。

## 参与贡献

见[贡献指南](CONTRIBUTING.md)。每个提交都要带签署声明（`git commit -s`）；发布流程也写在贡献指南里。

## 安全问题

请勿公开报告安全问题，报告方式见[安全政策](SECURITY.md)。

## 许可证

[Apache 2.0](LICENSE)。第三方声明见 [NOTICE](NOTICE)。
