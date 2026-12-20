# azure-devops-skill / Azure DevOps Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](README.md) ｜ 中文

用一套命令行操作 Azure DevOps Services（云端）与 Azure DevOps Server（本地部署）：拉取请求及其策略、流水线及其运行、仓库、工作项、服务连接和代理池。它直接调用 REST 接口，除了 Node.js 什么都不需要，在 `az devops` 扩展连不上的地方同样可用。

## 要求

- Node.js 20 或更高版本。
- 能访问组织或服务器。
- 每个要使用的目标各有一个个人访问令牌。

## 安装

**从本仓库：** 在原位置运行入口脚本，或者把 `bin` 目录加入 `PATH`：

```bash
node skills/azure-devops-skill/scripts/asdm-ado.mjs --help
skills/azure-devops-skill/bin/asdm-ado --help
```

**用 skill 安装工具：** 本 skill 遵循 [Agent Skills 规范](https://agentskills.io)，安装工具可以为你的 agent 放一份副本：

```bash
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
```

npm 与插件市场的安装方式见[仓库说明](../../README.zh-CN.md)；各种安装渠道、配置以及按场景查命令见[使用手册](../../docs/zh-CN/azure-devops/user-guide.md)。

## 配置

skill 从环境变量或 `.env` 形式的文件读取配置，不在命令行上询问。云端最简配置如下，保存为 `~/.asdm/azure-devops.env`（或在 shell 里导出）：

```sh
ADO_TARGET=cloud
ADO_CLOUD_PAT=<personal access token>
ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
ADO_CLOUD_PROJECT=<project>
```

用服务器时，改为集合地址和服务器一侧的变量：

```sh
ADO_TARGET=server
ADO_SERVER_PAT=<personal access token>
ADO_SERVER_URL=https://<server>/<collection>
```

不要把这些文件放进任何仓库。全部变量（代理、输出、等待与重试的设置）见[环境与目标](references/zh-CN/environment.md)。[安全](references/zh-CN/security.md) 说明如何按环境变量的名称传递机密（`@env:NAME`）。

## 快速上手

想让 agent 带着走完这些步骤，复制[使用手册](../../docs/zh-CN/azure-devops/user-guide.md)快速开始开头的那段提示词。

```bash
asdm-ado env                                     # 设置了什么，来自哪里
asdm-ado doctor --project <project>               # 连通性、身份、项目访问权限
asdm-ado whoami                                  # 令牌对应的身份
asdm-ado pr list --repo <repo> -o table          # 仓库里活跃的拉取请求
asdm-ado pipeline runs list --id <pipeline> --top 3 -o table
```

一次经由拉取请求的改动：

```bash
asdm-ado branch create --repo <repo> --name feature/example
asdm-ado file push --repo <repo> --branch feature/example --message "Example" --add README.md
asdm-ado pr create --repo <repo> --source feature/example --target-branch main --title "Example"
asdm-ado pr policy wait --id <pullRequestId>
```

## 文档

| 文档 | 内容 |
|---|---|
| [命令](references/zh-CN/commands.md) | 全部命令的参数与退出码。 |
| [环境与目标](references/zh-CN/environment.md) | 变量、读取位置、两个目标。 |
| [云端与服务器](references/zh-CN/cloud-vs-server.md) | 两种产品相同的规则与三处差异。 |
| [拉取请求流程](references/zh-CN/pull-request-flow.md) | 一次改动的命令顺序与要遵守的规则。 |
| [流水线操作](references/zh-CN/pipeline-operations.md) | 创建、授权、触发与读取流水线。 |
| [分支策略](references/zh-CN/branch-policies.md) | 生成验证、审阅人数及其他类型的策略。 |
| [证据与输出](references/zh-CN/evidence-and-output.md) | 输出格式、`--query`、结果归档。 |
| [安全](references/zh-CN/security.md) | 保护凭据的规则。 |
| [故障处理](references/zh-CN/troubleshooting.md) | 每条错误消息及处理办法。 |
| [English documentation](README.md) | The same documents in English. |

## 许可证

[Apache 2.0](../../LICENSE)。内置的 JMESPath 库列在 [NOTICE](../../NOTICE) 里。
