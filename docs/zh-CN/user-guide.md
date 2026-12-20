# asdm-skills 使用手册

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/user-guide.md) ｜ 中文

本手册从一台空白的机器讲到第一条命令，之后作为日常使用 `azure-devops-skill` 的参考。它随每个版本一起提供（在 npm 包的 `docs/` 里），也保存在仓库中。安装渠道（第 2 节）与版本、帮助的说明（第 9 节）对仓库里的每个 skill 都适用；配置、第一次使用、按场景查命令、输出以及云端与服务器的差异（第 3 至 8 节）讲的是 `azure-devops-skill`。某个 skill 的全部命令与参数在它自己的说明文档里有链接；本手册给出较短的路子和围绕它的说明。

## 1. asdm-skills 是什么，适合谁

asdm-skills 是 asdm.ai 官方发布的 agent skill 集合。一个 skill 是一个带 `SKILL.md` 的目录，`SKILL.md` 告诉 agent 什么时候使用它、要遵守哪些规则。本仓库的每个 skill 还自带一条做实际工作的命令行，所以在脚本或终端里用、不用 agent，它同样有用。

本仓库的 skill：

| Skill | 功能 |
|---|---|
| [`azure-devops-skill`](../../skills/azure-devops-skill/) | 用一套命令行操作云端的 Azure DevOps Services 与本地部署的 Azure DevOps Server：拉取请求与分支策略、流水线及其运行、仓库、分支与文件、工作项、服务连接和代理池。直接调用 REST 接口。本手册讲的就是这个 skill。 |
| [`asdm-backlogs-skill`](../../skills/asdm-backlogs-skill/) | 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：需求、特性、任务、步骤的状态、花费的时间与依赖，记在跟踪库里，另有计划、账本与本地看板。安装、快速开始与全部命令在[它自己的说明文档](../../skills/asdm-backlogs-skill/README.zh-CN.md)里；它不需要配置。 |

`azure-devops-skill` 适合在脚本或 agent 里操作 Azure DevOps、却不能或不想用 `az devops` 扩展的人。这个扩展连不上本地部署的服务器；本 skill 用同一套命令与两种产品交互。它只需要 Node.js 20 或更高版本，别的什么都不需要——不需要 `az`、不需要登录 Azure CLI、不需要其他包——每条命令都在一个云端组织与一台本地部署的服务器上各运行过；验证记录是它的参考文档之一。

## 2. 安装

四个渠道装的是同一批文件，按你的机器能访问什么来选。

| 渠道 | 需要 | 得到什么 |
|---|---|---|
| 通用安装工具，即 `skills` 命令 | GitHub | 一个 skill，装给一个 agent |
| npm 包 `@asdm-ai/asdm-skills` | npm 或它的镜像 | 整个包；其中的 skill 再由同一个安装工具放到位 |
| CodeBuddy 插件市场 | GitHub | 仓库的全部 skill，作为一个插件 |
| Claude Code 插件市场 | GitHub | 同上 |

运行 skill 需要 Node.js 20 或更高版本。通用安装工具自己要求 Node.js 22.20 或更高版本。

### 通用安装工具

```bash
# 装进当前项目；安装工具会询问装给哪个 agent
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill

# 不询问，指定一个 agent（codebuddy、claude-code 等）
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -a codebuddy -y

# 装到用户目录：在所有项目里都能用
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -g
```

### 装到项目目录还是用户目录

装到项目目录就归属于这个项目：副本放在项目里，项目根的 `skills-lock.json` 记下来源仓库、提交号和内容哈希，团队因此可以固定一个版本，并在另一个检出里用 `npx skills install` 还原。以 CodeBuddy 为 agent、安装工具用默认的复制方式时，副本在 `.codebuddy/skills/azure-devops-skill/`；换成别的 agent，安装工具打印的汇总里写着路径。不会建立任何链接。

装到用户目录（`-g`）只需做一次，在所有项目里都生效；项目里不会记下它的任何内容。

删除一个 skill：`npx skills remove azure-devops-skill`。

### npm

npm 包里是与仓库相同的文件。GitHub 不好访问而 npm 镜像好用时，用它：

```bash
npm install @asdm-ai/asdm-skills
npx skills sync                       # 把 node_modules 里的 skill 放到位，装给你的 agent
npx asdm-ado --version                     # 直接用包里的命令行
```

`skills sync` 会找出已安装包里每个 `skills/<name>/SKILL.md`，按 `skills add` 的方式把 skill 放到位；`-y` 跳过它的询问，`--no-gitignore` 则不动 `.gitignore`。

### 插件市场

整个仓库是一个包含全部 skill 的插件。通过插件市场，agent 把它作为一个整体安装：

```bash
# CodeBuddy
codebuddy plugin marketplace add asdm-ai/asdm-skills
codebuddy plugin install asdm-skills@asdm-skills

# Claude Code（在 Claude Code 里这两条也以斜杠命令存在：/plugin marketplace add 与 /plugin install）
claude plugin marketplace add asdm-ai/asdm-skills
claude plugin install asdm-skills@asdm-skills
```

插件放在哪里、怎样更新由 agent 决定；要固定在一个版本上，请用安装工具加标签，或用 npm 包的精确版本（第 9 节）。

撤销：`codebuddy plugin uninstall asdm-skills@asdm-skills`，然后 `codebuddy plugin marketplace remove asdm-skills`；`claude` 的两条与此相同。

### 安装时固定版本

每个发布对应一个标签 `azure-devops-skill/v<版本号>` 和 npm 包的一个版本（格式见第 9 节）：

```bash
npx skills add asdm-ai/asdm-skills@azure-devops-skill/v<version> --skill azure-devops-skill
npm install --save-exact @asdm-ai/asdm-skills@<version>
```

标签列在仓库的[发布页面](https://github.com/asdm-ai/asdm-skills/releases)上。

### 运行命令行

命令行就是 skill 的入口脚本。用 Node.js 运行它，依次给出命令分组、命令和参数：

```bash
node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version    # skills add -a codebuddy 之后
npx asdm-ado --version                                                      # npm install 之后
skills/azure-devops-skill/bin/asdm-ado --version                            # 在本仓库的检出里
```

本手册把它写作 `asdm-ado`。设一个别名可以少打字：

```bash
alias asdm-ado='node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs'   # 按你的安装位置调整路径
```

## 3. 配置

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

代理、输出格式、超时、重试与轮询各有自己的变量；[环境与目标](../../skills/azure-devops-skill/references/zh-CN/environment.md) 列出全部变量，模板 [`.env.example`](../../skills/azure-devops-skill/.env.example) 里每个名称都带注释。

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

## 4. 第一次使用

变量就位后，先读后写：

```bash
asdm-ado --version
asdm-ado project list --output table
asdm-ado repo list --output table
asdm-ado pr list --repo <repository> --output table
```

`--output table`（简写 `-o table`）打印便于阅读的表格；默认是给脚本和 agent 用的 JSON；`-o tsv` 输出制表符分隔的值。

写命令先演练。每条写命令都接受 `--dry-run`：打印将要发送的请求，什么都不发。

```bash
asdm-ado branch create --repo <repository> --name feature/example --dry-run
asdm-ado branch create --repo <repository> --name feature/example
```

写命令在运行前把目标、项目和当前身份打印到 stderr——先读这一行，再依据结果行动。skill 遵守的规则（也是它对 agent 的要求）在它的 [SKILL.md](../../skills/azure-devops-skill/SKILL.md) 里；最重要的两条：拉取请求只查询和等待，明确说明时才完成合并；写请求在网络上失败后，不先看一眼现状就不重发（退出码 `6`）。

## 5. 按场景查命令

命令的形式是 `asdm-ado <group> <command> [options]`。`asdm-ado --help` 列出各分组，`asdm-ado <group> <command> --help` 列出一条命令的全部参数；[命令](../../skills/azure-devops-skill/references/zh-CN/commands.md) 把它们列在一页上。每条命令都接受 `--target`、`--project`、`--output`、`--query`、`--verbose`、`--env-file`，写命令还接受 `--dry-run`。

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

完成拉取请求就是合并它。skill 只在写明 `--status completed` 时才这样做；完成是异步的，所以 `--wait` 会一直读到状态变化为止。`--delete-source-branch` 在合并时顺带删除源分支。一次改动的顺序和要遵守的规则见[拉取请求流程](../../skills/azure-devops-skill/references/zh-CN/pull-request-flow.md)。

### 分支策略

```bash
asdm-ado policy list --repo app --branch main
asdm-ado policy build create --repo app --branch main --pipeline 3
asdm-ado policy reviewers create --repo app --branch main --count 2 --submitter-can-vote
asdm-ado policy update --id 11 --enabled false
asdm-ado policy delete --id 11
```

生成验证让一条流水线先运行，通过后拉取请求才能完成；`--pipeline` 可以给 ID，也可以给名称。其他类型的策略用 `policy create` 从 JSON 文件创建；见[分支策略](../../skills/azure-devops-skill/references/zh-CN/branch-policies.md)。

### 流水线与运行

```bash
asdm-ado pipeline list --repo app
asdm-ado pipeline create --name "App CI" --repo app --yaml-path /azure-pipelines.yml --queue "Azure Pipelines"
asdm-ado pipeline run --id 3 --branch main --wait
asdm-ado pipeline runs list --id 3 --top 5 --output table
asdm-ado pipeline timeline --id 55
asdm-ado pipeline logs get --id 55 --task Checkout
asdm-ado pipeline artifact download --id 55 --name drop --path ./drop
asdm-ado pipeline cancel --id 55
asdm-ado pipeline rerun --id 55
```

`pipeline create` 为新流水线授权代理队列（服务器上第一次运行前必须如此），并启动第一次运行，除非给了 `--skip-first-run`；`--queue` 是 `asdm-ado queue list` 里某个队列的名称。变量、模板参数和读取一次运行见[流水线操作](../../skills/azure-devops-skill/references/zh-CN/pipeline-operations.md)。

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

## 6. 输出与退出码

结果输出到 stdout，其余信息输出到 stderr。`--output`（或 `ADO_OUTPUT`）选择格式：

| 格式 | 适用 |
|---|---|
| `json`（默认） | 带字段名的完整结果，顺序固定；给脚本和 agent。 |
| `tsv` | 制表符分隔的值；只留几列，或往下传递。 |
| `table` | 对齐的表格，便于在终端里阅读。 |

`--query` 在格式化之前对结果做筛选和重整。它接受 JMESPath 表达式，与 `az` 的 `--query` 语法相同：

```bash
asdm-ado pr list --repo app --query '[].{id:pullRequestId,title:title}' -o tsv
asdm-ado pipeline runs list --id 3 --top 5 --query '[].{id:id,result:result}' -o tsv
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

详见[证据与输出](../../skills/azure-devops-skill/references/zh-CN/evidence-and-output.md)。

## 7. 云端与服务器

同一套命令既适用于 Azure DevOps Services，也适用于 Azure DevOps Server。两端相同的规则由 skill 落实，差异也由 skill 自己处理；你看到的只有下面五处：

| 差异 | 云端 | 服务器 |
|---|---|---|
| 读取身份的位置 | 由组织地址推出的一个独立主机 | 集合地址 |
| 工作项 | 类型名是英文；可以永久销毁（`workitem delete --destroy`） | 类型名是服务器的语言；不能永久销毁，skill 会拒绝 |
| 新流水线 | 托管队列通常不需要授权 | 第一次运行前必须为它的队列授权；`pipeline create` 会做 |
| 运行的制品 | 流水线制品与生成制品 | 只有生成制品 |
| 删除之后 | 被删除的仓库可能在列表里停留片刻 | 对象立即从列表里消失 |

要知道一条命令和谁对话：`asdm-ado whoami` 写明目标，每条写命令在运行前打印 `asdm-ado: target cloud` 或 `asdm-ado: target server`。两端相同的规则与差异的完整清单见[云端与服务器](../../skills/azure-devops-skill/references/zh-CN/cloud-vs-server.md)。

## 8. 常见问题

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

每条消息和对应的处理办法见[故障处理](../../skills/azure-devops-skill/references/zh-CN/troubleshooting.md)。

## 9. 版本、更新、获取帮助与参与贡献

版本号的形式是 `<major>.<minor>.<yyyymmdd>-<n>`，例如 `0.1.20261216-1`：日期是发布当天在发布时区（`Asia/Shanghai`）里的日期，`n` 是该 skill 当天发布的次数。每个 skill 有自己的版本和自己的标签 `azure-devops-skill/v<版本号>`；npm 包带的是随它一起发布的那个 skill 的版本。

要固定在一个版本上，请按标签安装或按 npm 的精确版本安装（第 2 节）；`skills-lock.json` 记下所装内容的提交。要向前走：

```bash
npx skills update azure-devops-skill                 # 装在项目里的；装在用户目录的用 -g
npm install --save-exact @asdm-ai/asdm-skills@<version> && npx skills sync
codebuddy plugin update asdm-skills@asdm-skills
claude plugin update asdm-skills@asdm-skills
```

更新之后，`asdm-ado --version` 告诉你装的是哪个版本。每个版本的变化写在 skill 的变更记录里（skill 目录下的 `CHANGELOG.md`），也见[发布说明](https://github.com/asdm-ai/asdm-skills/releases)。

帮助与贡献：

- 遇到问题或有疑问：用仓库的[问题模板](https://github.com/asdm-ai/asdm-skills/issues/new/choose)，并注明属于哪个 skill。附上 `asdm-ado env` 的输出（它不打印取值）和错误文本，附上之前先检查里面有没有私密内容。
- 安全问题：按[安全政策](../../SECURITY.md)处理，不要发公开的问题。
- 贡献代码或新增 skill：见[贡献指南](../../CONTRIBUTING.md)；每个提交都带签署声明。
