# 环境与目标

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/environment.md) ｜ 中文

skill 从不在命令行上要地址或凭据：一切都来自变量。本页列出这些变量，说明它们从哪里读取，以及两个目标中如何选定一个。

## 目标

目标要么是云端（`cloud`，Azure DevOps Services），要么是服务器（`server`，Azure DevOps Server）。两个目标的变量各有名字，所以同一个环境里可以同时放两者。一次调用使用的目标按下面的顺序确定：

1. 命令行上的 `--target cloud` 或 `--target server`；
2. 变量 `ADO_TARGET`；
3. 都没有——除 `env` 外的每条命令都以退出码 `3` 停止，并指出缺少的变量。

## 变量

### 目标

| 变量 | 必填 | 含义 |
|---|---|---|
| `ADO_TARGET` | 是，或用 `--target` | `cloud` 或 `server`。 |

### 云端

| 变量 | 必填 | 含义 |
|---|---|---|
| `ADO_CLOUD_PAT` | `cloud` 目标必填 | 个人访问令牌。 |
| `ADO_CLOUD_ORG_URL` | `cloud` 目标必填 | `https://dev.azure.com/<organization>`。 |
| `ADO_CLOUD_PROJECT` | 否 | 没给 `--project` 时命令使用的项目。 |
| `ADO_CLOUD_PROXY` | 否 | 只用于这个目标的代理。 |

### 服务器

| 变量 | 必填 | 含义 |
|---|---|---|
| `ADO_SERVER_PAT` | `server` 目标必填 | 个人访问令牌。 |
| `ADO_SERVER_URL` | `server` 目标必填 | 集合地址 `https://<server>/<collection>`。 |
| `ADO_SERVER_PROJECT` | 否 | 没给 `--project` 时命令使用的项目。 |
| `ADO_SERVER_PROXY` | 否 | 只用于这个目标的代理。 |
| `ADO_SERVER_USERNAME`、`ADO_SERVER_PASSWORD` | 否 | `git` 访问服务器时使用的账号；skill 本身不使用它们。 |

### 代理

| 变量 | 含义 |
|---|---|
| `ADO_PROXY` | 两个目标共用的代理；对各自的目标，`ADO_CLOUD_PROXY` 或 `ADO_SERVER_PROXY` 优先。 |
| `ADO_PROXY_USERNAME`、`ADO_PROXY_PASSWORD` | 代理的登录账号。 |
| `ADO_NO_PROXY` | 逗号分隔的直连地址：完整名称、以点开头的域，或 `*`。 |

代理地址以 `http://`、`https://` 或 `socks5://` 开头。两种通道都是内置的，不需要其他软件。

### 行为

| 变量 | 默认值 | 含义 |
|---|---|---|
| `ADO_OUTPUT` | `json` | 输出格式：`json`、`tsv` 或 `table`。 |
| `ADO_REQUEST_TIMEOUT` | `60` | 单次请求允许的秒数。 |
| `ADO_POLL_INTERVAL` | `5` | 等待时两次读取之间的秒数。 |
| `ADO_POLL_TIMEOUT` | `900` | 一次等待允许的秒数。 |
| `ADO_MAX_RETRIES` | `3` | 读请求遇到网络错误或 429/5xx 应答后的重试次数。 |
| `ADO_VERBOSE` | `false` | `true` 时在标准错误上记录每个请求。 |

## 取值从哪里来

一个变量可以在多处设置；多处都设置时，下列清单里靠前的优先：

1. 进程的实际环境变量；
2. `--env-file` 指定的文件；
3. 工作区根目录的 `.env.local`；
4. 工作区根目录的 `.env`；
5. 用户级文件 `~/.asdm/azure-devops.env`。

不带 `--env-file` 时读取工作区的两个文件；带 `--env-file` 时由它代替这两个文件。工作区根目录是从当前目录向上最近的、含 `.asdm` 目录的那一层；没有这样的目录时是 `git` 仓库的顶层目录；两者都没有时就是当前目录本身。

文件里每行一个 `NAME=value`。引号可有可无，`#` 开始注释，允许 `export` 前缀，不做任何展开。

运行 `asdm-ado env` 可以看到每个变量来自哪里；除内置默认值外它不打印取值。

## 两个占位地址的示例

云端，写在用户级文件里：

```sh
ADO_TARGET=cloud
ADO_CLOUD_PAT=<personal access token>
ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
ADO_CLOUD_PROJECT=<project>
```

服务器，写在某个工作区的 `.env.local` 里：

```sh
ADO_TARGET=server
ADO_SERVER_PAT=<personal access token>
ADO_SERVER_URL=https://<server>/<collection>
ADO_SERVER_PROJECT=<project>
```

用 `--target` 只改变本次调用的目标，其余变量留在原处。把 `.env`、`.env.local` 和 `azure-devops.env` 加进 `.gitignore`，不要把它们放进仓库，并把文件权限限制为自己的账号。工作区文件没有被忽略时 `asdm-ado doctor` 会提示。凭据方面的规则见[安全](security.md)。
