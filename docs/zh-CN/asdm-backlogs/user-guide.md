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
3. 问我工作区根目录在哪里——含有管理区 .asdm 的目录，.asdm 是一个独立的 Git 仓库——以及文档用哪种工作语言：zh-CN 或 en-US。没有 .asdm 目录时，提出可以帮我建一个，并且只有在我同意后才建。
4. 在这个目录里用命令行运行：init --lang <我选的语言>。给我看输出，并解释建出了什么：标准骨架，以及 .asdm/workspace/.data/ 下的跟踪库与账本。
5. 和我一起创建第一个需求：问我要一个小写字母的简短标识和一个标题，然后运行 req create --slug <简短标识> --title "<标题>"，给我看它生成的文档——Solution、Plan 与评审记录——并说明怎样用 ft create --req REQ001 --slug <简短标识> --title "<标题>" 添加特性，特性的任务与步骤怎样写在文档里。
6. 运行 sync 把文档里的条目登记进跟踪库，然后给我演示 next，并说明怎样工作：next 列出可以开始什么，status <编号> doing 认领一个条目，status <步骤> done 勾选一个步骤，status <编号> done 完成条目。只有在我要求时才修改状态。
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

2. **准备工作区**（只需一次）。工作区根目录是含有管理区 `.asdm` 的目录——在标准化工作区里它是一个独立的 Git 仓库，名为 `-asdm`；没有的话先建出来。`init` 补齐标准骨架、确定工作语言，并在 `.asdm/workspace/.data/` 下建出跟踪库与账本：

   ```bash
   asdm-backlogs init --lang zh-CN
   ```

3. **创建第一个需求。** 编号由命令分配；Solution、Plan 与评审记录按工作语言的模板生成：

   ```bash
   asdm-backlogs req create --slug demo --title "一个需求"
   asdm-backlogs ft create --req REQ001 --slug login --title "登录"
   ```

   特性文档里带一个任务和一个步骤作为样板；特性的计划就写在它里面——由人来写，或者由 agent 来写。

4. **把文档里的条目登记进跟踪库：**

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

6. **在工作过程中查看。** 看板监听在本机的 5279 端口，并打印它的地址 http://localhost:5279/ ——在浏览器里打开它就是看板，不需要访问令牌：

   ```bash
   asdm-backlogs board
   ```

## 3. 配置说明

这个 skill 没有环境变量，也没有要设置的凭据。能设置的只有工作区本身。

| 设置什么 | 在哪里 | 怎样设置 |
|---|---|---|
| 工作区根目录 | 含有 `.asdm` 的目录 | 在 `init` 之前建好；每条命令从运行时所在的目录找到它——这个目录本身，或者向上最近的一个。 |
| 工作语言 | 跟踪库 | 在 `init` 时用 `--lang zh-CN` 或 `--lang en-US` 选择；它决定命令写出的文档用什么语言——模板、状态文字、进度概要。要换语言，再运行一次 `init --lang <语言>`。 |
| 跟踪库 | `.asdm/workspace/.data/backlogs.db` | 由 `init` 建出；不入库。表结构在新版本的 skill 打开它时升级；升级不可撤销，所以同一个工作区的各个检出应当使用同一版本的 skill。旧版本的副本会回答「the tracking store has schema version …; this version of the skill reads version …」，这时更新它。 |
| 账本 | `.asdm/workspace/.data/backlogs.jsonl` | 每条改动跟踪库的命令和 `sync` 都会写出它；随仓库入库，跟踪数据因此经 Git 同步。 |
| 设置文件 | `.asdm/workspace/.data/settings.json` | 工作区的名称与说明，用 `workspace set` 设置；随仓库入库。 |

个人版看板不需要凭据：它只监听本机（`127.0.0.1`），在浏览器里打开 `http://localhost:5279/` 即可；接口只应答以本机地址为主机的调用，写入只接受来自看板页面的请求。本机上的任何进程都能调用看板的接口，所以看板只在本机里使用——不要把 5279 端口转发或代理给别的机器。

需要 Node.js 22.13 或更高版本（跟踪库使用 Node.js 自带的 SQLite），以及用于文档与账本的 Git；不安装任何第三方包。

## 4. 基本指令

命令的形式是 `asdm-backlogs <命令> [参数]`，`asdm-backlogs --help` 列出全部命令。同一个工作区里的几个需求可能持有同一个编号——每个需求都有自己的 `TASK1.1`——，命令遇到两个条目时，用 `--req REQnnn` 指明需求。

| 分组 | 命令 | 作用 |
|---|---|---|
| 需求套件 | `init`、`req create`、`req reserve`、`ft create`、`hotfix create`、`renumber` | 准备工作区；分配编号并按模板建出文档；为以后的需求预留编号；在两个特性之间插入特性（`ft create --after FT04` 得到 `FT04A`）；建出需求的 Hotfix 记录并追加条目；为编号冲突的需求取新编号。 |
| 跟踪 | `sync`、`check`、`list` | 让文档与跟踪库保持一致并导出账本；只报告工作区的问题、不改动任何东西；列出条目与状态（`list --deleted` 也列出已标记为删除的条目）。 |
| 工作 | `next`、`status`、`work`、`estimate`、`schedule`、`review passed`、`show` | 列出现在可以开始的条目；修改状态——跟踪库、变迁、文档与账本一起变化；手动开关工作时段并列出时段；记录以小时计的预估、计划时间与评审通过时间；列出条目的全部跟踪信息。 |
| 依赖 | `dep add`、`dep remove`、`dep list`、`dep import` | 维护条目之间的依赖；成环被拒绝，特性文档的「前置依赖」一行由命令生成。 |
| 删除 | `remove <编号> --yes`、`restore <编号>` | 主动把条目从文档里移除并标记为删除；撤销删除标记。 |
| 文件 | `files <编号>`、`attach <编号> <路径>`、`detach <编号> <路径>` | 列出条目关联的文件；为约定覆盖不到的文件登记或取消关联。 |
| 计划与工作区 | `plan create`、`plan update`、`plan remove`、`assign`、`order`、`workspace set` | 新建、修改、删除计划；把需求排进计划或移出计划；调整需求的顺序；设置工作区的名称与说明。 |
| 看板 | `board` | 在本机的 5279 端口启动本地看板，打印它的地址 `http://localhost:5279/`。 |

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

工作中断或结束时，agent 用 `status TASK1.1 todo` 离开「进行中」，工作时段随之关闭。每条命令都写跟踪库、记变迁、把状态行或勾选框写回文档并导出账本；看板不刷新也会显示变化。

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

### 在文档里手改了状态，以及冲突

在文档里直接改状态行或勾选框，下一次 `sync` 仍然采用；这次变化记为来自文档的变迁，输出里写明采用了几处，提醒下次用 `status`。文档与跟踪库都改了同一个条目的状态且两边不一致时，`sync` 报告冲突，两边都不改，等用户决定；它以退出码 `1` 结束。`check` 报告同样的问题而不改动任何东西。

### 删除与取消

文档里不再有的条目在下一次 `sync` 时标记为删除（连同它下面的条目），文档里重新出现时恢复、沿用原来的记录；文档读不完整时不做标记。要主动删除：

```bash
asdm-backlogs remove TASK1.2                  # 被拒绝：没有 --yes 时什么都不改
asdm-backlogs remove TASK1.2 --yes            # 它的小节从文档里移除；条目与步骤一并标记
asdm-backlogs restore TASK1.2                 # 撤销删除标记；小节不会写回文档
```

需求删除目录，其他条目移除对应的小节或那一行；分配过的编号不再分配。不打算再做的条目用 `status` 改为 `cancelled`，历史得以保留。

### 证据、报告与条目的文件

需求套件的文件按目录约定关联到条目：Solution、Plan、Hotfix 记录与评审记录属于需求，特性文档属于特性，`artifacts/FTnn/TASKn.n/` 下的文件属于任务，`artifacts/FTnn/` 顶层的测试报告与截图集属于特性，`artifacts/hotfix<n>/` 下的文件属于 Hotfix 条目，`assets/` 下的文件属于需求。文档里指向套件内文件的链接，把文件关联到文档所属的条目。下一次 `sync` 时登记。

```bash
asdm-backlogs files TASK1.1
asdm-backlogs attach TASK1.2 docs/notes.md           # 约定覆盖不到的文件
asdm-backlogs detach TASK1.2 docs/notes.md
asdm-backlogs check
```

`check` 报告无法归属的文件与目录、文档里打不开的链接，以及未下载的 Git LFS 对象。在看板上，条目的行与条目树上显示它关联文件的数量，「浏览文件」列出整个需求目录：文本、图片与 PDF 在页面内显示，其他类型用系统应用打开。

### 同一个工作区的几个检出

跟踪数据经账本 `backlogs.jsonl` 随仓库同步。`sync` 在读文档之前先导入账本：修订号比跟踪库里大的记录替换它，修订号相同而内容不同的是冲突，会被报告；编号被另一条记录占用也是冲突——用 `renumber REQnnn` 给需求取新编号。跟踪库本身不入库；新的检出在第一次 `sync` 时由账本与文档得到它。

### 已合入特性的 Hotfix

对已合入并安装的特性做缺陷修复或调整，不重开特性的文档；它是一个 Hotfix。`hotfix create --req REQ001 --title "看板空白"` 在需求的 Hotfix 记录里追加一个条目并取下一个编号（`HOTFIX1`）；条目有六节——问题、根因、修复、影响范围、验证、与特性的关系——验证步骤是勾选项。它的状态写在日期那一行（待排查、修复中、已落位），用 `status HOTFIX1 doing` 与 `status HOTFIX1 done` 修改；修复合入并重新安装之后才是已落位。证据放在 `artifacts/hotfix<n>/` 下。

### 看板

`asdm-backlogs board` 在本机的 5279 端口启动本地看板，并打印它的地址 `http://localhost:5279/`；在浏览器里打开它就是看板，不需要访问令牌；按 Ctrl+C 停止。看板在每次读取之前让工作区保持一致，所以工作过程中的每个变化都会显示出来。它列出接下来可以开始的条目、每个条目在等待什么、预估与实际工作时长、进行中的工作时段，并提供认领条目的命令，方便交给 agent。状态不在看板上修改——看板用来查看；状态用 `status` 修改。计划在看板上管理：需求在计划之间拖动并调整顺序，计划在这里新建与修改。在阅读视图里，文档显示在条目树旁边并带有目录，条目的文件列在它下面，文本、图片与 PDF 在页面内显示。页面的语言在右上角的菜单里选择；文档与状态文字保持工作区的工作语言。看板只供本机使用：服务只监听 `127.0.0.1`，只应答以本机地址为主机的调用，写入只接受来自看板页面的请求；不要把这个端口转发给别的机器。

## 6. agent 要遵守的规则

规则写在 [`SKILL.md`](../../../skills/asdm-backlogs-skill/SKILL.md)里；最重要的几条：

- 用 `next` 与 `status` 工作：开始之前运行 `next`，用 `status <编号> doing` 认领，工作中断时离开「进行中」，步骤都完成后完成条目。命令被拒绝时先处理原因；确实需要放行才带原因放行。
- 状态冲突只报告、不裁决。
- 写文档时只改动目标行。
- 手工改过文档、每次拉取之后都运行 `sync`；`check` 说明 `sync` 会处理什么。
- 证据按原样保存；看板只供本机使用，用完就停掉它。
- 已合入的特性出了问题是 Hotfix；插入的特性不改动前后特性的编号。
- 不再做的条目改为已取消或删除，不放任不管。

## 7. 常见问题

- **「<编号> is held by several entries (REQ001, REQ002); name the requirement with --req」。** 两个需求持有同一个编号。在命令上加 `--req REQnnn`。
- **「<编号> is marked as deleted; restore it with asdm-backlogs restore <编号> first」。** 文档里没有这个条目，它被标记为删除了；文档里重新有了它之后，用 `restore` 恢复。
- **「<编号> cannot be set to …」，退出码 `1`。** `status` 的规则拒绝了这次修改；消息里写明它在等待哪些条目，或哪些步骤还没有完成。先处理原因；确实需要放行时用 `--force --reason "<原因>"`。
- **「the tracking store has schema version 3; this version of the skill reads version 4」。** 新版本的 skill 读到了还没有升级的跟踪库：运行一次 `asdm-backlogs sync`，它把跟踪库带到这个版本读取的版本。反过来——跟踪库的版本比 skill 读取的新——说明旧版本的 skill 打开了升级后的跟踪库：在工作区的每个检出里更新它。
- **「the tracking store is missing …; run asdm-backlogs init first」。** 工作区还没有准备好，或者新检出的跟踪库还没有建出来：运行 `init`。
- **`sync` 以退出码 `1` 结束，报告「状态冲突」或「编号冲突」。** 状态两边都改了，或者编号被两条记录占用；由人决定状态，或者用 `renumber` 给需求取新编号。
- **「端口 5279 已被占用」。** 这个工作区的看板可能已经在运行；先停掉它再启动。
- **`check` 报告有工作时段超过一天没有结束。** 做这个条目的 agent 可能中断了：用 `work stop <编号>` 结束它。
- **文档怎样在本机打开？** 「打开文档」把文档交给系统用来打开 Markdown 文件的应用程序。
- **这个 skill 需要服务器吗？** 不需要。跟踪库是本地的 SQLite 文件，账本是仓库里的一个文本文件；不向网络发送任何东西。
- **看板需要登录或访问令牌吗？** 不需要。个人版看板只监听本机，在浏览器里打开 `http://localhost:5279/` 即可；因此不要把 5279 端口转发给别的机器。

获取帮助与参与贡献：问题与疑问用仓库的[问题模板](https://github.com/asdm-ai/asdm-skills/issues/new/choose)，并注明属于哪个 skill；安全问题按[安全政策](../../../SECURITY.md)报告；参与贡献见[贡献指南](../../../CONTRIBUTING.md)。
