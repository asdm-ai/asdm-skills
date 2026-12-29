# asdm-backlogs-skill 使用手册

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../../en-US/asdm-backlogs/user-guide.md) ｜ 中文

本手册从一个空的工作区讲到第一个需求，之后作为日常使用 `asdm-backlogs-skill` 的参考：跟踪的规则、命令，以及它们各自的使用场景。每条命令的参考在 [skill 的说明文档](../../../skills/asdm-backlogs-skill/README.zh-CN.md)里；agent 要遵守的规则在它的 [SKILL.md](../../../skills/asdm-backlogs-skill/SKILL.md)里。

## 1. 这个 skill 做什么

需求套件用文档来规划：一个需求有一份 Solution、一份 Plan 和每个特性一份文档；特性下有任务，任务下有步骤，状态写在各自的行里。这个 skill 把文档不善于保存的内容记在跟踪库里——条目现在的状态、开始与完成的时间、花费的时间、预估、工作时段、条目之间的依赖，以及属于条目的文件——并把状态写回文档，只读文档的 agent 仍然知道状态。

每一种变更都是一个命令：写跟踪库、记变迁、写文档。跟踪数据经账本随 Git 同步，工作区的每个检出看到同样的状态。本地看板在工作过程中展示计划、条目、接下来可以开始什么，以及每个条目的文件。

## 2. 快速开始

### 由 agent 引导安装

把下面这段提示词交给你用的 agent——CodeBuddy、Claude Code 或其他 agent 的对话框都可以。它让 agent 带你走完本快速开始的各步：安装 skill、问你它需要知道的事、准备工作区，边做边解释最初的几步。

```text
请一步一步帮我装好 asdm-backlogs-skill，然后教我怎样使用它。每一步都等我回答，不要猜任何值。

1. 检查是否安装了 Node.js 22.13 或更高版本（node --version）；没有安装时告诉我怎样安装。
2. 为你自己安装这个 skill：npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill -a <你的 agent 名称> -y——然后阅读已安装 skill 的 SKILL.md，此后遵守其中的规则。这个 skill 的命令行是安装目录里的入口脚本 scripts/asdm-backlogs.mjs，用 Node.js 运行它，并告诉我它的路径。
3. 问我工作区根目录在哪里——含有管理区 .asdm 的目录，.asdm 是一个独立的 Git 仓库——以及文档用哪种工作语言：zh-CN 或 en-US。没有 .asdm 目录时，先问我有没有远端的管理区仓库（名称建议以 -asdm 为后缀）：有就请我给出地址，用 git clone <远端地址> .asdm 把它克隆为工作区根目录下的 .asdm；没有就提出可以帮我建一个——建出 .asdm 目录并运行 init --init-git 把它初始化成 Git 仓库——并且只有在我同意后才做。
4. 在这个目录里用命令行运行：init --lang <我选的语言>。给我看输出，并解释建出了什么：标准骨架，以及 .asdm/workspace/.data/ 下的跟踪库与账本。
5. 和我一起创建第一个需求：问我要一个小写字母的简短标识和一个标题，然后运行 req create --slug <简短标识> --title "<标题>"，给我看它生成的文档——Solution、Plan 与评审记录——并说明怎样用 ft create --req REQ001 --slug <简短标识> --title "<标题>" 添加特性（它建出以特性编号命名的目录与特性概览），怎样用 task create --feature FT01 --slug <简短标识> --title "<标题>" 添加任务（每个任务是一份带 frontmatter 的文档，步骤写在它里面）。
6. 运行 sync 按文档重建跟踪库的索引，然后给我演示 next，并说明怎样工作：next 列出可以开始什么，status <编号> doing 认领一个条目，status <步骤> doing 开始一个步骤、status <步骤> done 完成它，status <编号> done 完成条目。只有在我要求时才修改状态。
7. 提出可以用 board 启动本地看板，并说明它在本机地址 http://localhost:5279/ 上打开、不需要访问令牌，只供本机使用。最后用几句话讲讲日常怎样使用：怎样让我规划一个特性、记录一天的工作、把需求排进计划，以及使用手册在哪里。
```

1. **安装**：把这个 skill 装给你的 agent；其他安装渠道见[安装页](../install.md)：

   ```bash
   npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
   ```

   agent 是 CodeBuddy 时，命令行在项目里的 `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs`；换成别的 agent 时，安装工具的摘要写明目录。本手册把这条命令行叫作 `asdm-backlogs`，可以设一个别名少打几个字：

   ```bash
   alias asdm-backlogs='node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs'
   ```

2. **准备工作区**（只需一次）。工作区根目录是含有管理区 `.asdm` 的目录——在标准化工作区里它是一个独立的 Git 仓库。管理区有两种建法：有远端的管理区仓库时（名称建议以 `-asdm` 为后缀），由你指定它的地址，用 `git clone <远端地址> .asdm` 克隆为工作区根目录下的 `.asdm`；没有这样的仓库时，先建出 `.asdm` 目录，再运行 `asdm-backlogs init --init-git` 把它初始化成 Git 仓库（它不提交，也不设置远端）。`init` 补齐标准骨架、确定工作语言，并在 `.asdm/workspace/.data/` 下建出跟踪库与账本；它同时检查 `.asdm` 本身是不是 Git 仓库，不是时其余步骤照常完成，报告的最后一行会提示：

   ```bash
   asdm-backlogs init --lang zh-CN
   ```

   之后要登记工作区里的仓库，用 `repo register`（见「基本指令」）；新拿到的检出按登记的记录用 `repo clone` 把各个仓库克隆到 `repos/` 下。

3. **创建第一个需求、它的特性与任务。** 编号由命令分配；文档按工作语言的模板生成——需求目录里有 Solution、Plan 与评审记录，特性是以编号命名的目录 `REQ001/FT01/`（里面是特性概览），任务是特性目录里一份带 frontmatter 的文档：

   ```bash
   asdm-backlogs req create --slug demo --title "一个需求"
   asdm-backlogs ft create --req REQ001 --slug login --title "登录"
   asdm-backlogs task create --feature FT01 --slug page --title "建页"
   ```

   任务文档里带一个步骤作为样板；步骤写在任务文档里，子项（验证动作、期望输出、断言、实测记录）用块状版式——标签单独占一行，内容写在下面缩进的行里。布局与写法见下文「文档的布局与转换」。

4. **按文档重建跟踪库的索引：**

   ```bash
   asdm-backlogs sync
   ```

5. **按 agent 工作的方式工作：** `next` 说出可以开始什么，`status` 认领一个条目，步骤都完成之后再完成它：

   ```bash
   asdm-backlogs next
   asdm-backlogs status TASK1.1 doing
   asdm-backlogs status STEP1.1.1 done
   asdm-backlogs status TASK1.1 done
   ```

6. **在工作过程中查看。** 看板默认监听本机的 5279 端口，并打印它的地址 http://localhost:5279/ ——在浏览器里打开它就是看板，不需要访问令牌；几个工作区同时使用时，用 `board --port <端口>` 各指定一个端口：

   ```bash
   asdm-backlogs board
   ```

## 3. 配置说明

这个 skill 没有环境变量，也没有要设置的凭据。能设置的只有工作区本身。

| 设置什么 | 在哪里 | 怎样设置 |
|---|---|---|
| 工作区根目录 | 含有 `.asdm` 的目录 | 在 `init` 之前建好；每条命令从运行时所在的目录找到它——这个目录本身，或者向上最近的一个。 |
| 工作语言 | 跟踪库 | 在 `init` 时用 `--lang zh-CN` 或 `--lang en-US` 选择；它决定命令写出的文档用什么语言——模板、状态文字、进度概要。要换语言，再运行一次 `init --lang <语言>`。 |
| 跟踪库 | `.asdm/workspace/.data/backlogs.db` | 由 `init` 建出；不入库。它是按文档重建的索引，表结构是版本 8；版本 6 或 7 的库在第一次打开时自动迁移（迁移之前先备份 `backlogs.db`）；更早版本的库不读取——遇到时拒绝运行并提示新建工作区（旧文档需要保留时按「文档的布局与转换」整理）。同一个工作区的各个检出应当使用同一版本的 skill。 |
| 账本 | `.asdm/workspace/.data/backlogs.jsonl` | 每条改动跟踪库的命令和 `sync` 都会写出它；随仓库入库，跟踪数据因此经 Git 同步。 |
| 设置文件 | `.asdm/workspace/.data/settings.json` | 工作区的名称与说明，用 `workspace set` 设置；随仓库入库。 |
| agent 命令行 | 设置文件的 `agent` 组 | 看板发起 agent 动作时启动的命令行：`command`、`args`、`model`（缺省是 `codebuddy`、不带参数、`glm-5.4`），以及时限与并发——一轮没有进展的时限（`noProgressTimeoutMs`，缺省 2 分钟）、评估一轮的时限（`turnTimeoutMs`，缺省 1 分钟）、执行一轮的时限（`runTurnTimeoutMs`，缺省 30 分钟）、同时评估与同时执行的个数（`evalConcurrency`、`runConcurrency`，缺省 3 与 2）、排队的上限（`queueLimit`，缺省 20）。按需要手工编辑；命令行本身要先安装并登录。 |

个人版看板不需要凭据：它只监听本机（`127.0.0.1`），在浏览器里打开 `http://localhost:5279/` 即可；接口只应答以本机地址为主机的调用，写入只接受来自看板页面的请求。本机上的任何进程都能调用看板的接口，所以看板只在本机里使用——不要把 5279 端口转发或代理给别的机器。

需要 Node.js 22.13 或更高版本（跟踪库使用 Node.js 自带的 SQLite），以及用于文档与账本的 Git；不安装任何第三方包。

## 4. 基本指令

命令的形式是 `asdm-backlogs <命令> [参数]`，`asdm-backlogs --help` 列出全部命令。同一个工作区里的几个需求可能持有同一个编号——每个需求都有自己的 `TASK1.1`——，命令遇到两个条目时，用 `--req REQnnn` 指明需求。

| 分组 | 命令 | 作用 |
|---|---|---|
| 需求套件 | `init [--init-git]`、`req create`、`req reserve`、`ft create`、`task create`、`hotfix create`、`renumber`、`paths`、`vocab list`、`vocab suggest`、`vocab add`、`vocab remove` | 准备工作区（检查管理区 `.asdm` 是不是 Git 仓库，不是时在报告里提示；`init --init-git` 把它初始化成仓库，不提交、不设置远端）；分配编号并按模板建出文档；为以后的需求预留编号；在两个特性之间插入特性（`ft create --after FT04` 得到 `FT04A`）；建出需求的 Hotfix 记录并追加条目；为编号冲突的需求取新编号。 |
| 跟踪 | `sync`、`check`、`list` | 导入账本、按文档重建跟踪库的索引、写进度概要并导出账本；只报告工作区的问题（含 frontmatter 不符合数据字典、评审通过后被改动），不改动任何东西；列出条目与状态（`list --deleted` 也列出已标记为删除的条目）。 |
| 工作 | `next`、`status`、`work`、`estimate`、`schedule`、`review passed`、`verify`、`verify passed`、`hours confirm`、`show` | 列出现在可以开始的条目；修改状态——变迁、文档的 frontmatter（或步骤行方括号里的标记）与索引一起变化；手动开关工作时段并列出时段；记录 agent 工时与人工时两个预估、计划时间与评审通过（agent 的结论，或代记人的确认）；运行步骤的验证动作与断言并追加工具捕获的实测记录；确认人工时；列出条目的全部跟踪信息。 |
| 依赖 | `dep add`、`dep remove`、`dep list` | 维护条目之间的依赖；成环被拒绝，frontmatter 的 `depends_on` 由命令生成。 |
| 删除 | `remove <编号> --yes`、`restore <编号> --from <提交>` | 主动删除条目的文档（需求或特性删除目录）并记进变迁；从 Git 的历史里取回文档。 |
| 文件 | `files <编号>`、`attach <编号> <路径>`、`detach <编号> <路径>`、`paths <编号>` | 列出条目关联的文件；为约定覆盖不到的文件登记或取消关联（写进 frontmatter 的 `files`）；给出条目的文档与证据目录的位置。 |
| 计划与工作区 | `plan create`、`plan update`、`plan remove`、`assign`、`order`、`workspace set` | 新建、修改、删除计划；把需求排进计划或移出计划；调整需求的顺序；设置工作区的名称与说明。 |
| 看板 | `board [--port <端口>]` | 在本机启动本地看板并打印它的地址，默认端口 5279（也可以用环境变量 `ASDM_BOARD_PORT` 指定）；端口被占用时不启动，并推荐一个本机可用的端口；条目行上有动作入口，顶栏有活动中心。 |
| 仓库 | `repo register <名称> <地址>`、`repo list`、`repo clone [<名称>]` | 把工作区的仓库登记进 `.asdm/config.json` 并重新生成 `AGENTS.md`（不克隆）；列出登记的仓库与它们是否已克隆；按登记的记录把仓库克隆到 `repos/<名称>/` 下。 |
| 接续 | `resume (--req REQnnn \| --code <编号>) [--copy]` | 输出接续执行的提示词，粘贴到新会话即可从接续点继续；`--copy` 同时复制到剪贴板。 |
| 用量 | `usage export` | 把 token 用量与 agent 工时按需求、特性、任务、步骤导出成 CSV，写到标准输出；`--req REQnnn` 只导出一个需求。 |

命令被执行时退出码是 `0`；被拒绝或无法执行时是 `1`——编号不存在、`status` 的规则、冲突——，命令行写法不对时是 `2`；消息里会说明原因。

## 5. 使用场景

### 规划一个需求套件

文档就是计划。需求用 `req create` 创建，特性用 `ft create` 创建，两者都按工作语言的模板生成；然后由人或 agent 写出 Solution、需求的 Plan 和各个特性的文档——做什么、怎样做，以及带着验证的任务与步骤。`sync` 把文档里的条目登记进跟踪库，并根据特性文档的状态行在 Plan 的两个标记之间写出进度概要；这张表不手工修改。

编号来自命令或文档；新条目的编号从不手工编写。要插在两个已有特性之间的特性不改动它们的编号：`ft create --req REQ001 --slug review --title "评审" --after FT04` 插入 `FT04A`，它的任务与步骤的编号也带这个字母（`TASK4A.1`、`STEP4A.1.1`），排序时排在 `FT04` 之后、`FT05` 之前。

### agent 的日常工作：看、认领、完成

开始之前，agent 运行 `next`。它列出现在可以开始的任务与 Hotfix 条目——待开始、没有被阻塞、它依赖的条目都已「已完成」或「已取消」——，每个条目写明标题、所属计划或「未排期」、预估与上游依赖。进行中的条目不列出，所以几个 agent 不会认领同一个条目。

```bash
asdm-backlogs next
asdm-backlogs status TASK1.1 doing      # 认领：记下状态、实际开始的时间，并开一段工作时段
asdm-backlogs status STEP1.1.1 done      # 步骤做完就勾选
asdm-backlogs status TASK1.1 done       # 步骤都完成之后
```

工作中断或结束时，agent 用 `status TASK1.1 todo` 离开「进行中」，工作时段随之关闭。每条命令都写跟踪库、记变迁、把状态行或步骤行的标记写回文档并导出账本；看板不刷新也会显示变化。

步骤像任务一样跟踪：步骤行方括号里的一个字符表示它的状态——`[ ]` 待开始、`[>]` 进行中、`[x]` 已完成、`[!]` 阻塞、`[-]` 已取消；用 `status STEP1.1.1 doing` 开始一个步骤（所在的条目随之进入进行中），用 `status STEP1.1.1 done` 完成它；设为阻塞要写原因：`status <编号> blocked --reason "<原因>"`。

子状态是元状态下的细分，按条目类型在整个工作区共用，默认不定义。用 `vocab add task.doing coding --zh 编码中 --en CODING` 为任务的「进行中」定义一个子状态，再用 `status TASK1.1 coding` 设置；命令行与看板显示「进行中 · 编码中」。写入元状态（例如 `status TASK1.1 doing`）会清掉子状态；用 `vocab remove` 移除子状态时，还有条目在用它就被拒绝。

`status` 把守硬规则：上游依赖没有完成时不进入「进行中」；步骤没有全部完成时不进入「已完成」；条目已在「进行中」且工作时段没有结束时（有人在做）也不再次进入「进行中」。命令以退出码 `1` 结束并说明原因。需要判断的部分留给 agent：上游其实已经完成、只是没有标记时，先处理原因；确实需要放行时，用 `--force --reason "<原因>"`，原因记入变迁。

### 用依赖安排工作顺序

一个依赖让条目等待另一个条目，直到后者「已完成」或「已取消」；在此之前 `next` 不列出它：

```bash
asdm-backlogs dep add TASK2.1 depends_on TASK1.1
asdm-backlogs dep list
asdm-backlogs dep import                        # 现有「前置依赖」一行里的编号转成依赖
```

依赖可以加在任意两个条目之间，并沿整条链路计算；添加时成环会被拒绝。特性文档的「前置依赖」一行由 `dep add` 与 `dep remove` 写出，不手工修改。在看板上，等待中的条目标出它在等待什么，可以展开整条链路。

### 预估、时间与工作时段

预估在规划时按任务记录，单位是小时；特性或需求的预估是它下面各条目之和：

```bash
asdm-backlogs estimate TASK1.1 2
asdm-backlogs schedule TASK1.1 --start 2026-01-06 --end 2026-01-10
asdm-backlogs review passed FT01
asdm-backlogs show TASK1.1
```

`show` 列出条目的状态、各个时间点（创建、评审通过、计划、实际开始、实际完成）、预估与实际工作时长、它依赖的条目、关联的文件与变迁。条目没有自己的计划时间时，取所属计划的起止日期。

条目进入「进行中」时开一段工作时段，离开时关掉；实际工作时长是各段之和。超过一天没有结束的时段由 `check` 报告——做这个条目的 agent 可能中断了——用 `work stop <编号>` 补关。`work start <编号> --note "<文字>"` 手动开一段；`work list --open` 只列进行中的。

### 计划：排了什么，先后怎样

一个计划装着若干需求；一个需求最多在一个计划里，不在任何计划里的需求就是未排期。这些命令与看板共用同一批函数：

```bash
asdm-backlogs plan create --name "迭代 1" --start 2026-01-06 --end 2026-01-31 --status active
asdm-backlogs assign REQ001 --to "迭代 1"
asdm-backlogs order REQ002 REQ001               # 需求当前的优先级
asdm-backlogs assign REQ001 --none              # 移出所有计划
```

`next` 先列出进行中的计划里的条目，再是规划中的计划、已完成的计划，未排期的需求排在最后。在看板上，需求可以在计划之间拖动并调整顺序。

### 在文档里手改了状态

在文档里直接改 frontmatter 的 `status` 或步骤行方括号里的标记，下一次 `sync` 仍然采用——文档是唯一的来源，跟踪库是按它重建的索引；这次变化记为来自文档的变迁，输出里写明采用了几处，提醒下次用 `status`。文档与跟踪库之间没有「两边都改了」的冲突：手工改了跟踪库的，重建索引时按文档改回来。

### 文档的布局与转换

新布局里每个条目有自己的文档，每份进入 backlogs 的 `.md` 文档都带 frontmatter：

- 需求目录 `REQnnn/`：Plan `REQnnn-Plan-<简短标识>.md`、Solution、草稿、`review-log.md`、`decisions/`（每条决策一份文档）、`assets/`、`artifacts/`。
- 特性目录 `REQnnn/FTnn/`（以特性编号命名）：特性概览 `REQnnn-FTnn-<简短标识>.md`，每个任务一份文档 `TASKn.n-<简短标识>.md`（步骤写在它里面），证据在 `artifacts/TASKn.n/`。
- Hotfix 条目：`REQnnn/hotfix/HOTFIX<n>-<简短标识>.md`，证据在 `hotfix/artifacts/HOTFIX<n>/`。

frontmatter 的字段分四段、每段内顺序固定：标识（`kind`、`code`、`title`）、状态与评审（`status`、`review`、`reviewed_at`、`reviewed_by`、`decision`……）、归属与计划（`feature`、`depends_on`、`owner`、`assignee`、`summary`、`deliverables`、两个预估、计划日期）、环境与日期。不是主线文档的把 `kind` 写成 `document`。模板在 skill 的 `assets/templates/<语言>/` 里，`ft create`、`task create`、`hotfix create` 按模板建出文档。

旧布局（特性文档在需求目录顶层、任务是它下面的小节、Hotfix 条目在一个记录文件里）的文档需要保留时，先在副本上按下面的规则手工整理，整理之后运行 `sync` 与 `check`：

1. 每个特性：建出 `FTnn/` 目录，把特性文档移进去作为概览（文件名不变），按 `feature.md` 模板补 frontmatter——`kind: "feature"`、`code: "FTnn"`、`title`、`status`（原来的状态行）与评审字段；把「前置依赖」一行改写成 `depends_on`，正文里的环境信息改写成 frontmatter 的对应字段。
2. 每个任务小节：拆成 `FTnn/TASKn.n-<简短标识>.md`，按 `task.md` 模板补 frontmatter（`kind: "task"`、`feature: "FTnn"`、`status`），步骤原样移入文档的「执行和验收步骤」下；子项改用块状版式，实测记录每条一行、按日志的格式写。
3. Hotfix 记录的每个条目：拆成 `hotfix/HOTFIX<n>-<简短标识>.md`，按 `hotfix.md` 模板补 frontmatter（`status` 取原来日期那一行上的状态，`date`、`found_in` 照抄）。验证步骤可以保留原来的写法——期望结果写在步骤的说明里、没有子项；这样的步骤 `check` 不报告。
4. 其他进入 backlogs 的 `.md` 文档（评审记录、参考文档等）补 `kind: "document"` 与需求的 `code`；决策写成 `decisions/DECISION<n>-<简短标识>.md`，写明谁裁决、人的原话、何时与裁决了什么。
5. 旧版本写出的跟踪库、账本与设置不迁移：整理完文档后新建工作区的数据目录（删除 `.asdm/workspace/.data/` 后运行 `init`），再运行 `sync` 重建索引与计划的归属。

### 删除与取消

文档里不再有的条目在下一次 `sync` 时标记为删除（连同它下面的条目），文档里重新出现时恢复、沿用原来的记录；文档读不完整时不做标记。要主动删除：

```bash
asdm-backlogs remove TASK1.2                  # 被拒绝：没有 --yes 时什么都不改
asdm-backlogs remove TASK1.2 --yes            # 任务文档被删除；条目与步骤一并标记
asdm-backlogs restore TASK1.2 --from <提交>   # 文档从 Git 历史取回；条目随之恢复，沿用原来的记录
```

需求与特性删除它们的目录，任务与 Hotfix 条目删除它们的文档，步骤删除它在任务文档里的那几行；分配过的编号不再分配。不打算再做的条目用 `status` 改为 `cancelled`，历史得以保留。

### 证据、报告与条目的文件

需求套件的文件按目录约定关联到条目：Plan、Solution、评审记录、`decisions/` 下的决策文档、需求目录顶层的其他 `.md` 文档与 `assets/` 下的文件属于需求，特性概览属于特性，任务的文档属于该任务，`FTnn/artifacts/TASKn.n/` 下的文件属于任务，`FTnn/artifacts/` 下的其余文件属于特性，`hotfix/artifacts/HOTFIX<n>/` 下的文件属于 Hotfix 条目。文档里指向套件内文件的链接，把文件关联到文档所属的条目。下一次 `sync` 时登记。

```bash
asdm-backlogs files TASK1.1
asdm-backlogs attach TASK1.2 docs/notes.md           # 约定覆盖不到的文件
asdm-backlogs detach TASK1.2 docs/notes.md
asdm-backlogs check
```

`check` 报告无法归属的文件与目录、文档里打不开的链接（证据文档除外——历史实测的记录按写出时的原样保存，文档移动后其中的链接不再维护），以及未下载的 Git LFS 对象。在看板上，条目的行与条目树上显示它关联文件的数量，「浏览文件」列出整个需求目录：文本、图片与 PDF 在页面内显示，其他类型用系统应用打开。

### 同一个工作区的几个检出

跟踪数据经账本 `backlogs.jsonl` 随仓库同步。`sync` 在读文档之前先导入账本：修订号比跟踪库里大的记录替换它，修订号相同而内容不同的是冲突，会被报告；编号被另一条记录占用也是冲突——用 `renumber REQnnn` 给需求取新编号。跟踪库本身不入库；新的检出在第一次 `sync` 时由账本与文档得到它。

### 已合入特性的 Hotfix

对已合入并安装的特性做缺陷修复或调整，不重开特性的文档；它是一个 Hotfix。`hotfix create --req REQ001 --title "看板空白"` 在需求的 `hotfix/` 下按模板建出条目的文档并取下一个编号（`HOTFIX1`）；条目有六节——问题、根因、修复、影响范围、验证、与特性的关系——验证步骤是勾选项，带 `verify`、`expect` 子项。状态写在 frontmatter 的 `status` 里，与其它条目相同（待开始、进行中、已完成、阻塞、已取消），用 `status HOTFIX1 doing` 与 `status HOTFIX1 done` 修改；修复合入并重新安装之后，把条目设为已完成。证据放在 `hotfix/artifacts/HOTFIX<n>/` 下。

### 用量与导出

agent 每一轮的 token 用量与耗时记在跟踪库的用量表里：看板发起的会话在每一轮结束后读取一次，归到会话对应的条目上——这是准确的归属；不经看板的会话（命令行、IDE 里的 agent）在下一次 `sync` 时采集，按每次模型调用结束时的时刻归到当时开着工作时段的条目上，同一轮里连续落在同一条目上的调用记成一行——同一时刻有几个并列的候选时只归到需求，这是估算。看板在三处显示用量：条目行上（token 数，以及「工作时段」与「模型调用」两种口径的耗时，写明是哪一种）、需求与特性页的统计条（「Token 用量」）、活动中心的会话详情（「每一轮的用量」：输入的缓存命中与未命中、输出的思考、模型调用次数与耗时、额度）。

```bash
asdm-backlogs usage export                     # 全部需求
asdm-backlogs usage export --req REQ001        # 一个需求
```

导出的 CSV 是 UTF-8、带表头，需求、特性、任务、步骤各一行，数字是它自己与下级的合计；需求那一行还加上只计入需求、没有归属到条目的用量。每一列是：编号、层级、轮次、模型调用次数、输入 token、其中缓存命中、其中缓存未命中、输出 token、其中思考、额度、工作时段（小时）、模型调用耗时（小时）。额度由命令行给出，没有给出时留空。读取失败的会话由 `check` 提示，不计入问题数；记录文件还在的，下一次 `sync` 会重试。

### 看板

`asdm-backlogs board` 在本机的 5279 端口启动本地看板，并打印它的地址 `http://localhost:5279/`；在浏览器里打开它就是看板，不需要访问令牌；按 Ctrl+C 停止。看板在读取之前发现工作区的文件（文档、证据、账本、设置）自上次同步之后有变化时，才让工作区保持一致，所以工作过程中的每个变化都会显示出来；页面之外的会话的用量最晚十秒后更新。它列出接下来可以开始的条目、每个条目在等待什么、预估与实际工作时长、进行中的工作时段。计划在看板上管理：需求在计划之间拖动并调整顺序，计划在这里新建与修改。打开一个需求——在计划列表里点它的编号，或访问 `/requirements/<编号>`——直接进入阅读视图并打开它的 Plan 文档；没有 Plan 文档的需求在文档的位置写明。条目的筛选、排序与展开都在计划列表里进行。在阅读视图里，文档显示在条目树旁边并带有目录，条目的文件列在它下面，文本、图片与 PDF 在页面内显示。页面的语言在右上角的菜单里选择；文档与状态文字保持工作区的工作语言。看板只供本机使用：服务只监听 `127.0.0.1`，只应答以本机地址为主机的调用，写入只接受来自看板页面的请求；不要把这个端口转发给别的机器。

**看板上的动作。** 看板的每一处改动都经命令层写入，`status` 的规则在看板上同样成立。条目行上的动作分四类：

- **不经 agent 的**：「下一步」里的条目点「开始」（或勾选后「开始所选」）立即变为进行中；「暂停」「阻塞」（填写原因）「取消」直接写入；下级都已完成时「完成」直接写入。变迁里记为看板上的人。
- **需要判断的状态动作**：条目还不可开始时，行上是「请 agent 分析」——agent 只读文档，说明原因与建议，不写入，条目不变；确实需要时在活动中心里填写原因「强制放行」。下级未完成时点「完成」，agent 找出有通过的实测记录却没有勾选的步骤，请人确认；确认后先勾选这些步骤，再完成条目。
- **提议动作**：「分析依赖」读特性文档的「前置依赖」与「前置条件」提出依赖表，「对齐进度」找出步骤都完成、任务却没标完成这类不一致；两者都停在「等待你确认」，人在活动中心里确认或放弃后由服务端写入。
- **执行与起草**：「交给 agent 执行」认领条目，从第一个未完成的步骤继续做，进度与执行过的命令显示在活动中心，结束后自动核对条目能否完成；「起草文档」为需求起草 Hotfix 条目，或为还没有任务的特性细化任务与步骤，产出是文档改动，由人在 IDE 里审阅。

**活动中心。** 顶栏的「活动」打开活动中心（`/activity`）：看板的会话按排队中、执行中、已结束分组，可以筛选；点一行看详情——agent 的结论与理由、提议的方案（在这里确认或放弃）、执行过的命令与输出、每一轮的用量、改动的文件与新登记的条目、校验的结果。需要人处理的会话（等待确认、被拒绝、校验没有通过）带标记。另有「看板之外发起的条目」一组：命令行或 IDE 里的 agent 认领、仍在进行中的条目，带开始时间、最近一次变迁与会话标识。

**交给自己的 agent：「复制交接指令」。** 「下一步」里的条目行上有「复制交接指令」，它把一段完整的提示词放进剪贴板（页面上也显示出来，可以手工复制）：指明条目与所在文档、让 agent 先用 `status <编号> doing` 认领、按步骤执行并记录实测输出、结束时用 `status <编号> done` 与 `sync` 收尾。把这段提示词交给你自己的 agent——IDE 里的对话框，或命令行的非交互模式——它认领的条目就出现在活动中心的「看板之外发起的条目」里。

**并行与条目锁。** 点一下动作就立刻提交，可以继续做别的。评估同时最多 3 个，提交逐个进行；执行与起草同时最多 2 个，同一特性里同时只跑一个。有会话在排队或执行的条目，连同它的上级与下级都被锁住：行上显示会话的阶段，不提供动作；取消这次会话之后立即解锁。排队的会话最多 20 个。看板重启后，没有结束的会话列为已中断。

**几个工作区各用一个端口。** 看板的端口在本机是唯一的：默认的 5279 上同时只能有一个工作区的看板。几个工作区同时使用时，给各自的看板指定一个端口——`asdm-backlogs board --port 5282`，或者设置环境变量 `ASDM_BOARD_PORT`；两者都给出时以 `--port` 为准。指定的端口必须是 1 至 65535 的整数，否则按用法错误结束。端口已被占用时看板不启动，报错写出实际使用的端口，说明这个工作区的看板可能已经在运行，并检测本机可用的端口、推荐一个与对应的启动命令；推荐的端口只保证那一刻在本机可用，各个工作区另外约定占用的端口它并不知道——确认之后再用它启动，也可以自己指定别的端口。

### 新会话用 `resume` 接续

开一个新会话时不必手写「读哪些文档、从哪一步开始」。`asdm-backlogs resume --req REQnnn` 输出一段可以直接粘贴到新会话的提示词：先读的文档（需求的 Plan 文档、接续点所在的特性文档、约定文档与 skill 的说明）、接续点（第一个未完成的特性与任务里第一个没有勾选的步骤）、特性文档写明的工作分支与工作目录、已安装 skill 与跟踪库表结构的当前基线、必须停下的关口（合并、发布、安装、推送之前先请用户确认），以及接续点所在条目的交接指令。要从指定的条目接续时用 `asdm-backlogs resume --code <编号>`；带 `--copy` 时提示词同时进剪贴板。它只读取，不改动任何东西。

## 6. agent 要遵守的规则

规则写在 [`SKILL.md`](../../../skills/asdm-backlogs-skill/SKILL.md)里；最重要的几条：

- 用 `next` 与 `status` 工作：开始之前运行 `next`，用 `status <编号> doing` 认领，工作中断时离开「进行中」，步骤都完成后完成条目。命令被拒绝时先处理原因；确实需要放行才带原因放行。
- 文档是唯一的来源，跟踪库是它的索引；不要手工写跟踪库。
- 写文档时只改动目标行。
- 手工改过文档、每次拉取之后都运行 `sync`；`check` 说明 `sync` 会处理什么。
- 证据按原样保存；看板只供本机使用，用完就停掉它。
- 已合入的特性出了问题是 Hotfix；插入的特性不改动前后特性的编号。
- 不再做的条目改为已取消或删除，不放任不管。
- 看板拉起的 agent 以 bypass permissions 启动，不限定写入范围；写到了哪里由校验层在会话结束后列出，保留或回退由人决定。
- 跟踪库的表结构是版本 6，这个版本不读取更早的版本：合并、发布、安装与文档的转换要按顺序进行。

## 7. 常见问题

- **看板上写「agent 命令行不可用」，或者动作的会话很快就失败了。** 看板启动时检查设置文件 `agent` 组里的命令行（缺省是 `codebuddy`），检查的方式是运行它的 `--version`：命令不存在、不在 `PATH` 里，或者启动后第一次握手失败——最常见的原因是没有登录——都会这样显示，命令行给出的错误跟在后面。先在终端里运行同一个命令确认它已安装并已登录；命令行不在 `PATH` 里时，把 `command` 改成它的完整路径；模型或参数不对时改 `model` 与 `args`。改完重新启动看板。不需要 agent 的动作（「下一步」里的开始、暂停、阻塞、取消、下级都已完成时的完成）不受影响。
- **升级到这一版时旧工作区怎么办？** 这一版不读取旧版本写出的跟踪库、账本与设置，也不做迁移：最省事的做法是新建工作区——在新的目录里 `init`，再用 `req create`、`ft create`、`task create` 重建还在做的需求；旧文档需要保留时，按「文档的布局与转换」的规则在副本上手工整理，整理之后删除旧的数据目录、运行 `init` 与 `sync`。合并特性分支之后要紧接着发布、安装并转换，中间不要用新版本的代码打开真实工作区；正在运行的个人版看板在安装之前先停掉，转换完成之后重新启动。
- **「<编号> is held by several entries (REQ001, REQ002); name the requirement with --req」。** 两个需求持有同一个编号。在命令上加 `--req REQnnn`。
- **「<编号> is marked as deleted; restore it with asdm-backlogs restore <编号> first」。** 文档里没有这个条目，它被标记为删除了；文档里重新有了它之后，用 `restore` 恢复。
- **「<编号> cannot be set to …」，退出码 `1`。** `status` 的规则拒绝了这次修改；消息里写明它在等待哪些条目，或哪些步骤还没有完成。先处理原因；确实需要放行时用 `--force --reason "<原因>"`。
- **「the tracking store has schema version 5; this version of the skill reads version 6 and no earlier one」。** 新版本的 skill 读到了旧版本的跟踪库：它不做升级。旧文档需要保留时按「文档的布局与转换」整理，然后新建工作区的数据目录（见「升级到这一版时旧工作区怎么办」）；否则新建工作区。反过来——跟踪库的版本比 skill 读取的新——说明旧版本的 skill 打开了新版本的跟踪库：在工作区的每个检出里更新它。
- **「the tracking store is missing …; run asdm-backlogs init first」。** 工作区还没有准备好，或者新检出的跟踪库还没有建出来：运行 `init`。
- **`sync` 以退出码 `1` 结束，报告「编号冲突」。** 编号被两份文档占用：用 `renumber` 给需求取新编号，或删去多出来的那份文档。
- **「端口 5279 已被占用」。** 这个工作区的看板可能已经在运行；先停掉它再启动。确实是另一个工作区的看板占着端口时，报错会推荐一个本机可用的端口与启动命令（`asdm-backlogs board --port <推荐的端口>`）：确认之后用推荐的端口启动，或者自己指定一个。几个工作区同时使用时，给各自的看板指定不同的端口（`--port <端口>` 或环境变量 `ASDM_BOARD_PORT`）。
- **`init` 提示「.asdm 本身不是 Git 仓库」。** 跟踪数据与文档只保存在本机，没有版本记录。把它变成仓库有两种做法：有远端的管理区仓库时（名称建议以 `-asdm` 为后缀），用 `git clone <远端地址> .asdm` 克隆到工作区根目录下；没有时运行 `asdm-backlogs init --init-git` 在 `.asdm` 里执行 `git init`（它不提交，也不设置远端，这两件事由你决定）。`.asdm` 位于上级项目的仓库之内不算——管理区自己必须是一个仓库。
- **`check` 报告有工作时段超过一天没有结束。** 做这个条目的 agent 可能中断了：用 `work stop <编号>` 结束它。
- **文档怎样在本机打开？** 「打开文档」把文档交给系统用来打开 Markdown 文件的应用程序。
- **这个 skill 需要服务器吗？** 不需要。跟踪库是本地的 SQLite 文件，账本是仓库里的一个文本文件；不向网络发送任何东西。
- **看板需要登录或访问令牌吗？** 不需要。个人版看板只监听本机，在浏览器里打开 `http://localhost:5279/` 即可；因此不要把 5279 端口转发给别的机器。

获取帮助与参与贡献：问题与疑问用仓库的[问题模板](https://github.com/asdm-ai/asdm-skills/issues/new/choose)，并注明属于哪个 skill；安全问题按[安全政策](../../../SECURITY.md)报告；参与贡献见[贡献指南](../../../CONTRIBUTING.md)。
