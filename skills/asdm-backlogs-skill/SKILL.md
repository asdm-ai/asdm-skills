---
name: asdm-backlogs-skill
description: "Tracks requirement suites of a workspace with the asdm-backlogs command line. It reads requirements, features, tasks and steps (codes REQ001, FT01, TASK1.1, STEP1.1.1) and the Hotfix record of a requirement (entries HOTFIX1, verification steps HOTFIX1.1) out of the documents under .asdm/workspace/backlogs, keeps their status in step between the documents and a tracking store, manages plans (a sprint, an iteration or a version), and carries the tracking data through Git in the ledger backlogs.jsonl. Use when the user asks to create, renumber, check, list or sync a requirement suite, to insert a feature, to record a Hotfix or the progress summary of its Plan, to open the local backlogs board, or when a task mentions REQ, FT, TASK, STEP or HOTFIX codes, a requirement suite, backlogs.jsonl or a Plan's progress summary."
license: Apache-2.0
compatibility: Requires Node.js 22.13 or later for the built-in node:sqlite, and Git for the documents and the ledger. The skill has no third-party packages. Its tests use in-memory databases and temporary directories only.
metadata:
  author: asdm-ai
  version: "0.1.20261221-1"
allowed-tools: Bash(node:*), Bash(git:*), Read, Edit
---

# asdm-backlogs-skill / ASDM Backlogs Skill

## When to use / 使用时机

**English.** Use this skill to track the requirement suites of a workspace — the documents under `.asdm/workspace/backlogs/` — with the `asdm-backlogs` command line. It reads the hierarchy of requirements, features, tasks and steps (codes `REQ001`, `FT01`, `TASK1.1`, `STEP1.1.1`) out of the documents, keeps their status in step between the documents and a tracking store, manages plans (a sprint, an iteration or a version) and the ledger `backlogs.jsonl` that carries the tracking data through Git.

**中文。** 用 `asdm-backlogs` 命令行跟踪工作区里的需求套件——`.asdm/workspace/backlogs/` 下的文档。它从文档里读出需求、特性、任务、步骤的层级（编号 `REQ001`、`FT01`、`TASK1.1`、`STEP1.1.1`），让文档与跟踪库里的状态保持一致，维护计划（计划有名称、说明、时间周期和状态，不再区分类型），并靠账本 `backlogs.jsonl` 经 Git 同步跟踪数据。

## Before the first command / 第一条命令之前

**English.** Node.js 22.13 or later is required: the tracking store of the personal mode uses the `node:sqlite` module that Node.js ships from that version on. The skill has no third-party packages and needs no installation step; Git is needed for the documents and the ledger.

**中文。** 需要 Node.js 22.13 或更高版本：个人模式的跟踪库使用 Node.js 自带的 `node:sqlite`，从这个版本起可以直接使用。本 skill 没有第三方依赖，不需要安装；文档与账本需要 Git。

## Command line / 命令行

`asdm-backlogs` below stands for `node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs`, or for `skills/asdm-backlogs-skill/bin/asdm-backlogs` in a checkout.
下文的 `asdm-backlogs` 指 `node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs`，在仓库检出中也可以用 `skills/asdm-backlogs-skill/bin/asdm-backlogs`。

```bash
asdm-backlogs init [--lang zh-CN | en-US]                      # once in a workspace
asdm-backlogs req create --slug <slug> --title <title>         # the next requirement number, with its documents
asdm-backlogs ft create --req REQnnn --slug <slug> --title <title> [--after FTnn]   # the next feature number of a requirement, or the next letter after a feature
asdm-backlogs req reserve <number> <slug>                     # keep a number for a requirement that is to come
asdm-backlogs sync                                            # import the ledger, register, align the statuses, export the ledger
asdm-backlogs check                                           # report the problems; change nothing
asdm-backlogs list [--req REQnnn] [--status <status>] [--deleted]  # the entries by level with their status; a requirement with its plan
asdm-backlogs renumber REQnnn                                 # a new number for a requirement whose number is in conflict
asdm-backlogs next [--req REQnnn]                              # the entries that can be started now, in their order
asdm-backlogs status <code> <status> [--force --reason "<why>"]  # the status of an entry: the store, the event, the document and the ledger together
asdm-backlogs work start <code> | work stop <code> | work list [--open]   # the work sessions
asdm-backlogs estimate <code> <hours>                         # the estimate of a task
asdm-backlogs schedule <code> [--start <day>] [--end <day>]    # the planned period of an entry
asdm-backlogs review passed <code>                             # record that the review of an entry passed
asdm-backlogs show <code>                                      # the status, the times, the hours, the dependencies and the events of an entry
asdm-backlogs files <code> [--req REQnnn]                        # the files linked to an entry, by their type
asdm-backlogs attach <code> <path> [--role <role>] [--type <type>]  # link a file no convention covers to an entry
asdm-backlogs detach <code> <path>                             # take the link away that a command made
asdm-backlogs dep add <code> depends_on <other>                # make an entry depend on another one; a circle is refused
asdm-backlogs dep remove <code> depends_on <other>             # take a dependency away
asdm-backlogs dep list [<code>]                                # the dependencies, or those of one entry
asdm-backlogs dep import [--req REQnnn]                        # the codes the lines of dependencies name become dependencies
asdm-backlogs remove <code> --yes                              # take an entry out of its documents and mark it as deleted
asdm-backlogs restore <code>                                    # take the mark of deletion away from an entry
asdm-backlogs plan create --name <name> [--start <day>] [--end <day>] [--status <status>]   # create a plan
asdm-backlogs plan update <plan> [--name <name>] [--start <day>] [--end <day>] [--status <status>]   # change a plan
asdm-backlogs plan remove <plan>                                # remove a plan
asdm-backlogs assign REQnnn [--to <plan>] [--none]              # put a requirement into a plan, or out of every plan
asdm-backlogs order REQnnn REQnnn …                             # the order of the requirements
asdm-backlogs workspace set --name <name> [--description <text>]   # the name and the description of the workspace
asdm-backlogs hotfix create --req REQnnn [--title <title>]   # the Hotfix record of a requirement, and an entry with the next number
asdm-backlogs board                                           # the local board of the personal mode, on http://localhost:5279
asdm-backlogs --version
```

**English.** `init` prepares a workspace: it finds the root that holds `.asdm`, completes the standard skeleton, takes the working language and creates the data directory `.asdm/workspace/.data/` with the tracking store, the settings and the ledger `backlogs.jsonl`. `hotfix create` makes the Hotfix record of a requirement from the template when it has none; with `--title` it appends an entry with the next number. A Hotfix record follows the Hotfix rules of the workspace: every entry has six sections (problem, root cause, fix, scope, verification, relation to the features), states its status — to triage, being fixed or landed — in the line of its date, and lists its verification steps as checkbox items `HOTFIX<n>.<sequence>`. `sync`, `check`, `list`, the progress summary and the board treat the entries and their verification steps like the other entries. `req create` and `ft create` allocate a number and write the documents from the templates in `assets/templates/`. A feature that is inserted between two features does not change their numbers: `ft create --after FT04` gives it the next capital letter after the number of the feature it follows (`FT04A`, then `FT04B`), its tasks and steps carry the letter as well (`TASK4A.1`, `STEP4A.1.1`), and it sorts after that feature and before the next one. The commands that create a document — `ft create` and `hotfix create` with a title — update the progress summary of the Plan at once, so that the new rows stand in their place without a further run of `sync`. `sync` is the command that keeps everything in step: it imports the ledger, registers what the documents hold, compares every status of a document with the store and writes the progress summary of every Plan between its two markers; run it after documents were changed by hand, after a pull and before a status is reported. `check` reports the same without changing anything; `list` reads the store and names the plan a requirement is in. `board` starts the local board on the fixed port 5279 of this machine and prints its address, `http://localhost:5279/`: the page opens there without an access token, for the board listens on this machine only. The board keeps the workspace in step before it reads and after it writes; it shows the statuses of the entries as the documents state them — a status is not changed on the board, which is for watching the entries change while work goes on. The board moves a requirement between the plans, puts the requirements of a plan in the order of the moment, creates requirements and plans, and opens a document; its interface answers only to a call that names this machine as its host, and it takes a write only from the page of the board. A command ends with exit code 1 when there is a conflict, when something is missing or when it could not be carried out, and with 2 for a command line that is not well formed.

**中文。** `init` 准备工作区：找到含 `.asdm` 的工作区根目录，补齐标准骨架，确定工作语言，建出数据目录 `.asdm/workspace/.data/`（跟踪库、设置文件与账本 `backlogs.jsonl`）。`hotfix create` 在需求还没有 Hotfix 记录时按模板建出它；带 `--title` 时追加一个条目并取下一个编号。Hotfix 记录沿用工作区的 Hotfix 规则：每个条目六节（问题、根因、修复、影响范围、验证、与特性的关系），在日期那一行写明状态（待排查、修复中、已落位），验证步骤是 `HOTFIX<n>.<序号>` 的勾选项。`sync`、`check`、`list`、进度概要与看板像对待其他条目一样对待条目与它的验证步骤。`req create` 与 `ft create` 取号，并用 `assets/templates/` 里的模板建出文档。在两个特性之间插入的特性不改动它们的编号：`ft create --after FT04` 给它前一个特性的编号后面下一个大写字母（`FT04A`，再插入是 `FT04B`），它的任务与步骤的编号也带这个字母（`TASK4A.1`、`STEP4A.1.1`），排序时排在前一个特性之后、下一个特性之前。建出文档的命令（`ft create`，以及带标题的 `hotfix create`）会立即更新 Plan 的进度概要，新的行直接出现在它该在的位置，不必再运行一次 `sync`。`sync` 负责保持一致：导入账本、登记文档里的条目、比较每个条目在文档与跟踪库里的状态、在每个 Plan 的两个标记之间写进度概要；手工改过文档、拉取之后、报告状态之前都运行它。`check` 报告同样的问题但不改动任何东西；`list` 读取跟踪库，并写明需求所在的计划。有冲突、有缺失或命令无法执行时以退出码 1 结束，`board` 在本机固定的 5279 端口启动个人版看板，并打印它的地址 `http://localhost:5279/`：页面在这个地址直接打开，不需要访问令牌——看板只监听本机。看板在读取之前和写入之后让工作区保持一致；条目的状态按文档显示，不在看板上修改——看板用来实时查看工作过程中各个条目的变化。看板在计划之间移动需求，按拖动调整计划里需求的先后，新建需求与计划，打开文档；接口只应答以本机地址为主机的调用，写入只接受来自看板页面的请求。有冲突、有缺失或命令无法执行时以退出码 1 结束，命令行写法不对时以 2 结束。

## Library / 程序库

| Module / 模块 | Contents / 内容 |
|---|---|
| `scripts/lib/schema.mjs` | The tracking store: its eight tables — the entries, the plans and their members, the links between entries, the events, the work sessions and the files linked to entries —, their indexes and the `meta` table / 跟踪库：八张表（条目、计划及其成员、条目之间的链接、变迁、工作时段、条目关联的文件）、索引与 `meta` 表 |
| `scripts/lib/tracking.mjs` | The events of an entry, the times and the work sessions that follow its status, the estimate and the planned period, and how a code names an entry / 条目的变迁、随状态变化的时间点与工作时段、预估与计划时间，以及按编号定位条目 |
| `scripts/lib/ready.mjs` | What an entry depends on, what it waits for and whether it can be started; the order of the entries that can be started / 条目的依赖、它在等待什么、现在能否开始，以及可以开始的条目的顺序 |
| `scripts/lib/files.mjs` | The files of a requirement suite: their type, the entry each belongs to by the convention of the directories or by a link in a document, and how the store keeps the links / 需求套件的文件：类型，按目录约定或文档链接归属到条目，以及跟踪库对这些关联的维护 |
| `scripts/lib/codes.mjs` | Parsing, formatting and allocating the four kinds of codes / 四种编号的解析、格式化与取号 |
| `scripts/lib/docs.mjs` | Reading a requirement suite out of its documents and locating an entry by document path and code / 从文档里读出需求套件，按“文档路径 + 编号”定位条目 |
| `scripts/lib/status.mjs` | The status values, their symbols and lines, and the three-way comparison that keeps documents and the store in step / 状态值、符号与状态行，以及保持文档与跟踪库一致的三方比较 |
| `scripts/lib/ledger.mjs` | Exporting the store to JSON Lines and importing it back with the revision rules / 把跟踪库导出为 JSON Lines，并按修订号规则导入 |
| `scripts/lib/progress.mjs` | The status line and the progress summary of a Plan / Plan 的状态行与进度概要 |
| `scripts/lib/tracking.mjs` | The events of an entry, the times and the work sessions that follow its status, the estimate and the planned period, and how a code names an entry / 条目的变迁、随状态变化的时间点与工作时段、预估与计划时间，以及按编号定位条目 |
| `scripts/lib/ready.mjs` | What an entry depends on, what it waits for and whether it can be started; the order of the entries that can be started / 条目的依赖、它在等待什么、现在能否开始，以及可以开始的条目的顺序 |
| `scripts/lib/backlogs.mjs` | The plans — a name, a description, a period and a status — and the name and the description of the workspace: creating a plan, changing it, removing it, putting a requirement into one and taking it out again / 计划（名称、说明、时间周期与状态）与工作区的名称和说明：新建、修改、删除计划，把需求放入计划与移出计划 |
| `scripts/lib/board/server.mjs` | The local service of the board and the `board` command: the interface of the board on the library, the page and the channel `GET /api/events` that tells the page of a change of the workspace / 看板的本地服务与 `board` 命令：建在程序库之上的看板接口、页面，以及向页面报告工作区变化的通道 `GET /api/events` |
| `scripts/lib/board/watch.mjs` | The watching of the files of the workspace for the board — the documents of the requirement suites and the ledger — which tells the service of a change once the files have stayed quiet / 看板对工作区文件（需求套件的文档与账本）的监听，文件安静下来后向服务报告一次变化 |
| `board/` | The page of the board — `index.html`, `app.js`, `markdown.js`, `style.css`, the texts of the page in a file per language under `locales/` with the list of the languages, and the official mark of asdm.ai `asdm-logo.svg` — served as it is, without a build; the plan view with a column for the requirements that are not scheduled and one per plan — the requirements of the plan that is selected stand in a list that is put in order by dragging a row onto another, and the number of the first column states the priority of the moment — and the view of one requirement with its features, tasks and steps and their statuses, shown as the documents state them. A click on the line of an entry shows the document beside a tree of the entries (`markdown.js` renders it), at the entry's place; at the right of the document stands the outline of the document — its headings, three levels deep below its title and indented by their level — and a click on one of them moves the document there, while its button folds it away to the right. The menu of the languages at the top right — a globe and a drop-down with the names of the languages — shows the page in another language without loading it anew, and the browser remembers the choice; without a choice the page takes the working language of the workspace, else Chinese. The words of the statuses of the entries, the names of the requirements and the plans, and the content of the documents stay as the documents state them / 看板页面——`index.html`、`app.js`、`markdown.js` 与 `style.css`，`locales/` 下按语言分开的文案文件与语言清单——不需要构建，由服务原样提供；计划视图有「未排期」一列和每个计划一列——所选计划的需求列成一张列表，把一行拖到另一行上即可调整先后，第一列的编号只代表当前的优先级——需求详情视图列出需求下的特性、任务与步骤，以及它们的状态（状态按文档显示，不在看板上修改）。点击条目所在的那一行，在条目树的旁边显示文档（由 `markdown.js` 渲染），并定位到该条目；文档的右侧是文档的目录——文档里的标题，大标题之下取三级，按层级缩进——点击其中一个，文档就移到那里；目录上的按钮把它向右折叠。顶栏右侧的语言菜单——地球图标与列出各语言名称的下拉框——让页面换成另一种语言而不重新加载，选择记在浏览器里；没有选择时取工作区的工作语言，没有时取中文。条目的状态文字、需求与计划的名称、文档的内容不随页面语言变化 |
| `scripts/lib/paths.mjs`, `manifest.mjs`, `workspace.mjs` | The root of the workspace and its paths; the manifest and `AGENTS.md`; opening the store / 工作区根目录与各路径；manifest 与 `AGENTS.md`；打开跟踪库 |
| `scripts/lib/cli-*.mjs` | The commands above, one module per group of commands / 上面的命令，每组命令一个模块 |

## Rules the agent must follow / agent 必须遵守的规则

1. **Codes come from the tool or from the documents.** A new requirement, feature, task or step gets its code from the command line or from the document that holds it; a code is never typed by hand. `REQ000` is reserved for the suite that describes this mechanism.
   **编号来自工具或文档。** 新的需求、特性、任务、步骤的编号由命令行分配，或取自所在的文档；不要手工编写编号。`REQ000` 保留给描述这套机制的需求套件。
2. **A status conflict is reported, not decided.** When a document and the tracking store both changed the status of an entry and now disagree, report the conflict and change neither side until the user decides.
   **状态冲突只报告、不裁决。** 文档与跟踪库都改了同一个条目的状态且两边不一致时，报告冲突，两边都不改，等用户决定。
3. **A write to a document changes the target line only.** The rest of the document stays as it was, byte for byte.
   **写文档时只改动目标行。** 文档的其余内容逐字节保持不变。
4. **Evidence is kept as it was produced; credentials never enter a product.** Archive the output of a command with its exit code; a token, a password or a key never goes into a document, a log or a ledger.
   **证据按原样保存，凭据不进产物。** 归档命令的输出与退出码；令牌、密码、密钥不写进文档、日志或账本。
5. **`init` comes first; `sync` follows every change.** Run `init` once in a workspace. Run `sync` after documents were changed by hand, after a pull and before a status is reported; `check` tells what `sync` would settle and what it would leave for the user.
   **先 `init`，每次改动后 `sync`。** 在一个工作区里先运行一次 `init`；手工改过文档、拉取之后、报告状态之前运行 `sync`；`check` 说明 `sync` 会处理什么、会把什么留给用户。
6. **The progress summary of a Plan belongs to `sync`; a status is changed with `status`.** Do not edit the table between `<!-- backlogs:progress:start -->` and `<!-- backlogs:progress:end -->` by hand, and do not change a status line or a checkbox in a document by hand: `asdm-backlogs status <code> <status>` writes the tracking store, records the event and writes the line back into the document; the summary follows at the next `sync`, which the page of the board runs before every read. A status that was changed in a document by hand is taken over by the next `sync`, recorded as read from the document and pointed out. The columns beyond the third are the Plan's own and are kept.
   **Plan 的进度概要由 `sync` 维护，状态用 `status` 修改。** 不要手工修改两个标记之间的表格，也不要手工改文档里的状态行或勾选框：`asdm-backlogs status <编号> <状态>` 写跟踪库、记变迁，并把状态行或勾选框写回文档；进度概要在下一次 `sync` 时更新（看板在每次读取之前都会运行它）。在文档里手改的状态，下一次 `sync` 会采用它，记为来自文档的变迁并给出提示。第三列以外的列属于 Plan，会原样保留。
7. **The board is for this machine alone, and it is stopped when the work with it is done.** `board` serves the page at `http://localhost:5279/` without an access token: the service listens on this machine only and answers a call only under a name of this machine. Every process of this machine can call its interface, as it can read the workspace itself; do not share the board with another machine — not through a proxy, not through a forwarded port.
   **看板只供本机使用，用完就停掉它。** `board` 在 `http://localhost:5279/` 提供页面，不需要访问令牌：服务只监听本机，只应答以本机地址为主机的调用。本机上的任何进程都能调用它的接口——正如它们本来就能读取工作区本身；不要把看板共享给别的机器——不经代理，也不经转发的端口。
8. **A fix to a feature that was merged is a Hotfix.** Record it with `hotfix create` in the Hotfix record of the requirement, with the six sections of the workspace's Hotfix rules; do not reopen the feature document and do not widen the feature. The entry is `HOTFIX<n>`, its verification steps `HOTFIX<n>.<sequence>`, the commit message carries the number, the evidence lies in `artifacts/hotfix<n>/`, and the entry is landed once the fix is merged and installed again.
   **已合入的特性出了问题是 Hotfix。** 用 `hotfix create` 记进需求的 Hotfix 记录，按工作区的 Hotfix 规则写齐六节；不重开特性的文档，也不扩大特性的范围。条目是 `HOTFIX<n>`，验证步骤是 `HOTFIX<n>.<序号>`，提交信息带编号，证据放在 `artifacts/hotfix<n>/`，修复合入并重新安装之后才是已落位。
9. **An inserted feature keeps the numbers of the features around it.** Take it with `ft create --after FTnn`: it gets the next letter after the number of the feature it follows (`FT04A` after `FT04`), and so do its tasks and steps. Never renumber the features of a requirement to make room for one.
   **插入的特性不改动前后特性的编号。** 用 `ft create --after FTnn` 取号：它得到前一个特性的编号后面下一个字母（`FT04` 之后是 `FT04A`），任务与步骤的编号随之带字母。不要为了给一个特性腾位置而给需求里的特性重新编号。
10. **An agent works with `next` and `status`.** Run `next` before starting and claim an entry it lists with `status <code> doing`; leave progress with `status <code> todo` when the work stops or is interrupted; complete the entry with `status <code> done` once its steps are done. When the command refuses, deal with the cause — an upstream entry that is not completed, steps that are open, an entry that is claimed —; carry a status through with `--force --reason "<why>"` only when it must go through after all. Do not change a status line or a checkbox by hand: a status changed in a document is taken over by the next `sync`, recorded as read from the document, and pointed out.
    **agent 用 `next` 与 `status` 工作。** 开始之前运行 `next`，用它列出的条目，以 `status <编号> doing` 认领；工作中断或结束时用 `status <编号> todo` 离开「进行中」；步骤都完成之后用 `status <编号> done` 完成条目。命令拒绝时先处理原因——上游条目没有完成、还有步骤没有完成、条目已被认领；确实需要放行才用 `--force --reason "<原因>"`。不要手工改状态行或勾选框：在文档里改了状态，下一次 `sync` 会采用它，记为来自文档的变迁并给出提示。
11. **Dependencies are made with `dep`; the line of dependencies is made by the command.** `dep add <code> depends_on <other>` makes an entry wait for another one until that is completed or cancelled, and `next` leaves the entry out until then; `dep import` turns the codes that the existing lines of dependencies name into dependencies and lists what it could not read. Do not edit the line of dependencies of a feature document by hand: `dep add` and `dep remove` write it.
    **依赖用 `dep` 维护，「前置依赖」一行由命令生成。** `dep add <编号> depends_on <另一个编号>` 让一个条目等待另一个条目，直到后者「已完成」或「已取消」，在那之前 `next` 不列出它；`dep import` 把现有「前置依赖」一行里能识别的编号转成依赖，并列出识别不了的内容。不要手工修改特性文档的「前置依赖」一行：`dep add` 与 `dep remove` 会写它。

12. **What is not done any more is cancelled or removed, not left behind.** An entry the documents hold no longer is marked as deleted by the next `sync` — with the entries under it — and comes back when a document holds it again; a document that cannot be read as a whole marks nothing. To take an entry out on purpose run `remove <code> --yes`: a requirement loses its directory, any other entry its section or its line, and nothing changes without `--yes`. What is not to be done any more is set to `cancelled` with `status`, so that its history stays; `restore <code>` takes the mark of deletion away, but does not bring back what the documents lost.
    **不再做的条目改为已取消或删除，不放任不管。** 文档里不再有的条目，下一次 `sync` 会标记为删除（连同它下面的条目），文档里重新出现时恢复；文档读不完整时不做标记。要主动删除用 `remove <编号> --yes`：需求删除目录，其他条目从文档里移除对应的小节或那一行；没有 `--yes` 时什么都不改。不打算再做的条目用 `status` 改为 `cancelled`，历史得以保留；`restore <编号>` 撤销删除标记，但不会把文档里已经删掉的内容找回来。

13. **The files of a requirement suite are linked to its entries by the convention of the directories and by the links in its documents.** The next `sync` links the Plan, the Solution, the Hotfix record and the review log to the requirement, a feature document to its feature, the files under `artifacts/FTnn/TASKn.n/` to the task, a test report or a set of screenshots at the top of `artifacts/FTnn/` to the feature, the files under `artifacts/hotfix<n>/` to the Hotfix entry and what lies under `assets/` to the requirement; a link in a document that reaches a file of the suites links the file to the entry of the document. A file no convention covers is linked with `attach <code> <path>` and unlinked with `detach`; `files <code>` lists the files of an entry, and `check` reports what cannot be attributed, the links that reach no file and the Git LFS objects that were not downloaded.
    **需求套件的文件按目录约定与文档里的链接关联到条目。** 下一次 `sync` 把 Plan、Solution、Hotfix 记录与评审记录关联到需求，特性文档关联到特性，`artifacts/FTnn/TASKn.n/` 下的文件关联到任务，`artifacts/FTnn/` 顶层的测试报告与截图集关联到特性，`artifacts/hotfix<n>/` 下的文件关联到 Hotfix 条目，`assets/` 下的关联到需求；文档里指向套件内文件的链接，把文件关联到文档所属的条目。约定覆盖不到的文件用 `attach <编号> <路径>` 登记、用 `detach` 取消；`files <编号>` 列出条目关联的文件，`check` 报告无法归属的文件、打不开的链接与未下载的 Git LFS 对象。
