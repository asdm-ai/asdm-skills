# asdm-backlogs-skill / ASDM Backlogs Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](README.md) ｜ 中文

用 `asdm-backlogs` 命令行跟踪工作区里的需求套件：从文档里读出需求、特性、任务、步骤；它们的状态、花费的时间与相互的依赖记在作为事实来源的跟踪库里，文档保留状态的可读投影；维护计划；告诉你接下来可以开始什么；用账本经 Git 同步跟踪数据；附带一个本地看板，在工作过程中实时呈现这一切。它使用 Node.js 自带的 SQLite，需要 Node.js 22.13 或更高版本，没有第三方依赖。

## 要求

- Node.js 22.13 或更高版本（跟踪库使用 Node.js 自带的 `node:sqlite`，从这个版本起可以直接使用）。
- Git，用于文档与账本。
- 没有第三方依赖，不需要安装。

## 快速开始

想让 agent 带着走完这些步骤，复制[使用手册](../../docs/zh-CN/asdm-backlogs/user-guide.md)快速开始开头的那段提示词。

1. **安装**：用上面的命令把 skill 装给你的 agent，安装工具的摘要写明命令行所在的目录；agent 是 CodeBuddy 时在项目里的 `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs`。
2. **准备工作区**（只需一次）：命令行按 `.asdm` 目录找到工作区根目录，建出跟踪库与账本。管理区 `.asdm` 本身应当是一个 Git 仓库（远端仓库的名称建议以 `-asdm` 为后缀），有两种建法：有远端的管理区仓库时，用 `git clone <远端地址> .asdm` 把它克隆到工作区根目录下；没有时先建出 `.asdm` 目录，再运行 `init --init-git` 把它初始化成 Git 仓库。`init` 会检查这一点：`.asdm` 不是仓库时其余步骤照常完成，报告的最后提示你。

   ```bash
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs init --lang zh-CN
   ```

3. **创建第一个需求**，并把文档里的条目登记进跟踪库：

   ```bash
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs req create --slug demo --title "一个需求"
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs sync
   ```

4. **用 agent 也用的那几条命令工作：** `next` 说出可以开始什么，`status` 认领并完成条目，`show` 列出条目的全部跟踪信息，`board` 在 5279 端口打开本地看板（几个工作区同时使用时用 `--port <端口>` 各指定一个端口），在工作过程中展示计划与条目——条目行上有动作入口，有活动中心，还有交给自己的 agent 的「复制交接指令」；`resume` 为新会话输出接续执行的提示词；`usage export` 把 token 用量与 agent 工时导出成 CSV。

下文列出全部命令与程序库；agent 要遵守的规则在 [SKILL.md](SKILL.md) 里。

## 命令行

**在本仓库里：** 在入口脚本所在的位置运行，或使用 `bin` 目录下的启动脚本：

```bash
node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs --version
skills/asdm-backlogs-skill/bin/asdm-backlogs --version
```

**用 skill 安装工具：** 本 skill 遵循 [Agent Skills 开放规范](https://agentskills.io)，安装工具可以把它装给你的 agent：

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
```

个人模式的命令：

| 命令 | 作用 |
|---|---|
| `init [--lang zh-CN \| en-US] [--init-git]` | 准备工作区：补齐标准骨架（含工作区根目录下的 `repos/` 与 `worktrees/`）、确定工作语言，建出数据目录 `.asdm/workspace/.data/`（跟踪库与账本）。同时检查管理区 `.asdm` 本身是不是 Git 仓库：不是时其余步骤照常完成，报告的最后提示——跟踪数据与文档只保存在本机；带 `--init-git` 时在其中执行 `git init`（不提交、不设置远端），已经是仓库时不做任何事。 |
| `repo register <名称> <地址>` | 把一个仓库登记进 `.asdm/config.json` 的 `repos`（名称沿用简短标识的规则，不能重名），其余内容不变，并重新生成 `AGENTS.md`；`repos/<名称>` 还不存在时提示可以运行 `asdm-backlogs repo clone <名称>`。它本身不克隆。 |
| `repo list` | 列出登记的仓库，以及每个仓库是否已经克隆到 `repos/` 下；未克隆的给出克隆的命令 `asdm-backlogs repo clone <名称>`。 |
| `repo clone [<名称>]` | 按登记的记录用 `git clone` 克隆到 `repos/<名称>/`：给出名称时只克隆这一个，不给名称时克隆全部登记了但尚未克隆的仓库；目录已存在时跳过并说明；某个仓库失败时继续处理其余的，结束时列出失败的仓库并以非零的退出码结束。 |
| `req create --slug <简短标识> --title <标题>` | 取下一个需求编号，建出需求目录及 Solution、Plan 与评审记录。 |
| `ft create --req REQnnn --slug <简短标识> --title <标题> [--after FTnn]` | 在需求内取下一个特性编号，建出特性文档；带 `--after` 时插在所指特性之后，取它的编号后面下一个字母（`FT04` 之后是 `FT04A`）。 |
| `req reserve <编号> <简短标识>` | 为以后要做的需求预留一个编号；取号时跳过它。 |
| `hotfix create --req REQnnn [--title <标题>]` | 没有记录时按模板建出需求的 Hotfix 记录；带标题时追加一个条目并取下一个编号（`HOTFIX1`），同时登记。 |
| `sync` | 导入账本、登记文档里的条目、让文档与跟踪库里的状态保持一致、写每个 Plan 的进度概要、导出账本。 |
| `check` | 只报告工作区的问题，不改动任何东西。 |
| `list [--req REQnnn] [--status <状态>] [--deleted]` | 按层级列出条目与状态；在计划里的需求写明所在计划；带 `--deleted` 时一并列出已标记为删除的条目。 |
| `next [--req REQnnn]` | 列出现在可以开始的条目——待开始、没有被阻塞、它依赖的条目都已「已完成」或「已取消」——按计划的先后（需求所在的计划、依赖顺序、文档顺序）排列。进行中的条目不列出，所以几个 agent 不会认领同一个条目。 |
| `status <编号> <状态> [--force --reason "<原因>"]` | 修改特性、任务、步骤或 Hotfix 条目的状态：跟踪库、变迁、文档与账本一起变化；步骤取 `done` 与 `todo`。上游依赖没有完成、自己的步骤还没有全部完成、或条目已在「进行中」且工作时段没有结束时拒绝，`--force --reason` 带原因放行并记录原因。 |
| `work start <编号> [--note "<文字>"]`、`work stop <编号>`、`work list [--open]` | 手动开关工作时段并列出时段；超过一天没有结束的时段由 `check` 报告。 |
| `estimate <编号> <小时>`、`schedule <编号> [--start <日期>] [--end <日期>]`、`review passed <编号>` | 记录任务的预估工时、条目的计划时间与评审通过。 |
| `show <编号>` | 列出条目的全部跟踪信息：状态、时间点、预估与实际工时、依赖、关联的文件与变迁。 |
| `dep add <编号> depends_on <另一个编号>`、`dep remove <编号> depends_on <另一个编号>`、`dep list [<编号>]`、`dep import` | 维护条目之间的依赖（成环被拒绝，特性文档的「前置依赖」一行由命令生成）；`dep import` 把现有「前置依赖」里的编号转成依赖。 |
| `remove <编号> --yes`、`restore <编号>` | 主动删除条目——需求删除目录，其他条目移除对应的小节或那一行——并标记为删除；没有 `--yes` 时什么都不改。`restore` 撤销删除标记。 |
| `files <编号>`、`attach <编号> <路径>`、`detach <编号> <路径>` | 列出条目关联的文件（按目录约定与文档里的链接登记，下一次 `sync` 生效），并为约定覆盖不到的文件登记或取消关联。 |
| `renumber REQnnn` | 为编号冲突的需求取一个新编号，改名目录与文件。 |
| `plan create`、`plan update <计划>`、`plan remove <计划>`、`assign REQnnn [--to <计划>] [--none]`、`order REQnnn …`、`workspace set --name <名称> [--description <说明>]` | 计划与工作区：与看板共用同一批函数——新建、修改、删除计划，把需求排进计划或移出计划，调整需求的顺序，设置工作区的名称与说明。 |
| `board [--port <端口>]` | 在本机启动个人版看板，打印它的地址——页面在这个地址直接打开，不需要访问令牌。端口先取 `--port`，其次取环境变量 `ASDM_BOARD_PORT`，都没有时用 5279：几个工作区同时使用时用 `asdm-backlogs board [--port <端口>]` 各指定一个端口。端口已被占用时看板不启动，报错写出实际使用的端口，并检测本机可用的端口、推荐一个与对应的启动命令——由你确认之后再用它启动。页面展示计划与需求套件，看板上的每项改动都经程序库写进文档。条目行上的动作分四类——看板直接执行的、交给 agent 评估的状态动作、agent 提出方案并由人确认的提议动作、agent 自己写的执行与起草；活动中心（`/activity`）列出看板的会话与看板之外发起的条目；「复制交接指令」把提示词放进剪贴板，交给自己的 agent 去做这个条目。 |
| `resume (--req REQnnn \| --code <编号>) [--copy]` | 输出一段可以直接粘贴到新会话的提示词，让新会话接续某个需求的执行：先读的文档、接续点（第一个没有勾选的步骤）、工作分支与工作目录、当前基线、必须停下的关口、第一步，以及接续点所在条目的交接指令。`--req` 指定需求（`asdm-backlogs resume --req REQ001`），`--code` 指定从哪一个条目接续（`asdm-backlogs resume --code TASK1.1`），两者必须给出其中一个；`--copy` 同时把提示词复制到剪贴板。它只读取，不改动任何东西。 |
| `usage export [--req REQnnn]` | 把 token 用量与 agent 工时——轮次、模型调用次数、读写的 token 数、工作时段与模型调用的耗时——以 CSV 写到标准输出，需求、特性、任务、步骤各一行，数字是它自己与下级的合计；带 `--req` 时只导出一个需求。 |

## 程序库

个人模式经 `scripts/lib/` 下的 ASDM backlogs 共用数据模型程序库把数据存进 SQLite；命令都建在它之上。

| 模块 | 内容 |
|---|---|
| `scripts/lib/schema.mjs` | 跟踪库：随账本同步的八张表（条目、计划及其成员、条目之间的链接、变迁、工作时段、条目关联的文件、每一轮的用量）、只留在本地的两张表（看板的会话、读取用量的进度）、索引与 `meta` 表；旧版本的跟踪库在以可写方式打开时迁移到当前版本，表结构是版本 5。 |
| `scripts/lib/tracking.mjs` | 条目的变迁、随状态变化的时间点与工作时段、预估与计划时间，以及按编号定位条目。 |
| `scripts/lib/ready.mjs` | 条目的依赖、它在等待什么、现在能否开始，以及可以开始的条目的顺序。 |
| `scripts/lib/files.mjs` | 需求套件的文件：类型，按目录约定或文档链接归属到条目，以及跟踪库对这些关联的维护。 |
| `scripts/lib/codes.mjs` | 四种编号（`REQ001`、`FT01`、`TASK1.1`、`STEP1.1.1`）的解析、格式化与取号。 |
| `scripts/lib/docs.mjs` | 从文档里读出需求套件；按“文档路径 + 编号”定位条目。 |
| `scripts/lib/status.mjs` | 状态值、符号与状态行，以及保持文档与跟踪库一致的三方比较。 |
| `scripts/lib/ledger.mjs` | 把跟踪库导出为 JSON Lines，并按修订号规则导入。 |
| `scripts/lib/progress.mjs` | Plan 的状态行与进度概要。 |
| `scripts/lib/backlogs.mjs` | 计划（名称、说明、时间周期与状态）与工作区的名称和说明：新建、修改、删除计划，把需求放入计划与移出计划。 |
| `scripts/lib/actions.mjs` | 看板动作的定义、agent 结论与方案的解析、硬规则拒绝原因的文案。 |
| `scripts/lib/agent.mjs` | 经 ACP 启动 agent 命令行、握手、一轮对话与它的时限、结束进程并复查。 |
| `scripts/lib/sessions.mjs` | 看板的会话——排队、阶段、并发上限、条目锁、提交之后的校验层——以及状态动作、提议动作与执行动作的工作。 |
| `scripts/lib/workspace-lock.mjs` | 工作区的文件锁：每个写文档或账本的进程依次写入。 |
| `scripts/lib/usage.mjs` | 从会话记录里读取用量、把一轮写进跟踪库、`sync` 时采集不经看板的会话的用量，以及导出 CSV。 |
| `scripts/lib/handover.mjs` | 交接指令：交给自己的 agent 的提示词——指明条目、认领、工作方式与结束命令。 |
| `scripts/lib/cli-repo.mjs` | `repo register`、`repo list` 与 `repo clone`：登记工作区的仓库、列出它们是否已克隆、按登记记录克隆。 |
| `scripts/lib/cli-resume.mjs` | `resume`：接续执行的提示词——接续点、先读的文档、基线、关口与交接指令，以及写剪贴板。 |
| `scripts/lib/board/server.mjs` | 看板的本地服务与 `board` 命令；看板页面在 `board/` 下，不需要构建。 |
| `scripts/lib/board/watch.mjs` | 看板对工作区文件（需求套件的文档与账本）的监听，文件安静下来后向服务报告一次变化。 |
| `scripts/lib/cli-*.mjs` | 各命令，每组命令一个模块。 |

## 文档

[使用手册](../../docs/zh-CN/asdm-backlogs/user-guide.md)从安装讲到第一个需求，再走过日常工作里的各个使用场景；agent 要遵守的规则在 [`SKILL.md`](SKILL.md)里，两种语言的全部文档列在[文档索引](../../docs/zh-CN/index.md)里。

## 开发

测试使用 Node.js 自带的测试运行器、内存数据库与临时目录，不需要网络。在仓库根目录运行本 skill 的测试：

```bash
node --test skills/asdm-backlogs-skill/tests/*.test.mjs
```

需要 `node:sqlite` 的测试在 Node.js 20 上跳过。

## 许可证

[Apache 2.0](../../LICENSE)。
