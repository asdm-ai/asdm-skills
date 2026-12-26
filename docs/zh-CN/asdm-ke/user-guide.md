# asdm-ke-skill 使用手册

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../../en-US/asdm-ke/user-guide.md) ｜ 中文

本手册从一台空白的机器讲到第一条查询，之后作为日常使用 `asdm-ke-skill` 的参考。这个 skill 适合想让 AI coding agent 回答 Java 或前端代码库的结构问题的人——谁调用了某个方法、一处改动影响什么、某个实体映射哪张表、哪个页面调用哪个接口——而不必让 agent 扫描全部源码。本 skill 自身不带命令行：它引导 agent，一切操作都经 ASDM KE 的 `ke` 命令行完成，后者需要另行安装（见第 1 节）。

## 1. 快速开始

### 由 agent 引导安装

把下面这段提示词交给你用的 agent——CodeBuddy、Claude Code 或其他 agent 的对话框都可以。它让 agent 带你走完本快速开始的各步：安装 skill、引导安装 `ke` 命令行、构建本体，边做边解释。

```text
You are setting up asdm-ke-skill for me, step by step, and then teaching me how to use it. Wait for my answer at each step and never guess a value.

1. Check that Node.js 18 or later is installed (node --version) and tell me what to do when it is missing.
2. Install the skill for yourself: npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill -a <your agent> -y — then read the SKILL.md of the installed skill and follow its rules from now on. The skill has no command line of its own.
3. Run the readiness check of SKILL.md for the ke command line, which must be 0.3.16 or later. When ke is missing or too old, do not install or upgrade it yourself: tell me to sign up and sign in at https://account.asdm.ai, to open the "KE Personal Edition" page of the console, to click "Copy command" under "Install with one command" and to paste the command into a terminal. Never issue or fill in a ticket for me, and wait until I confirm that the installation is done.
4. Run ke server status and tell me which run mode is active — personal mode, with the data in ~/.asdm/aos on this machine, or enterprise mode, connected to a server — and that I can switch. Then ask me which repository to analyze.
5. Build the ontology: run ke import start --repo <absolute path of the repository>, then write the snapshotId of the result into config.json in the directory of the installed skill. Explain the result in plain words and tell me that ke ui shows the ontology in a browser.
6. Show me my first queries — ke query Package --all, ke link calledBy for a method I name, ke count Method — each with --snapshot. Finish with a short guide to everyday use: how to ask you about a call chain, the impact of a change, a table or an interface, and where the user guide and the command reference are.
```

提示词用英文写出，各 agent 都能照做；它的每一步都与下文的各小节对应。

**安装 skill。** 用 Agent Skills 规范的安装器把 skill 装给你的 agent；其他渠道见[安装页](../install.md)。

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill
```

以 CodeBuddy 为 agent 时，skill 装在项目里的 `.codebuddy/skills/asdm-ke-skill/`；换成别的 agent 时，安装器的摘要会写明目录。

**安装 `ke` 命令行。** 本 skill 需要 `ke` 命令行 0.3.16 或更高。它不开源，也不在 npm 上发布——`npm install -g` 安装不了它。个人版用户从 asdm.ai 用户中心获取：

1. 在 `https://account.asdm.ai` 注册账号并登录。
2. 在登录后的引导页同意协议（服务条款、隐私政策、KE 个人版许可）并完善个人信息。
3. 打开控制台的「KE 个人版」页面。
4. 在「一条命令安装」里选择 macOS / Linux 或 Windows 页签，点「复制命令」。命令里的一次性票据在此时填入，15 分钟内有效。
5. 打开终端（Windows 上是 PowerShell），粘贴命令后回车。用 `ke --version` 确认；以后执行 `ke upgrade` 更新。

票据过期时重新复制命令。企业版部署的用户在控制台首页的「工具下载」卡片复制安装命令。

只有这个 skill 是开源的（Apache 2.0）；`ke` 命令行不开源，按 ASDM KE 个人版许可提供。

**确认 `ke` 已就绪。** `SKILL.md` 里有一段就绪检查，agent 每个会话运行一次。手动检查：

```bash
ke --version
```

**查看运行模式。** 命令行默认在个人版模式下工作，数据在本机的 `~/.asdm/aos`。`ke server status` 显示当前是哪种模式；连接团队服务器的办法见第 2 节。

```bash
ke server status
```

**构建本体。** 分析在本机执行；`.sql` 文件（DDL）、MyBatis Mapper XML 与前端源码会被自动检测。输出的末行是结果，里面有 `snapshotId`：

```bash
ke import start --repo /absolute/path/to/repository
```

skill 把这个 ID 保存在它自己目录里的 `config.json` 里，之后的每条查询都读同一个快照。让 agent 构建本体时它会代劳；手动写：

```bash
echo '{"snapshotId": "<结果里的 snapshotId>"}' > .codebuddy/skills/asdm-ke-skill/config.json
```

**提出第一个问题。** 每条查询都用 `--snapshot` 指明快照：

```bash
SNAPSHOT_ID=$(jq -r .snapshotId .codebuddy/skills/asdm-ke-skill/config.json)
ke query Package --all --snapshot "$SNAPSHOT_ID"
ke count Method --snapshot "$SNAPSHOT_ID"
ke link calledBy --src mtd:com.example.UserService.login --snapshot "$SNAPSHOT_ID"
```

`ke ui` 在浏览器里打开本体图谱，地址是 http://localhost:3012。

## 2. 配置说明

这个 skill 本身不需要配置：个人版模式下命令行不靠环境变量就能工作，skill 写入的唯一文件是它自己目录里的 `config.json`。

| 项目 | 位置 | 含义 |
|---|---|---|
| 运行模式 | 由 `ke` 命令行决定 | 未连接 server 时是个人版（本地模式），`ke login` 之后是企业版（server 模式）。`ke server status` 显示它。 |
| 数据目录 | `~/.asdm/aos` | 存放全部快照的 SQLite 库，首次执行命令时创建。`AOS_DATA_DIR` 或 `--snapshot-dir <path>` 可以改换位置，例如用于测试。 |
| 固定的快照 | skill 目录里的 `config.json` | `{"snapshotId": "…"}`——每条 `query`、`link`、`action` 命令读取的快照。它不是 `~/.asdm/aos/config.json`，后者是命令行自身的配置。 |
| 企业版连接 | `~/.asdm/aos/config.json`，由 `ke login` 写入 | server 地址与 API Key。`ke server disconnect` 清除它们。 |
| 大型仓库 | `NODE_OPTIONS=--max-old-space-size=8192` | 文件数以万计的仓库导入时给命令行更多内存。 |

### 个人版与企业版

| | 个人版（本地模式） | 企业版（server 模式） |
|---|---|---|
| 数据 | 本地 SQLite，在 `~/.asdm/aos` | 中心 `aos-server`；命令行是薄客户端（REST + API Key） |
| 导入 | `ke import start` 直写本地库 | `ke import start` 三段上传 |
| 鉴权 | 无 | 全部接口强制 API Key；四档角色 |
| 边界 | 仅内置的 softwareEng 蓝图域 | 按域导入、团队共享快照、按角色鉴权 |

要使用团队共享的本体，给命令行一把 API Key 和 server 地址：

```bash
ke login <API Key> --url http://<server-host>:3011
ke whoami                                     # 这把 key 所属的租户与角色
ke snapshot list                              # 团队共享的快照
```

运行模式是整台机器的状态：其他会话与 Code Wiki 生成 skill 会跟着切换。`ke server disconnect` 回到个人版。以命令行参数传入的 API Key 会留在 shell 历史里；在意这一点时，自己在终端里执行 `ke login`，再让 agent 用 `ke server status` 继续。key 的档位、来源与权限矩阵见[企业版模式](../../../skills/asdm-ke-skill/references/zh-CN/enterprise-mode.md)。

### 网关路由规则

网关在前端与后端之间改写路径时，API 调用与后端方法的自动匹配需要帮助：在代码库（或聚合根）里放一份 `.asdm/aos/aos-gateway-routes.json`，声明哪个前端前缀到达哪个后端。详见[导入与快照](../../../skills/asdm-ke-skill/references/zh-CN/import-and-snapshots.md)。

## 3. 基本指令

一条命令是 `ke <命令> [参数]`。`ke --help` 列出全部命令。查询默认输出 JSON 数组；`--pretty` 输出便于在终端里阅读的表格。退出码 `0` 表示成功，`1` 表示失败。

| 命令 | 用途 | 典型写法 |
|---|---|---|
| `query` | 某一种类型的对象，取全部或用 `--where` 过滤；`--field` 只保留部分字段 | `ke query Class --where "name=UserService" --snapshot "$SNAPSHOT_ID"` |
| `count` | 有多少对象满足条件，不取回对象本身 | `ke count Method --where "isTest=true" --snapshot "$SNAPSHOT_ID"` |
| `link` | 从一个对象出发，沿链接走到它指向的对象 | `ke link calledBy --src mtd:com.example.UserService.login --snapshot "$SNAPSHOT_ID"` |
| `action` | 受控动作：`markReviewed`、`addNote` | `ke action addNote --params '{"objectId":"cls:com.example.UserService","note":"核心服务类"}' --snapshot "$SNAPSHOT_ID"` |
| `import` | 构建本体：`start`，以及 `status`、`pause`、`resume` | `ke import start --repo /absolute/path/to/repository --force` |
| `login`、`whoami` | 用 API Key 登录服务器；显示租户与角色 | `ke login <API Key> --url http://<server-host>:3011` |
| `server` | `status`、`connect`、`disconnect` | `ke server status` |
| `snapshot` | 列出或删除快照 | `ke snapshot list` |
| `ui` | 在浏览器里查看本体图谱 | `ke ui` |

`--where` 有四种写法：`key=value`（相等，或是数组的成员）、单独的 `key`（字段非空）、`key>N`（数字比较）、`key~=value`（包含）；多个条件用逗号分隔。每条命令及其参数与示例见[命令参考](../../../skills/asdm-ke-skill/references/zh-CN/commands.md)。

## 4. 使用场景

示例用的是 `com.example` 开头的名称，换成你自己代码库里的名称。`SNAPSHOT_ID` 是固定的快照（见第 1 节）。

### 修改一个方法之前：谁调用了它？

```bash
ke link calledBy --src "mtd:com.example.UserService.login" --snapshot "$SNAPSHOT_ID"
ke link calls --src "mtd:com.example.UserService.login" --snapshot "$SNAPSHOT_ID"
```

`calledBy` 向上走到调用方——也就是一处改动影响的代码；`calls` 向下走到它用到的方法。对某个调用方再执行一次 `calledBy`，就再往上走一层。

### 谁实现了某个接口，谁继承了某个类？

`extends` 与 `implements` 是单向链接：只能从类出发走到它的父类。反向查询靠类的数组字段：

```bash
ke query Interface --where "name=UserService" --snapshot "$SNAPSHOT_ID"
ke query Class --where "implementsInterfaceIds=intf:com.example.UserService" --snapshot "$SNAPSHOT_ID"
ke query Class --where "extendsClassIds=cls:com.example.BaseController" --snapshot "$SNAPSHOT_ID"
```

### 从表到代码，再从代码回到表

```bash
ke query Table --where "name=order_item" --snapshot "$SNAPSHOT_ID"
ke link fkReferences --src table:order_item --snapshot "$SNAPSHOT_ID"
ke link entityOf --src table:order_item --snapshot "$SNAPSHOT_ID"
ke query Mapper --where "mappedTable=order_item" --snapshot "$SNAPSHOT_ID"
```

`entityTable` 从实体走到它的表，`entityOf` 从表走到映射到它的实体；JPA 与 MyBatis 实体都覆盖。`fkReferences` 列出一张表引用的表——删除这张表时会牵连到什么。

### 从 Controller 到数据表

```bash
ke query Method --where "name=create" --all --field "id" --snapshot "$SNAPSHOT_ID"
ke link calls --src "mtd:com.example.OrderController.create(:Order)" --snapshot "$SNAPSHOT_ID"
ke link mapperMapsTable --src mapper:com.example.OrderMapper --snapshot "$SNAPSHOT_ID"
```

一步一步：Controller 方法、它调用的 Service 方法、其实现类用到的 Mapper 接口、Mapper 操作的表。

### 从前端到后端

```bash
ke query ApiEndpoint --all --snapshot "$SNAPSHOT_ID"
ke link apiToBackend --src "api:GET:/user/list" --snapshot "$SNAPSHOT_ID"
ke link backendToApi --src "mtd:com.example.UserController.list" --snapshot "$SNAPSHOT_ID"
```

前端的组件、路由与 Store 是同一个快照里的对象；`link references`、`link routesTo`、`link usedByStore` 在它们之间遍历。各类问题的完整做法见[分析指南](../../../skills/asdm-ke-skill/references/zh-CN/analysis-guide.md)。

### 代码变更之后

```bash
ke import start --repo /absolute/path/to/repository --force
```

代码没有变化时，再次导入同一个仓库会被跳过；加上 `--force` 会重建本体，固定的快照 ID 仍然有效。

### 多个仓库组成的工作区

一个目录下有前端仓库和一个或多个后端仓库时，直接导入这个目录：每个子仓库各自分析，结果合并成一个快照，前端的 API 调用会跨仓库匹配。

```bash
ke import start --repo /absolute/path/to/workspace
```

### 与团队共享本体

用 `ke login` 连接，用 `ke snapshot list` 定位快照并把它的 ID 写进 `config.json`；或者用 `ke migrate --to <server 地址>` 把本地构建的快照搬到服务器。各角色能做什么见[企业版模式](../../../skills/asdm-ke-skill/references/zh-CN/enterprise-mode.md)。

## 5. 常见问题

- **agent 停下来，说 `ke` 没有安装。** skill 不会自行安装命令行。到 asdm.ai 用户中心的「KE 个人版」页面（`https://account.asdm.ai`）复制安装命令并执行（见第 1 节）；票据过期时重新复制。
- **agent 说 `ke` 的版本过低。** 执行 `ke upgrade`，或重新复制安装命令；旧版本的目录保留着，可以回退。
- **`ke` 是开源的吗？能用 npm 安装吗？** 都不是。只有这个 skill 是开源的（Apache 2.0）。`ke` 命令行按 ASDM KE 个人版许可提供，从用户中心或企业版部署的控制台获取；`npm install -g` 安装不了它。
- **本机还留着上一代的 `aos` 命令。** 上一代 npm 包（命令 `aos`）会占用 `ke` 的兼容别名。用 `npm uninstall -g <包名>` 卸载后重新执行安装命令；之后 `aos` 与 `ke` 指同一条命令。
- **提示「没有已完成的快照」，或者查询结果是空的。** 这个代码库的本体还没有构建。让 agent 构建，或执行 `ke import start --repo <绝对路径>`；企业版模式下先执行 `ke server status`，再查看 `ke snapshot list`。
- **之前查得到的结果现在查不到。** 查询读取的是 `config.json` 里固定的快照，不是最新的那个。增量导入或带 `--commit` 导入之后，把新的快照 ID 写进这个文件。
- **`ke` 命令返回 401。** API Key 缺失、无效或已吊销：重新执行 `ke login`。
- **`ke` 命令返回 403。** key 有效，但角色不允许这个操作；向管理员申请更高档位的 key。
- **明明存在的快照返回 404。** 其他租户的快照一律按「不存在」应答；换用那个租户的 API Key。
- **上传时返回 409 JOB_CONFLICT。** 服务器上已有一个导入任务在运行；等它结束或暂停之后再试。
- **`ke` 命令报 `no such table`。** 安装的是一个坏版本（早期包没有带 SQLite 的迁移）。按上面的办法升级；数据目录不需要删除——升级后第一次执行命令时会自动补齐迁移。
- **skill 会改动我的代码库吗？** 不会。它只在自己的目录里写入一个文件 `config.json`；本体数据放在 `~/.asdm/aos`，不在任何代码库里。
- **安装下来的 skill 在哪里？** 以 CodeBuddy 为 agent 时，它在项目里的 `.codebuddy/skills/asdm-ke-skill/`；换成别的 agent 时，安装器的摘要会写明路径。随 `ke` 命令行自身分发的那个副本仍用旧的目录名 `asdm-aos-skill`。
- **安装器克隆不了仓库。** 本机访问不到 GitHub；其他渠道见[安装页](../install.md)。

每条命令及其参数见[命令参考](../../../skills/asdm-ke-skill/references/zh-CN/commands.md)；分析的限制见[分析指南](../../../skills/asdm-ke-skill/references/zh-CN/analysis-guide.md)。
