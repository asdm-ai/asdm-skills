# azure-devops-skill 使用手册

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../../en-US/azure-devops/user-guide.md) ｜ 中文

本手册从一台空白的机器讲到第一条命令，之后作为日常使用 `azure-devops-skill` 的参考。这个 skill 适合在脚本或 agent 里操作 Azure DevOps、却不能或不想用 `az devops` 扩展的人：这个扩展连不上本地部署的服务器，本 skill 用同一套命令与两种产品交互。它只需要 Node.js 20 或更高版本，别的什么都不需要——不需要 `az`、不需要登录 Azure CLI、不需要其他包——每条命令都在一个云端组织与一台本地部署的服务器上运行过，验证记录是它参考文档的一部分。每条命令与参数的参考在[命令参考](../../../skills/azure-devops-skill/references/zh-CN/commands.md)里；本手册给出较短的路子和围绕它的说明。
## 1. 快速开始

### 由 agent 引导安装

把下面这段提示词交给你用的 agent——CodeBuddy、Claude Code 或其他 agent 的对话框都可以。它让 agent 带你走完本快速开始的各步：安装 skill、问你它需要知道的事、引导配置与最初的几步，边做边解释。

```text
请一步一步帮我装好 azure-devops-skill，然后教我怎样使用它。每一步都等我回答，不要猜任何值。

1. 检查是否安装了 Node.js 20 或更高版本（node --version）；没有安装时告诉我怎样安装。
2. 为你自己安装这个 skill：npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -a <你的 agent 名称> -y——然后阅读已安装 skill 的 SKILL.md，此后遵守其中的规则。这个 skill 的命令行是安装目录里的入口脚本 scripts/asdm-ado.mjs，用 Node.js 运行它，并告诉我它的路径。
3. 问我使用哪个目标——云端的 Azure DevOps Services 还是本地部署的 Azure DevOps Server——、组织或服务器的地址，以及项目。不要在对话里向我要个人访问令牌。请让我把变量写进文件 ~/.asdm/azure-devops.env（只有我自己的账号能读，放在所有仓库之外），或在 shell 里导出：云端写 ADO_TARGET、ADO_CLOUD_PAT、ADO_CLOUD_ORG_URL 与 ADO_CLOUD_PROJECT；服务器写 ADO_TARGET、ADO_SERVER_PAT、ADO_SERVER_URL 与 ADO_SERVER_PROJECT。
4. 等我确认文件写好之后，运行 skill 的自检——asdm-ado env、asdm-ado whoami 与 asdm-ado doctor——并用平实的语言解释结果；先帮我解决没通过的检查，再往下走。
5. 给我演示最初的几次读取——asdm-ado project list --output table、asdm-ado repo list --output table 与 asdm-ado pr list --repo <仓库> --output table——以及一次带 --dry-run 的写入预演。说明只有在我要求时你才真正执行写入，只有在我明说时你才完成拉取请求的合并。
6. 最后用几句话讲讲日常怎样使用：怎样让我帮你处理拉取请求、运行流水线或处理工作项，--output 与 --query 有什么用，以及使用手册和命令参考在哪里。
```

**安装**：用 Agent Skills 规范的安装工具把这个 skill 装给你的 agent；其他安装渠道见[安装页](../install.md)。

**配置目标。** 目标、地址与令牌从环境变量读取，命令行从不询问。以云端为例，保存在 `~/.asdm/azure-devops.env` 里，或在 shell 里导出：

```sh
ADO_TARGET=cloud
ADO_CLOUD_PAT=<个人访问令牌>
ADO_CLOUD_ORG_URL=https://dev.azure.com/<组织>
ADO_CLOUD_PROJECT=<项目>
```

把这个文件放在所有仓库之外，只有你自己的账号能读。

**检查连接，先读后写。** agent 是 CodeBuddy 时，命令行的路径是 `.codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs`；换成别的 agent 时，安装工具的摘要写明目录。本手册把这条命令行叫作 `asdm-ado`。

```bash
node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version
asdm-ado whoami
asdm-ado doctor
asdm-ado project list --output table
asdm-ado repo list --output table
asdm-ado pr list --repo <仓库> --output table
```

`--output table` (short `-o table`) prints a table to read; the default is JSON, for scripts and agents; `-o tsv` gives tab-separated values.

**预演第一次写入。** 每条写命令都接受 `--dry-run`：打印将要发送的请求，什么都不发送。

```bash
asdm-ado branch create --repo <仓库> --name feature/example --dry-run
asdm-ado branch create --repo <仓库> --name feature/example
```

## 2. 配置说明

skill 从不在命令行上询问地址或令牌，一切都来自变量。一个变量选定目标，每个目标又有自己的变量，所以同一个环境可以同时容纳两个目标。

| 变量 | 必填 | 含义 |
|---|---|---|
| `ADO_TARGET` | 必填，或在命令行上用 `--target` | `cloud` 或 `server`。 |
| `ADO_CLOUD_PAT` | `cloud` 目标必填 | 个人访问令牌。 |
| `ADO_CLOUD_ORG_URL` | `cloud` 目标必填 | `https://dev.azure.com/<organization>`。 |
| `ADO_CLOUD_PROJECT` | 否 | 没给 `--project` 时命令使用的项目。 |
| `ADO_SERVER_PAT` | `server` 目标必填 | 个人访问令牌。 |
| `ADO_SERVER_URL` | `server` 目标必填 | 集合地址，`https://<server>/<collection>`。 |
| `ADO_SERVER_PROJECT` | 否 | 没给 `--project` 时命令使用的项目。 |

代理、输出格式、超时、重试与轮询各有自己的变量；[环境与目标](../../../skills/azure-devops-skill/references/zh-CN/environment.md) 列出全部变量，模板 [`.env.example`](../../../skills/azure-devops-skill/.env.example) 里每个名称都带注释。

### 取值来自哪里

一个变量可以在多处设置。多处都设置时，下面列表里靠前的优先：

1. 进程的环境变量；
2. `--env-file` 指定的文件；
3. 工作区根的 `.env.local`；
4. 工作区根的 `.env`；
5. 用户级文件 `~/.asdm/azure-devops.env`。

工作区根是从工作目录向上找、第一个含 `.asdm` 目录的目录；没有的话是 Git 仓库的顶层目录；再没有就是工作目录本身。文件里一行一个 `NAME=value`；引号可有可无，`#` 开始注释，不做任何展开。

### 保管凭据

- 令牌放进用户级文件 `~/.asdm/azure-devops.env`（只让你自己的账号能读），或者在环境里导出。两种做法对每个项目都一样生效；工作区的两个文件是给需要另一个目标或另一个令牌的项目用的。
- 工作区的环境文件必须被 Git 忽略。没被忽略时 `asdm-ado doctor` 会告诉你。
- 绝不把令牌或密码写在命令行上：shell 历史和进程列表会留下它。参数需要机密时，改为给出变量名：`--value @env:NAME`。取值从环境里读取，`--dry-run` 把它打印成 `[redacted]`。
- 在组织或服务器的用户设置里创建个人访问令牌，有效期要有限，权限只给任务用得着的。`asdm-ado whoami` 显示它属于哪个身份。
- 在服务器上，个人访问令牌不被接受的地方 `git` 可能需要域账号。`ADO_SERVER_USERNAME` 与 `ADO_SERVER_PASSWORD` 就是给 `git` 用的；skill 自己不使用它们。

### 自检

```bash
asdm-ado env            # 每个变量和它来自的层；不打印取值
asdm-ado whoami         # 令牌对应的身份
asdm-ado doctor         # 连通性、身份、项目访问权限、环境文件是否被忽略
```

`asdm-ado doctor` 以第一个没通过的检查的退出码结束，并指出要设置什么。`asdm-ado doctor --probe --repo <repository>` 再进一步，创建并删除一个分支，以说明凭据能否写入；请用专门用于这种测试的仓库。

## 3. 基本指令

命令的形式是 `asdm-ado <命令组> <命令> [参数]`。`asdm-ado --help` 列出各个命令组，`asdm-ado <命令组> <命令> --help` 列出一条命令的全部参数。每条命令都接受 `--target`、`--project`、`--output`、`--query`、`--verbose` 与 `--env-file`；写命令另外接受 `--dry-run`。

| 命令组 | 用来做什么 | 一条典型的命令 |
|---|---|---|
| `project`、`repo`、`branch`、`item`、`commit`、`file` | 项目、仓库、分支与文件：列出、读取、新建、删除、推送。 | `asdm-ado file push --repo app --branch main --message "Fix" --add src/app.js` |
| `pr`、`reviewer` | 拉取请求与评审人：新建、列出、查看、投票、等策略通过、完成合并。 | `asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"` |
| `policy` | 分支策略：生成验证、最少评审人数与其他类型的策略。 | `asdm-ado policy build create --repo app --branch main --pipeline 3` |
| `pipeline`、`artifact` | 流水线及其运行：新建、运行、等待、读时间线与日志、下载制品、取消、重跑。 | `asdm-ado pipeline run --id 3 --branch main --wait` |
| `workitem`、`boards` | 工作项与看板：类型、新建、更新、查询。 | `asdm-ado workitem create --type Task --title "Read the logs"` |
| `endpoint`、`pool`、`agent`、`queue` | 服务连接、代理池、代理与队列。 | `asdm-ado pool list` |
| `rest` | 组织或集合的任意接口，用于没有专门命令的任务。 | `asdm-ado rest GET /_apis/build/definitions?project=app` |

示例里用 `app` 作仓库名，项目由 `ADO_CLOUD_PROJECT` 或 `ADO_SERVER_PROJECT` 指定。请换成你自己的名称。

### 仓库与分支

```bash
asdm-ado repo list
asdm-ado branch list --repo app
asdm-ado branch create --repo app --name feature/login-fix
asdm-ado branch delete --repo app --name feature/login-fix
```

### 文件与提交

`file push` 用一个请求把本地文件提交到分支；文件在仓库里的路径是它在工作目录下的路径。

```bash
asdm-ado file push --repo app --branch feature/login-fix --message "Fix the login" --add src/login.js
asdm-ado item get --repo app --path README.md --branch main
asdm-ado commit list --repo app --branch main --top 5
```

### 拉取请求，以及完成合并

```bash
asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"
asdm-ado pr list --repo app --status active --output table
asdm-ado pr show --id 123
asdm-ado pr policy wait --id 123          # 每条策略都通过后退出码为 0
asdm-ado pr policy list --id 123          # 每条评估及它触发的运行
asdm-ado pipeline timeline --id <run>
asdm-ado pr reviewer add --id 123 --user "Ada Lovelace" --required
asdm-ado pr vote --id 123 --vote approve
asdm-ado pr update --id 123 --status completed --wait
```

完成拉取请求就是合并它。skill 只在写明 `--status completed` 时才这样做；完成是异步的，所以 `--wait` 会一直读到状态变化为止。`--delete-source-branch` 在合并时顺带删除源分支。一次改动的顺序和要遵守的规则见[拉取请求流程](../../../skills/azure-devops-skill/references/zh-CN/pull-request-flow.md)。

### 分支策略

```bash
asdm-ado policy list --repo app --branch main
asdm-ado policy build create --repo app --branch main --pipeline 3
asdm-ado policy reviewers create --repo app --branch main --count 2 --submitter-can-vote
asdm-ado policy update --id 11 --enabled false
asdm-ado policy delete --id 11
```

生成验证让一条流水线先运行，通过后拉取请求才能完成；`--pipeline` 可以给 ID，也可以给名称。其他类型的策略用 `policy create` 从 JSON 文件创建；见[分支策略](../../../skills/azure-devops-skill/references/zh-CN/branch-policies.md)。

### 流水线与运行

```bash
asdm-ado pipeline list --repo app
asdm-ado pipeline create --name "App CI" --repo app --yaml-path /azure-pipelines.yml --queue "Azure Pipelines"
asdm-ado pipeline run --id 3 --branch main --wait
asdm-ado pipeline runs list --id 3 --top 5 --output table
asdm-ado pipeline timeline --id 55
asdm-ado pipeline timeline --id 55 --stages
asdm-ado pipeline logs get --id 55 --task Checkout
asdm-ado pipeline artifact download --id 55 --name drop --path ./drop
asdm-ado pipeline cancel --id 55
asdm-ado pipeline rerun --id 55
```

`pipeline create` 为新流水线授权代理队列（服务器上第一次运行前必须如此），并启动第一次运行，除非给了 `--skip-first-run`；`--queue` 是 `asdm-ado queue list` 里某个队列的名称；给出的 `--branch` 同时成为定义的缺省分支，`--folder` 指定建立的目录。变量、模板参数和读取一次运行见[流水线操作](../../../skills/azure-devops-skill/references/zh-CN/pipeline-operations.md)。

### 工作项

```bash
asdm-ado workitem types
asdm-ado workitem create --type Task --title "Read the logs"
asdm-ado workitem update --id 400 --field System.State=Done
asdm-ado boards query --wiql "SELECT [System.Id], [System.Title] FROM WorkItems WHERE [System.State] = 'Done'"
```

类型按名称或引用名匹配，所以 `Task` 也能找到服务器语言里的同名类型。

### 服务连接与代理池

```bash
asdm-ado endpoint list --type azurerm
asdm-ado endpoint show --id <id>
asdm-ado pool list
asdm-ado agent list --pool <pool>
asdm-ado queue list
```

服务连接用 `endpoint create` 创建；它的机密按名称传入（`--secret-param NAME=@env:NAME`），并且从不回显。代理池和队列属于组织或集合，不属于某个项目。

### 任意接口

没有专门命令的任务用 `rest` 来做：`asdm-ado rest METHOD PATH`，其中 `METHOD` 是 `GET`、`POST`、`PATCH`、`PUT` 或 `DELETE`，`PATH` 相对于组织或集合的地址，例如 `asdm-ado rest GET /_apis/build/definitions?project=app`。

## 4. 使用场景

### 一次改动连同它的拉取请求，一直跟到合并

从分支到完成合并；步骤的先后与要遵守的规则见[拉取请求流程](../../../skills/azure-devops-skill/references/zh-CN/pull-request-flow.md)。

```bash
asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"
asdm-ado pr list --repo app --status active --output table
asdm-ado pr show --id 123
asdm-ado pr policy wait --id 123          # 每条策略都通过后退出码为 0
asdm-ado pr policy list --id 123          # 每条评估及它触发的运行
asdm-ado pipeline timeline --id <run>
asdm-ado pr reviewer add --id 123 --user "Ada Lovelace" --required
asdm-ado pr vote --id 123 --vote approve
asdm-ado pr update --id 123 --status completed --wait
```

### 流水线的一次运行为什么失败

先看这次运行的各个阶段（被跳过的阶段下面没有任务），再看时间线，再看失败那一步的日志；然后重跑或取消。

```bash
asdm-ado pipeline timeline --id 55 --stages
asdm-ado pipeline timeline --id 55
asdm-ado pipeline logs get --id 55 --task Checkout
asdm-ado pipeline cancel --id 55
asdm-ado pipeline rerun --id 55
```

### 在服务器上新建流水线

服务器要求流水线先获得代理队列的授权才能第一次运行；`pipeline create` 会完成授权，并启动第一次运行，除非给出 `--skip-first-run`。

### 保护分支

生成验证让流水线在拉取请求合并之前先运行一次；`--pipeline` 接受编号或名称。

### 云端与服务器并用

一个变量选定目标，所以一个环境里可以同时放两个；在一条命令上写 `--target`，只对这一条命令生效。

## 5. 输出与退出码

结果输出到 stdout，其余信息输出到 stderr。`--output`（或 `ADO_OUTPUT`）选择格式：

| 格式 | 适用 |
|---|---|
| `json`（默认） | 带字段名的完整结果，顺序固定；给脚本和 agent。 |
| `tsv` | 制表符分隔的值；只留几列，或往下传递。列表投影（如 `[].[id,name]`）没有表头。 |
| `table` | 对齐的表格，便于在终端里阅读；列表投影没有表头与分隔线。 |

`--query` 在格式化之前对结果做筛选和重整。它接受 JMESPath 表达式，与 `az` 的 `--query` 语法相同：

```bash
asdm-ado pr list --repo app --query '[].{id:pullRequestId,title:title}' -o tsv
asdm-ado pipeline runs list --id 3 --top 5 --query '[].{id:id,result:result}' -o tsv
asdm-ado pipeline list --repo app --query "[?contains(name,'ci')].[id,name]" -o tsv
```

给表达式加上引号，免得 shell 动它的方括号。

退出码：

| 退出码 | 含义 |
|---|---|
| `0` | 成功。 |
| `1` | 操作失败，或等待以未通过的结果结束。 |
| `2` | 参数错误；`--help` 列出参数。 |
| `3` | 缺少必需的环境变量；消息里点名。 |
| `4` | 认证或权限失败。 |
| `5` | 等待超时。 |
| `6` | 写请求遇到网络错误，结果未知；先读现状再重发。 |

把结果留作证据时，把退出码一并留下：

```bash
asdm-ado pr policy list --id 123 > policy.txt 2>&1; echo "exit=$?" >> policy.txt
```

详见[证据与输出](../../../skills/azure-devops-skill/references/zh-CN/evidence-and-output.md)。

## 6. 云端与服务器

同一套命令既适用于 Azure DevOps Services，也适用于 Azure DevOps Server。两端相同的规则由 skill 落实，差异也由 skill 自己处理；你看到的只有下面五处：

| 差异 | 云端 | 服务器 |
|---|---|---|
| 读取身份的位置 | 由组织地址推出的一个独立主机 | 集合地址 |
| 工作项 | 类型名是英文；可以永久销毁（`workitem delete --destroy`） | 类型名是服务器的语言；不能永久销毁，skill 会拒绝 |
| 新流水线 | 托管队列通常不需要授权 | 第一次运行前必须为它的队列授权；`pipeline create` 会做 |
| 运行的制品 | 流水线制品与生成制品 | 只有生成制品 |
| 删除之后 | 被删除的仓库可能在列表里停留片刻 | 对象立即从列表里消失 |

要知道一条命令和谁对话：`asdm-ado whoami` 写明目标，每条写命令在运行前打印 `asdm-ado: target cloud` 或 `asdm-ado: target server`。两端相同的规则与差异的完整清单见[云端与服务器](../../../skills/azure-devops-skill/references/zh-CN/cloud-vs-server.md)。

## 7. 常见问题

- **命令起不来：`missing required environment variable: ADO_TARGET`（退出码 `3`）。** 没有指明目标。用 `--target cloud` 或 `--target server`，或者设置 `ADO_TARGET`；该目标的变量也要设好。
- **`HTTP 401`（退出码 `4`）。** 令牌不被接受：过期了，或者粘贴时带进了换行。`asdm-ado whoami` 显示它属于谁。
- **`HTTP 403`（退出码 `4`）。** 当前身份无权这样做；检查该账号在项目里的权限。
- **`HTTP 404`。** 对象不存在，或者当前身份看不到它。检查 ID 和项目；`--verbose` 显示被调用的地址。
- **`is not available in this version`（退出码 `2`）。** 已安装的 skill 版本里没有这条命令；`asdm-ado --help` 列出有的。原因通常是副本太旧（第 9 节）。
- **列表是空的。** `--query` 在输出之前运行；先去掉它看一眼字段，再检查项目。
- **等待以退出码 `1` 或 `5` 结束。** 某条策略或某次运行没有通过，或者时间用完了。`asdm-ado pr policy list --id 123` 和 `asdm-ado pipeline runs show --id <run>` 说明原因；`--timeout` 或 `ADO_POLL_TIMEOUT` 可以给更多时间。
- **写命令以 `6` 退出。** 请求已经发出，应答丢了。先用 show 或 list 命令读一下现状，再重发。
- **怎样切换目标？** 单条命令用 `--target`，全部命令用 `ADO_TARGET`；两个目标的变量可以放在同一个文件里。
- **skill 会自己合并拉取请求吗？** 不会。它只列出、查看和等待；只有写明 `--status completed` 时才完成拉取请求。
- **安装工具克隆不了仓库。** 这台机器访问不到 GitHub；改为从镜像安装 npm 包（第 2 节）。
- **装好的 skill 在哪里？** 安装工具的汇总里写着路径；以 CodeBuddy 为 agent 时，它在项目的 `.codebuddy/skills/azure-devops-skill/` 下。`npx skills list` 列出已安装的 skill。
- **网络需要代理。** 两个目标共用 `ADO_PROXY`，或者各用 `ADO_CLOUD_PROXY` 与 `ADO_SERVER_PROXY`；`ADO_PROXY_USERNAME`、`ADO_PROXY_PASSWORD` 和 `ADO_NO_PROXY` 是它们的配套设置。`http://`、`https://` 和 `socks5://` 地址都不需要别的软件。

每条消息和对应的处理办法见[故障处理](../../../skills/azure-devops-skill/references/zh-CN/troubleshooting.md)。
