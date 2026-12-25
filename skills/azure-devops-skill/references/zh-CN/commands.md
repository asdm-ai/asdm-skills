# 命令

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/commands.md) ｜ 中文

每条命令的调用形式都是 `asdm-ado <分组> <命令> [参数]`。本页列出全部命令及其参数。目标与项目如何选择见[环境与目标](environment.md)，输出格式与 `--query` 见[证据与输出](evidence-and-output.md)。

## 所有命令通用的参数

| 参数 | 含义 |
|---|---|
| `--target cloud\|server` | 本次调用操作的目标，代替 `ADO_TARGET`。 |
| `--project NAME` | 本次操作的项目，代替目标的默认项目。 |
| `--output json\|tsv\|table`、`-o` | 输出格式，默认 `json`。 |
| `--query JMESPATH` | 在输出前对结果做筛选和整形，写法与 `az` 相同。 |
| `--verbose` | 在标准错误上记录每个请求的方法、地址和耗时。 |
| `--dry-run` | 只用于写命令：打印将要发送的每个请求，一个也不发送；为拼出请求所需的读取照常发送。 |
| `--env-file PATH` | 用这个文件里的变量代替工作区的 `.env` 与 `.env.local`。 |
| `--help`、`-h` | 显示该命令的参数，不需要目标。 |

只读命令可以随意运行。写命令在执行前会在标准错误上说明目标、项目和当前身份，与输出格式无关。

## 身份与配置

| 命令 | 参数 | 作用 |
|---|---|---|
| `env` | 无 | 列出每个变量及其来源层；除内置默认值外不打印任何取值。 |
| `whoami` | 无 | 显示当前凭据属于哪个身份。 |
| `doctor` | `--probe`、`--repo NAME`、`--branch NAME` | 检查连通性、身份、项目访问权限，以及 `.env` 文件是否被 git 忽略。带 `--probe` 时在 `--repo` 指定的仓库里（从 `--branch`，默认 `main`）创建并删除一个分支，以确认凭据能否写入。以第一个失败检查的退出码结束。 |

## 任意接口

| 命令 | 参数 | 作用 |
|---|---|---|
| `rest METHOD PATH` | `--body JSON\|@file`、`--api-version VERSION` | 调用任意 REST 接口。`METHOD` 是 `GET`、`POST`、`PATCH`、`PUT` 或 `DELETE`；`PATH` 以 `/` 开头，相对于组织或集合的地址。默认版本 `7.1`。 |

## 项目

| 命令 | 参数 | 作用 |
|---|---|---|
| `project list` | 无 | 列出项目。 |
| `project show` | `--id ID` 或 `--name NAME` | 查看一个项目。 |

## 仓库、分支与文件

| 命令 | 参数 | 作用 |
|---|---|---|
| `repo list` | 无 | 列出项目里的仓库。 |
| `repo show` | `--repo NAME` | 查看一个仓库。 |
| `repo create` | `--name NAME` | 创建一个空仓库。 |
| `repo delete` | `--repo NAME` | 删除仓库及其历史，无法撤销。 |
| `branch list` | `--repo NAME` | 列出分支及其指向的提交。 |
| `branch create` | `--repo NAME`、`--name NAME`、`--from BRANCH` | 在另一个分支的最新提交上创建分支；默认从仓库的默认分支创建。 |
| `branch delete` | `--repo NAME`、`--name NAME` | 删除分支。 |
| `file push` | `--repo NAME`、`--branch BRANCH`、`--message TEXT`、`--add PATH`（可重复）、`--edit PATH`（可重复） | 用一次推送把本地文件提交到分支。文件在仓库里的路径是它相对当前工作目录的路径。`--add` 新建或替换文件，`--edit` 修改分支上已有的文件。分支不存在时一并创建。 |
| `item get` | `--repo NAME`、`--path PATH`、`--branch BRANCH`、`--out FILE` | 读取一个文件；内容输出到标准输出或 `--out`。 |
| `commit list` | `--repo NAME`、`--branch BRANCH`、`--top N` | 列出分支的提交，最新的在前。 |

## 拉取请求

只需要 `--id` 的拉取请求命令会自己找到拉取请求所在的仓库；给出 `--repo` 可以省掉这次查询。

| 命令 | 参数 | 作用 |
|---|---|---|
| `pr create` | `--repo NAME`、`--source BRANCH`、`--target-branch BRANCH`、`--title TEXT`、`--description TEXT` | 创建拉取请求，返回编号与网页地址。 |
| `pr show` | `--id ID`、`--repo NAME` | 查看一个拉取请求。 |
| `pr list` | `--repo NAME`、`--status active\|all\|completed\|abandoned`、`--source BRANCH`、`--target-branch BRANCH` | 列出拉取请求。 |
| `pr update` | `--id ID`、`--repo NAME`、`--title TEXT`、`--description TEXT`、`--status active\|abandoned\|completed`、`--delete-source-branch`、`--wait` | 修改标题或说明、放弃，或完成拉取请求。完成即合并，只有在明确给出 `--status completed` 时才执行。`--wait` 读取直到拉取请求到达该状态。 |
| `pr policy list` | `--id ID`、`--repo NAME` | 列出策略评估及其状态和各自触发的运行。 |
| `pr policy queue` | `--id ID`、`--evaluation ID`、`--repo NAME` | 重新运行一次策略评估。 |
| `pr policy wait` | `--id ID`、`--repo NAME`、`--timeout SECONDS` | 等到每条评估都有结果。全部通过退出码 `0`，有未通过的为 `1`，超时为 `5`。 |
| `pr reviewer add` | `--id ID`、`--user NAME`、`--required`、`--repo NAME` | 按显示名称或账号添加审阅人。 |
| `pr reviewer remove` | `--id ID`、`--user NAME`、`--repo NAME` | 移除审阅人。 |
| `pr reviewer list` | `--id ID`、`--repo NAME` | 列出审阅人及其投票。 |
| `pr vote` | `--id ID`、`--vote approve\|approve-with-suggestions\|wait-for-author\|reject\|reset`、`--user NAME`、`--repo NAME` | 以当前登录身份或 `--user` 指定的审阅人投票。 |
| `pr thread list` | `--id ID`、`--repo NAME` | 列出评论线程及其文件位置。 |

## 分支策略

| 命令 | 参数 | 作用 |
|---|---|---|
| `policy list` | `--repo NAME`、`--branch BRANCH`、`--type NAME\|ID` | 列出项目的策略；用参数筛选作用于某个仓库、分支或类型（`build`、`minimumReviewerCount` 或 ID）的策略。 |
| `policy show` | `--id ID` | 查看一条策略配置。 |
| `policy types` | 无 | 列出服务器提供的策略类型。 |
| `policy build create` | `--repo NAME`、`--branch BRANCH`、`--pipeline ID\|NAME`、`--blocking true\|false`、`--enabled true\|false`、`--valid-duration MINUTES`、`--filename-pattern PATTERN`（可重复） | 添加生成验证策略：流水线通过后才能完成拉取请求。 |
| `policy reviewers create` | `--repo NAME`、`--branch BRANCH`、`--count N`、`--submitter-can-vote`、`--blocking`、`--enabled` | 要求若干名审阅人。 |
| `policy update` | `--id ID`、`--enabled true\|false`、`--blocking true\|false`、`--settings-file FILE` | 启用、停用、设为阻塞或仅警告，或把 JSON 文件里的设置并入策略。 |
| `policy delete` | `--id ID` | 删除一条策略配置。 |
| `policy create` | `--config-file FILE` | 用 JSON 对象创建任意类型的策略：`{ "type": "build", "isBlocking": true, "isEnabled": true, "settings": { ... } }`。 |

## 流水线与运行

| 命令 | 参数 | 作用 |
|---|---|---|
| `pipeline list` | `--repo NAME` | 列出项目的流水线，或某个仓库的流水线。列表接口不提供 YAML 路径与缺省分支，要看它们用 `pipeline show`。 |
| `pipeline show` | `--id ID` 或 `--name NAME` | 查看一条流水线及其 YAML 文件路径、缺省分支与队列。 |
| `pipeline create` | `--name NAME`、`--repo NAME`、`--yaml-path PATH`、`--queue NAME`、`--branch BRANCH`、`--folder PATH`、`--skip-first-run` | 创建 YAML 流水线，为它的代理队列授权，并在 `--branch` 上启动首次运行（除非给出 `--skip-first-run`）。给出的 `--branch` 同时是定义的缺省分支；`--queue` 是 `queue list` 列出的队列名称。 |
| `pipeline update` | `--id ID`、`--name NAME`、`--yaml-path PATH`、`--queue NAME`、`--folder PATH`、`--branch BRANCH` | 修改流水线的名称、YAML 文件、队列、目录或缺省分支。 |
| `pipeline delete` | `--id ID` | 删除流水线及其运行历史。 |
| `pipeline authorize` | `--id ID`、`--queue NAME` | 为流水线授权代理队列。 |
| `pipeline resource list` | `--id ID` | 列出流水线可以使用的资源。 |
| `pipeline variable list` | `--id ID` | 列出流水线的变量；机密的取值被服务器隐藏。 |
| `pipeline variable set` | `--id ID`、`--name NAME`、`--value VALUE\|@env:NAME`、`--secret`、`--allow-override` | 写入一个变量。机密的取值不会被回显。 |
| `pipeline variable delete` | `--id ID`、`--name NAME` | 删除一个变量。 |
| `pipeline run` | `--id ID` 或 `--name NAME`、`--branch BRANCH`、`--commit SHA`、`--parameter NAME=VALUE`（可重复）、`--variable NAME=VALUE`（可重复）、`--wait` | 触发一次运行，返回编号与网页地址。`--parameter` 设模板参数，`--variable` 设排队时覆盖的变量（须标记为可在排队时设置）。带 `--wait` 时运行不成功以 `1` 结束。 |
| `pipeline runs list` | `--id ID`、`--branch BRANCH`、`--commit SHA`、`--status STATUS`、`--result RESULT`、`--top N`、`--order ORDER` | 列出运行，最新的在前；`--top N` 是返回数量的上限。 |
| `pipeline runs show` | `--id ID` | 查看一次运行。 |
| `pipeline wait` | `--id ID`、`--timeout SECONDS` | 等运行结束。运行未成功以 `1` 结束，超时为 `5`。 |
| `pipeline cancel` | `--id ID`、`--wait` | 取消一次运行。 |
| `pipeline rerun` | `--id ID`、`--wait` | 按先前一次运行的分支与提交重新触发一条流水线。 |
| `pipeline timeline` | `--id ID`、`--task NAME`、`--stages` | 列出运行里的任务及其所属的阶段、作业、状态与结果；`--stages` 只列阶段。 |
| `pipeline logs list` | `--id ID` | 列出运行的日志。 |
| `pipeline logs get` | `--id ID`、`--log NUMBER` 或 `--task NAME`、`--out FILE` | 读取一份日志；文本输出到标准输出或 `--out`。 |
| `pipeline artifacts` | `--id ID`、`--name NAME` | 列出已发布的制品。 |
| `pipeline artifact download` | `--id ID`、`--name NAME`、`--path DIRECTORY` | 下载制品并解压到目录。 |
| `pipeline test-summary` | `--id ID` | 汇总一次运行的测试：总数，以及通过、失败、中止、跳过与其他各项的数目。 |

## 代理池

代理池与队列属于组织或集合，不属于某个项目。

| 命令 | 参数 | 作用 |
|---|---|---|
| `pool list` | 无 | 列出代理池。 |
| `pool show` | `--id ID` 或 `--name NAME` | 查看一个代理池。 |
| `pool create` | `--name NAME`、`--auto-provision`、`--auto-update` | 创建代理池。 |
| `pool delete` | `--id ID` 或 `--name NAME` | 删除代理池。 |
| `agent list` | `--pool NAME\|ID` | 列出代理池里的代理及其操作系统。 |
| `queue list` | 无 | 列出项目的代理队列及各自使用的代理池。代理队列只存在于项目之下。 |

## 工作项

| 命令 | 参数 | 作用 |
|---|---|---|
| `workitem types` | 无 | 列出项目的工作项类型。 |
| `workitem show` | `--id ID` | 查看工作项的全部字段。 |
| `workitem create` | `--type TYPE`、`--title TEXT`、`--field NAME=VALUE`（可重复） | 创建工作项。类型按项目的类型列表匹配，可以写名称、引用名或引用名的最后一段，所以 `Task` 也能匹配到「任务」。 |
| `workitem update` | `--id ID`、`--title TEXT`、`--field NAME=VALUE`（可重复） | 修改工作项。 |
| `workitem delete` | `--id ID`、`--destroy` | 把工作项删除到回收站；`--destroy` 永久销毁，只在云端可用。 |
| `boards query` | `--wiql QUERY` 或 `--query-file FILE`、`--top N` | 执行 WIQL 查询并列出返回的工作项。 |

## 服务连接

| 命令 | 参数 | 作用 |
|---|---|---|
| `endpoint list` | `--type TYPE` | 列出项目的服务连接；不报告授权数据与机密。 |
| `endpoint show` | `--id ID` | 查看一个服务连接。 |
| `endpoint create` | `--name NAME`、`--type TYPE`、`--url URL`、`--auth-scheme SCHEME`、`--param NAME=VALUE`（可重复）、`--secret-param NAME=VALUE\|NAME=@env:NAME`（可重复）、`--data NAME=VALUE`（可重复） | 在项目里创建服务连接。 |
| `endpoint delete` | `--id ID` | 删除服务连接。 |

## 退出码

`0` 成功 · `1` 操作失败 · `2` 参数错误 · `3` 缺少必需的环境变量 · `4` 认证或权限不足 · `5` 等待超时 · `6` 写请求遇到网络错误、结果未知。
