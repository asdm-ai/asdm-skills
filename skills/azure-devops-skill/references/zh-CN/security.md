# 安全

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/security.md) ｜ 中文

这些规则保护 skill 使用的凭据。大多数规则由 skill 自己执行，其余由运行它的人负责。

## 凭据来自环境变量

- 个人访问令牌从 `ADO_CLOUD_PAT` 或 `ADO_SERVER_PAT` 读取，没有对应的命令行参数。
- skill 把令牌放在请求的 `Authorization` 头里发送，只保存在内存中；不写入文件、不记入日志、不打印。
- 存放令牌的环境文件（`.env`、`.env.local`、`~/.asdm/azure-devops.env`）不得进入任何仓库。把它们加进 `.gitignore`，并把权限限制为自己的账号。工作区文件没有被忽略时 `asdm-ado doctor` 会提示。

## 命令行上的机密

密码、令牌或其他机密不得出现在命令行上——shell 的历史和进程列表会留下它。改为按名称传递：

```bash
export PIPELINE_TOKEN=...      # 放在环境里，不放在命令里
asdm-ado pipeline variable set --id 1 --name Token --value @env:PIPELINE_TOKEN --secret
asdm-ado pipeline variable set --id 1 --name Token --value @env:PIPELINE_TOKEN --secret --dry-run   # 显示 [redacted]
```

变量没有设置时命令以退出码 `3` 停止并指出变量名。同样的写法也适用于 `pipeline run` 的 `--variable`、`endpoint create` 的 `--secret-param`，以及可重复的 `name=value` 参数里的任何取值。

## skill 对机密做了什么

- 写入机密变量后从不回显，无论服务器返回什么。
- `--dry-run` 打印将要发送的请求时，凡是来自环境变量的取值都替换为 `[redacted]`。
- 列出与查看服务连接时从不报告授权数据。
- 错误与日志都经过过滤，去掉令牌、代理凭据和 `Authorization` 头。
- `--verbose` 只记录地址，不记录请求头。

## 安全地写入

- 每条写命令在执行前说明目标、项目和当前登录的身份。按结果行动前先读它。
- 改动不是明确要求的时候，先用 `--dry-run` 运行写命令。
- 完成拉取请求就是合并。skill 只在给出 `--status completed` 时才这样做；见[拉取请求流程](pull-request-flow.md)。
- `asdm-ado doctor --probe` 会在你指定的仓库里创建并删除一个分支，只对沙箱仓库使用。
- 发出后遇到网络错误的写请求不会重发；退出码 `6` 表示结果未知，重试前先读取现状。

## 报告问题

报告问题时附上 `asdm-ado env` 的输出（不含取值）、命令的横幅行和错误文本。发出去之前检查里面有没有隐私内容。
