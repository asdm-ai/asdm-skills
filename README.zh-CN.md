<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](README.md) ｜ 中文

[![CI](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Release workflow](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml) [![npm](https://img.shields.io/npm/v/@asdm-ai/asdm-skills?logo=npm)](https://www.npmjs.com/package/@asdm-ai/asdm-skills) [![GitHub release](https://img.shields.io/github/v/release/asdm-ai/asdm-skills?label=release)](https://github.com/asdm-ai/asdm-skills/releases) [![Node.js](https://img.shields.io/node/v/@asdm-ai/asdm-skills?logo=node.js)](package.json)
[![License](https://img.shields.io/github/license/asdm-ai/asdm-skills)](LICENSE) [![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8a2be2?logo=github)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Agent Skills](https://img.shields.io/badge/Agent%20Skills-open%20specification-blue)](https://agentskills.io) [![DCO](https://img.shields.io/badge/DCO-signed%20commits-blue)](CONTRIBUTING.md)

# asdm-skills 仓库

asdm.ai 官方发布的 agent skill 集合。每个 skill 是一个带 `SKILL.md` 的目录，遵循 [Agent Skills 开放规范](https://agentskills.io)，可以安装到支持该规范的任何 agent。整个仓库也是一个插件，通过插件市场安装时会装上全部 skill。

## Skill 列表

| Skill | 功能 |
|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | 用一套命令行操作云端的 Azure DevOps Services 与本地部署的 Azure DevOps Server：拉取请求与分支策略、流水线及其运行、仓库、分支与文件、工作项、服务连接和代理池。直接调用 REST 接口，除了 Node.js 什么都不需要，在 `az devops` 扩展连不上的地方同样可用。 |
| [`asdm-backlogs-skill`](skills/asdm-backlogs-skill/) | 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：需求、特性、任务、步骤的编号，文档与跟踪库之间保持一致的状态，计划，以及经 Git 同步跟踪数据的账本。它使用 Node.js 自带的 SQLite，因此需要 Node.js 22.13 或更高版本，没有第三方依赖。 |

## 快速开始

1. **准备。** Node.js 20 或更高版本；Azure DevOps 组织或服务器的个人访问令牌；下面这种安装方式需要能访问 GitHub（走 npm 镜像也可以，见使用手册）。

2. **安装**：把 skill 装进当前项目：

   ```bash
   npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
   ```

   安装工具会询问 skill 装给哪个 agent；`-a <agent>` 在命令里直接回答，`-g` 则改装到用户目录。npm 包与 CodeBuddy、Claude Code 两个插件市场的安装方式见使用手册。

3. **配置。** skill 从环境变量读取目标、地址和令牌，不在命令行上询问。云端最简配置如下，保存为 `~/.asdm/azure-devops.env`（或在 shell 里导出）：

   ```sh
   ADO_TARGET=cloud
   ADO_CLOUD_PAT=<personal access token>
   ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
   ADO_CLOUD_PROJECT=<project>
   ```

   不要把这个文件放进任何仓库。

4. **运行第一条命令。** 安装工具的汇总里写着 skill 的目录；以 CodeBuddy 为 agent 时，它在项目的 `.codebuddy/skills/azure-devops-skill/` 下：

   ```bash
   node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version
   node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs env
   node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs whoami
   ```

   使用手册里把这条命令行称为 `asdm-ado`。任务里提到 Azure DevOps 时，agent 会自行选用这个 skill；它届时遵守的规则写在 skill 的 `SKILL.md` 里。

## 文档

其余内容都在[使用手册](docs/zh-CN/user-guide.md)里：各种安装渠道、固定版本、全部环境变量及其可存放的位置、第一条读取命令与写命令、按场景查命令、输出与退出码、云端与服务器的差异，以及常见问题。skill 自己的[说明文档](skills/azure-devops-skill/README.zh-CN.md)指向每条命令的参考文档。

## 参与贡献

见[贡献指南](CONTRIBUTING.md)。每个提交都要带签署声明（`git commit -s`）；发布流程也写在贡献指南里。

## 安全问题

请勿公开报告安全问题，报告方式见[安全政策](SECURITY.md)。

## 许可证

[Apache 2.0](LICENSE)。第三方声明见 [NOTICE](NOTICE)。
