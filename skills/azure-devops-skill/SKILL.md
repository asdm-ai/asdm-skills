---
name: azure-devops-skill
description: Operate Azure DevOps Services (cloud) and Azure DevOps Server (on-premises) with one command line that calls the REST APIs directly. Use when the user asks to create, inspect, update or complete pull requests; manage reviewers, votes, branch policies and policy evaluations; create, run, wait for, cancel or re-run pipelines and read their timelines, logs, artifacts and test summaries; manage repositories, branches, files, work items, service connections or agent pools; or when a task mentions Azure DevOps, Azure DevOps Server, TFS, az devops, a pull request, a pipeline, a branch policy or a personal access token.
license: Apache-2.0
compatibility: Requires Node.js 20 or later, network access to Azure DevOps Services or Azure DevOps Server, and a personal access token (PAT).
metadata:
  author: asdm-ai
  version: "0.1.0-dev"
allowed-tools: Bash(node:*), Read
---

# Azure DevOps Skill

## When to use / 使用时机

**English.** Use this skill for any operation on Azure DevOps Services or Azure DevOps Server: pull requests, branch policies, pipelines and their runs, repositories, work items, service connections and agent pools. It talks to the REST APIs of both products with the same commands, so it also works on an on-premises server where the `az devops` extension cannot connect.

**中文。** 凡是操作 Azure DevOps（云端）或 Azure DevOps Server（本地部署）的任务都可以使用本 skill：拉取请求、分支策略、流水线及其运行、仓库、工作项、服务连接、代理池。它用同一套命令调用两种产品的 REST 接口，因此在 `az devops` 扩展无法连接的本地部署服务器上同样可用。

## Command line / 命令行

Run the entry script with Node.js and pass a command group, a command and its options.
用 Node.js 运行入口脚本，依次给出命令分组、命令和参数。

```bash
node skills/azure-devops-skill/scripts/ado.mjs <group> <command> [options]
node skills/azure-devops-skill/scripts/ado.mjs --version
node skills/azure-devops-skill/scripts/ado.mjs --help
```

| Group / 分组 | Commands / 命令 |
|---|---|
| `env` | `env`, `whoami`, `doctor` |
| `rest`, `project` | call any API; `list`, `show` |
| `repo`, `branch` | `list`, `show`, `create`, `delete` |
| `file`, `item`, `commit` | `push`, `get`, `list` |
| `pr` | `create`, `show`, `list`, `update`, `policy`, `reviewer`, `vote`, `thread` |
| `policy` | `list`, `show`, `types`, `build`, `reviewers`, `update`, `delete`, `create` |
| `pipeline` | `list`, `show`, `create`, `update`, `delete`, `authorize`, `resource`, `variable`, `run`, `runs`, `wait`, `cancel`, `rerun`, `timeline`, `logs`, `artifacts`, `artifact`, `test-summary` |
| `pool`, `agent`, `queue` | `list`, `show`, `create`, `delete` |
| `workitem`, `boards` | `types`, `show`, `create`, `update`, `delete`, `query` |
| `endpoint` | `list`, `show`, `create`, `delete` |

Common options / 通用参数：`--target cloud|server`, `--project`, `--output json|tsv|table`, `--query`, `--verbose`. Every write command accepts `--dry-run`.
每个写命令都支持 `--dry-run`（只显示将要发出的请求）。

## Rules the agent must follow / agent 必须遵守的规则

1. **Targets and credentials come from the environment.** Never put a token or password on a command line, in a log or in a file; pass secret values as `@env:VARIABLE_NAME`. See `references/environment.md`.
   **目标与凭据来自环境变量。** 不得把令牌或密码写在命令行、日志或文件里；机密取值用 `@env:变量名` 传递。
2. **Show the target before writing.** Before any write command, report the target (`cloud` or `server`), the project and the signed-in identity; run with `--dry-run` first when the user is not explicit about the change.
   **写入之前先说明目标。** 执行写命令前报告目标、项目与当前身份；用户没有明确要求改动时，先用 `--dry-run` 演练。
3. **Pull requests are queried, not merged, by default.** Complete a pull request only when the user explicitly asks for it.
   **拉取请求默认只查询和等待。** 只有用户明确要求时才执行合并。
4. **An unknown outcome is not retried blindly.** When a write request fails with a network error (exit code `6`), check the current state with a read command before sending it again.
   **结果未知时不盲目重发。** 写请求遇到网络错误（退出码 `6`）时，先用读取命令确认现状。

## Exit codes / 退出码

`0` success; `1` the operation failed; `2` invalid arguments; `3` a required environment variable is missing; `4` authentication or permission failed; `5` a wait timed out; `6` a write request hit a network error and its outcome is unknown.
`0` 成功；`1` 操作失败；`2` 参数错误；`3` 缺少必需的环境变量；`4` 认证或权限不足；`5` 等待超时；`6` 写请求遇到网络错误、结果未知。
