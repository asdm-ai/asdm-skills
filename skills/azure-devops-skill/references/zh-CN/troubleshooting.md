# 故障处理

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/troubleshooting.md) ｜ 中文

每个错误都以一条消息结束命令，有帮助时还带有处理提示；退出码说明是哪一类问题。退出码见[证据与输出](evidence-and-output.md)。

## 命令没有启动

| 消息 | 含义 | 处理 |
|---|---|---|
| `missing required environment variable: ADO_TARGET`（退出码 `3`） | 没有说明目标。 | 传 `--target cloud` 或 `--target server`，或设置 `ADO_TARGET`。 |
| `The "cloud" target needs ADO_CLOUD_PAT and ADO_CLOUD_ORG_URL`（退出码 `3`） | 目标明确，但缺地址或令牌。 | 设置这两个变量；`asdm-ado env` 显示每个取值的来源。 |
| 用了 `@env:NAME` 形式的参数后出现 `missing required environment variable: NAME`（退出码 `3`） | 参数对应的变量没有设置。 | 在运行命令前把它导出到环境里。 |
| `unknown option "--..."` 或 `nothing to update`（退出码 `2`） | 参数写错了。 | 给命令加 `--help` 看参数。 |
| `is not available in this version`（退出码 `2`） | 这个版本的 skill 没有这条命令。 | `asdm-ado --help` 列出已有的命令。 |

## 服务器的应答

| 消息 | 含义 | 处理 |
|---|---|---|
| `HTTP 401`（退出码 `4`） | 令牌不被接受。 | 是否过期，或粘贴时带了换行？`asdm-ado whoami` 能读出令牌对应的身份。 |
| `HTTP 403`（退出码 `4`） | 这个身份不能这样做。 | 检查账号的权限：项目里的安全角色，或流水线使用某个资源的权限（`asdm-ado pipeline resource list`）。 |
| `HTTP 404` | 对象不存在，或这个身份看不到它。 | 检查编号与项目；`--verbose` 显示调用的地址。 |
| `endpoint delete` 返回 `HTTP 405` | 用默认的接口版本不能删除服务连接。 | 这条命令 skill 用版本 `5.0`；用 skill 而不要自己发请求。 |
| 更新策略返回 `HTTP 405` | 只发送了策略的一部分。 | 必须发送整份配置；`asdm-ado policy update` 就是这样做的。 |
| 推送或分支操作返回 `HTTP 409` | 分支在读取之后移动了，或分支已存在。 | 重新读取分支后再执行一次。 |

## 等待没有结束

| 消息 | 含义 | 处理 |
|---|---|---|
| `gave up waiting for ...`（退出码 `5`） | 操作没有及时完成。 | 用查看命令读取现状。`--timeout`（秒）或 `ADO_POLL_TIMEOUT` 可以给更多时间；完成拉取请求、以及繁忙代理上的运行都可能很慢。 |
| `pipeline X is still not authorized for the queue` | 服务器没有接受授权。 | 单独执行 `asdm-ado pipeline authorize`，然后 `asdm-ado pipeline resource list`。在服务器上，授权前排队的运行会一直等待：重新触发它。 |
| 运行一直在等代理 | 队列里没有能接手的代理。 | `asdm-ado agent list --pool <名称>`；云端用托管队列，服务器上用代理在线的队列。 |

## 网络

| 消息 | 含义 | 处理 |
|---|---|---|
| `the request failed (getaddrinfo ENOTFOUND ...)` | 地址无法解析。 | 检查 `ADO_CLOUD_ORG_URL` 或 `ADO_SERVER_URL`；服务器的地址是集合地址。 |
| `the proxy ... refused the tunnel`、`did not accept a SOCKS5 handshake` | 代理没有转发。 | 检查代理地址、协议和凭据；`ADO_NO_PROXY` 列出的地址直连。 |
| `the request timed out after N seconds` | 服务器没有应答。 | 线路慢时调高 `ADO_REQUEST_TIMEOUT`，或者查看服务器。 |
| `the request did not complete (...)`（退出码 `6`） | 写请求发出后在网络里失败。 | 重发前先用查看或列表命令读取现状。 |

## 结果看起来不对

- **列表是空的。** `--query` 在输出前生效：拉取请求没有 `name` 字段时，`asdm-ado pr list --repo app --query '[].name'` 什么都不打印。去掉 `--query` 看一次字段。
- **`--query` 表达式被拒绝。** 给它加引号，让 shell 不碰其中的方括号和引号；在 Windows 上用双引号把整个表达式括起来。
- **找不到工作项类型。** 服务器上类型名是服务器的语言。`asdm-ado workitem types` 列出它们；`Task` 和 `Bug` 也会按引用名匹配。
- **完成之后的状态还是 `active`。** 完成是异步的。用 `pr update --status completed --wait`，或者重新读取拉取请求。
- **`pipeline run` 之后运行是 `notStarted`。** 这是排队之后的状态；`pipeline wait --id <id>` 等到结束。

## 了解更多

- `asdm-ado env`——每个变量来自哪里，不含取值。
- `asdm-ado doctor`——连通性、身份、项目访问权限和 `.env` 文件；`--probe --repo <沙箱>` 显示凭据能否写入。
- `--verbose`——每个请求的方法、地址、状态和耗时。
- `--dry-run`——写命令将要发送的请求，机密已被替换。
