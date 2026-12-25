---
name: azure-devops-skill
description: Operate Azure DevOps Services (cloud) and Azure DevOps Server (on-premises) with one command line that calls the REST APIs directly. Use when the user asks to create, inspect, update or complete pull requests; manage reviewers, votes, branch policies and policy evaluations; create, run, wait for, cancel or re-run pipelines and read their timelines, logs, artifacts and test summaries; manage repositories, branches, files, work items, service connections or agent pools; or when a task mentions Azure DevOps, Azure DevOps Server, TFS, az devops, a pull request, a pipeline, a branch policy or a personal access token.
license: Apache-2.0
compatibility: Requires Node.js 20 or later, network access to Azure DevOps Services or Azure DevOps Server, and a personal access token (PAT).
metadata:
  author: asdm-ai
  version: "0.1.20261225-1"
allowed-tools: Bash(node:*), Read
---

# Azure DevOps Skill

## When to use / 使用时机

**English.** Use this skill for any operation on Azure DevOps Services or Azure DevOps Server: pull requests, branch policies, pipelines and their runs, repositories, work items, service connections and agent pools. It talks to the REST APIs of both products with the same commands, so it also works on an on-premises server where the `az devops` extension cannot connect.

**中文。** 凡是操作 Azure DevOps（云端）或 Azure DevOps Server（本地部署）的任务都可以使用本 skill：拉取请求、分支策略、流水线及其运行、仓库、工作项、服务连接、代理池。它用同一套命令调用两种产品的 REST 接口，因此在 `az devops` 扩展无法连接的本地部署服务器上同样可用。

## Before the first command / 第一条命令之前

**English.** The target (`cloud` or `server`), its address and a personal access token come from environment variables such as `ADO_TARGET`, `ADO_CLOUD_PAT` and `ADO_CLOUD_ORG_URL` — never from the command line. Run `asdm-ado env` to see what is set and `asdm-ado doctor` to check connectivity, identity and access to the project. [Environment and targets](references/en-US/environment.md) lists every variable and where it may be stored.

**中文。** 目标（`cloud` 或 `server`）、它的地址和个人访问令牌都来自环境变量（如 `ADO_TARGET`、`ADO_CLOUD_PAT`、`ADO_CLOUD_ORG_URL`），不从命令行读取。用 `asdm-ado env` 查看已设置的内容，用 `asdm-ado doctor` 检查连通性、身份和项目访问权限。[环境与目标](references/zh-CN/environment.md) 列出全部变量及可存放的位置。

## Command line / 命令行

Run the entry script with Node.js and pass a command group, a command and its options. `asdm-ado` below stands for `node skills/azure-devops-skill/scripts/asdm-ado.mjs`, or for `skills/azure-devops-skill/bin/asdm-ado` in a checkout.
用 Node.js 运行入口脚本，依次给出命令分组、命令和参数。下文的 `asdm-ado` 指 `node skills/azure-devops-skill/scripts/asdm-ado.mjs`，在仓库检出中也可以用 `skills/azure-devops-skill/bin/asdm-ado`。

```bash
asdm-ado --help                                   # every command group / 全部命令分组
asdm-ado <group> <command> --help                 # the options of one command / 某条命令的参数
asdm-ado pr show --id 123 --output table
asdm-ado pipeline runs list --id 3 --top 5 --query '[].{id:id,result:result}' -o tsv
```

Common options / 通用参数：`--target cloud|server`, `--project NAME`, `--output json|tsv|table` (`-o`), `--query JMESPATH`, `--verbose`, `--dry-run` (write commands), `--env-file PATH`.

## Command groups / 命令分组

Every command with its options is listed in [commands](references/en-US/commands.md) / [命令](references/zh-CN/commands.md).

| Group / 分组 | Commands / 命令 | Read about it / 详细说明 |
|---|---|---|
| `env`, `whoami`, `doctor` | variables, identity, checks of the target / 变量、身份、目标检查 | [environment](references/en-US/environment.md) |
| `rest`, `project` | any REST API; projects / 任意接口；项目 | [commands](references/en-US/commands.md) |
| `repo`, `branch`, `file`, `item`, `commit` | repositories, branches, files, commits / 仓库、分支、文件、提交 | [commands](references/en-US/commands.md) |
| `pr` | create, show, list, update, policy, reviewer, vote, thread | [pull request flow](references/en-US/pull-request-flow.md) |
| `policy` | branch policies: list, show, types, build, reviewers, update, delete, create / 分支策略 | [branch policies](references/en-US/branch-policies.md) |
| `pipeline` | definitions, variables, authorization, runs, timeline, logs, artifacts, test summary / 定义、变量、授权、运行、时间线、日志、制品、测试汇总 | [pipeline operations](references/en-US/pipeline-operations.md) |
| `pool`, `agent`, `queue` | agent pools, agents, queues / 代理池、代理、队列 | [commands](references/en-US/commands.md) |
| `workitem`, `boards` | work items and WIQL queries / 工作项与 WIQL 查询 | [commands](references/en-US/commands.md) |
| `endpoint` | service connections / 服务连接 | [commands](references/en-US/commands.md) |

## Rules the agent must follow / agent 必须遵守的规则

1. **Targets and credentials come from the environment.** Never put a token or password on a command line, in a log or in a file; pass secret values as `@env:VARIABLE_NAME`. See [security](references/en-US/security.md).
   **目标与凭据来自环境变量。** 不得把令牌或密码写在命令行、日志或文件里；机密取值用 `@env:变量名` 传递。见[安全](references/zh-CN/security.md)。
2. **Show the target before writing.** Before any write command, report the target (`cloud` or `server`), the project and the signed-in identity; run with `--dry-run` first when the user is not explicit about the change.
   **写入之前先说明目标。** 执行写命令前报告目标、项目与当前身份；用户没有明确要求改动时，先用 `--dry-run` 演练。
3. **Pull requests are queried, not merged, by default.** Complete a pull request only when the user explicitly asks for it: `pr update --status completed --wait`.
   **拉取请求默认只查询和等待。** 只有用户明确要求时才执行合并：`pr update --status completed --wait`。
4. **An unknown outcome is not retried blindly.** When a write command fails with a network error (exit code `6`), check the current state with a read command before sending it again.
   **结果未知时不盲目重发。** 写命令遇到网络错误（退出码 `6`）时，先用读取命令确认现状。
5. **The two targets are not guessed about.** The skill applies the rules that are the same on both and handles their differences itself; read [cloud and server](references/en-US/cloud-vs-server.md) when a result surprises you, and the [verification record](references/en-US/verification-record.md) for what was run on real targets.
   **两个目标的差别由 skill 处理。** 两端相同的规则和两端的差异都已落实在代码里；结果出乎意料时读[云端与服务器](references/zh-CN/cloud-vs-server.md)，在真实目标上运行过什么见[验证记录](references/zh-CN/verification-record.md)。
6. **Keep evidence as it was produced.** Archive the stdout of a command with its exit code; use `--query` and `-o tsv` to keep the columns that matter. See [evidence and output](references/en-US/evidence-and-output.md).
   **按原样保存证据。** 归档命令的标准输出与退出码；用 `--query` 和 `-o tsv` 只留要紧的列。见[证据与输出](references/zh-CN/evidence-and-output.md).

## Typical flows / 典型流程

- A change through a pull request: branch → `file push` → `pr create` → `pr policy wait` → read the evaluations and the run they launched → complete on request. See [pull request flow](references/en-US/pull-request-flow.md).
- A pipeline: push the YAML → `pipeline create` (authorizes the queue on both targets) → `pipeline run --wait` → `pipeline timeline`, `pipeline logs get --task`, `pipeline artifacts`. See [pipeline operations](references/en-US/pipeline-operations.md).
- Something failed: [troubleshooting](references/en-US/troubleshooting.md) lists every message and what to do.

- 经拉取请求的改动：建分支 → `file push` → `pr create` → `pr policy wait` → 读评估及其触发的运行 → 按要求完成。见[拉取请求流程](references/zh-CN/pull-request-flow.md)。
- 流水线：推送 YAML → `pipeline create`（两端都会为队列授权）→ `pipeline run --wait` → `pipeline timeline`、`pipeline logs get --task`、`pipeline artifacts`。见[流水线操作](references/zh-CN/pipeline-operations.md)。
- 出了问题：[故障处理](references/zh-CN/troubleshooting.md) 列出每条消息及处理办法。

## Exit codes / 退出码

`0` success; `1` the operation failed; `2` invalid arguments; `3` a required environment variable is missing; `4` authentication or permission failed; `5` a wait timed out; `6` a write request hit a network error and its outcome is unknown.
`0` 成功；`1` 操作失败；`2` 参数错误；`3` 缺少必需的环境变量；`4` 认证或权限不足；`5` 等待超时；`6` 写请求遇到网络错误、结果未知。
