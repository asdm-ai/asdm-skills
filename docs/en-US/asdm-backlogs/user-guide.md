# asdm-backlogs-skill user guide

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../../zh-CN/asdm-backlogs/user-guide.md)

This guide leads from an empty workspace to the first requirement and then serves as the reference for everyday work with `asdm-backlogs-skill`: the rules of the tracking, the commands and the scenarios they are used in. The reference of every command is in the [README of the skill](../../../skills/asdm-backlogs-skill/README.md); the rules an agent follows are in its [SKILL.md](../../../skills/asdm-backlogs-skill/SKILL.md).

## 1. What the skill does

A requirement suite is planned in documents: a requirement has a Solution, a Plan and one document per feature; a feature has tasks, a task has steps, each with its status written in its line. The skill keeps, in a tracking store, what the documents cannot hold well — the status as it is now, the time an entry was started and completed, the time worked on it, the estimate, the work sessions, the dependencies between entries and the files that belong to an entry — and writes the status back into the documents, so that an agent that only reads the documents still knows it.

Every change is a command: it writes the tracking store, records an event and writes the document. The tracking data travels through Git in a ledger, so every clone of the workspace sees the same state. A local board shows the plans, the entries, what can be started next and the files of each entry while work goes on.

## 2. Quick start

### Agent-guided installation

Hand this prompt to your agent — in the chat of CodeBuddy, Claude Code or whichever agent you use. It lets the agent lead you through the steps of this quick start: it installs the skill, asks you what it needs to know, prepares the workspace, and explains the first steps as it goes.

```text
You are setting up asdm-backlogs-skill for me, step by step, and then teaching me how to use it. Wait for my answer at each step and never guess a value.

1. Check that Node.js 22.13 or later is installed (node --version) and tell me what to do when it is missing.
2. Install the skill for yourself: npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill -a <your agent> -y — then read the SKILL.md of the installed skill and follow its rules from now on. The command line of the skill is the entry script scripts/asdm-backlogs.mjs inside the installed directory; call it with Node.js and tell me its path.
3. Ask me where the workspace root is — the directory that holds the management area .asdm, a Git repository of its own —, and which working language the documents should have: zh-CN or en-US. When there is no .asdm directory, ask me first whether I have a remote management-area repository (its name is best suffixed -asdm): when I have one, ask for its address and clone it as .asdm in the root of the workspace with git clone <remote-url> .asdm; when I do not, offer to create one — create the .asdm directory and run init --init-git to make it a Git repository — and do so only with my consent.
4. In that directory run the command line with: init --lang <the language I chose>. Show me the output and explain what was created: the standard skeleton, the tracking store and the ledger under .asdm/workspace/.data/.
5. Create the first requirement with me: ask me for a short slug in lower-case letters and a title, then run req create --slug <slug> --title "<title>" and show me the documents it made — the Solution, the Plan and the review log — and explain how a feature is added with ft create --req REQ001 --slug <slug> --title "<title>" (it creates the directory named by the code of the feature and the overview of the feature), and how to add a task with task create --feature FT01 --slug <slug> --title "<title>" (every task is a document with a frontmatter of its own, with its steps in it).
6. Run sync to build the index of the tracking store out of the documents, then show me next and explain how work is done: next lists what can be started, status <code> doing claims an entry, status <step> doing starts a step, status <step> done completes it and status <code> done completes the entry. Change a status only when I ask for it.
7. Offer to start the local board with board and explain that it opens at http://localhost:5279/ on this machine, without an access token, and that it is for this machine alone. Finish with a short guide to everyday use: how to ask you to plan a feature, to record the work of a day, to put a requirement into a plan, and where the user guide is.
```

1. **Install the skill** for your agent; the other channels are on the [installation page](../install.md):

   ```bash
   npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
   ```

   With CodeBuddy as the agent, the command line is `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs` inside the project; the installer's summary names the directory for another agent. This guide calls the command line `asdm-backlogs`; an alias saves typing:

   ```bash
   alias asdm-backlogs='node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs'
   ```

2. **Prepare the workspace once.** The workspace root is the directory that holds the management area `.asdm` — a Git repository of its own in the standard workspace. There are two ways of getting the management area: with a remote management-area repository (its name is best suffixed `-asdm`), you give its address and clone it as `.asdm` in the root of the workspace with `git clone <remote-url> .asdm`; without one, create the `.asdm` directory and run `asdm-backlogs init --init-git` to make it a Git repository — nothing is committed and no remote is set. `init` completes the standard skeleton, takes the working language and creates the tracking store and the ledger under `.asdm/workspace/.data/`; it also checks whether `.asdm` is a Git repository of its own, and when it is not the rest is carried out as usual and the last line of the report says so:

   ```bash
   asdm-backlogs init --lang zh-CN
   ```

   To register the repositories of the workspace afterwards, use `repo register` (see "Basic commands"); a fresh clone clones them under `repos/` by what is registered with `repo clone`.

3. **Create the first requirement, its feature and its task.** The numbers are allocated by the commands; the documents are written from the templates in the working language — the Solution, the Plan and the review log in the directory of the requirement, the feature as the directory `REQ001/FT01/` named by its code with the overview of the feature in it, and the task as a document with a frontmatter in the directory of the feature:

   ```bash
   asdm-backlogs req create --slug demo --title "A requirement"
   asdm-backlogs ft create --req REQ001 --slug login --title "Sign in"
   asdm-backlogs task create --feature FT01 --slug page --title "Build the page"
   ```

   The document of the task comes with a step as a pattern; the steps are written in the document of their task, and their parts — the verification, the expected output, the assertions and the recorded results — in the block form: the label on a line of its own, the content indented below it. The layout and the way of writing are in "The layout of the documents, and the conversion" below.

4. **Build the index of the tracking store out of the documents:**

   ```bash
   asdm-backlogs sync
   ```

5. **Work the way an agent works:** `next` says what can be started, `status` claims an entry and completes it once its steps are done:

   ```bash
   asdm-backlogs next
   asdm-backlogs status TASK1.1 doing
   asdm-backlogs status STEP1.1.1 done
   asdm-backlogs status TASK1.1 done
   ```

6. **Watch while work goes on.** The board listens on port 5279 of this machine by default and prints its address, http://localhost:5279/ — opening it in a browser shows the board; no access token is needed. With several workspaces at once, give each its own port with `board --port <port>`:

   ```bash
   asdm-backlogs board
   ```

## 3. Configure

The skill has no environment variables and no credentials to set. What can be set is the workspace itself.

| What | Where | How it is set |
|---|---|---|
| The workspace root | The directory that holds `.asdm` | Created before `init`; every command finds it from the directory it runs in — itself or the nearest one above it. |
| The working language | The tracking store | Chosen at `init` with `--lang zh-CN` or `--lang en-US`; it decides the language of the documents the commands write — the templates, the status words, the progress summary. Run `init --lang <language>` again to change it. |
| The tracking store | `.asdm/workspace/.data/backlogs.db` | Created by `init`; ignored by Git. It is an index built again out of the documents, of structure version 8; a store of version 6 or 7 is migrated the first time it is opened — back up `backlogs.db` before —; a store of an earlier version is not read: the skill refuses to run and points to creating a new workspace (documents of the earlier layout that are to be kept are rearranged as "The layout of the documents, and the conversion" says). Every clone of one workspace should use the same version of the skill. |
| The ledger | `.asdm/workspace/.data/backlogs.jsonl` | Written by every command that changes the store and by `sync`; committed with the repository, so the tracking data travels through Git. |
| The settings | `.asdm/workspace/.data/settings.json` | The name and the description of the workspace, set with `workspace set`; committed with the repository. |
| The agent command line | The `agent` group of the settings file | The command line the board starts for an agent action: `command`, `args` and `model` — `codebuddy`, no arguments and `glm-5.4` by default —, with its limits — the time without progress (`noProgressTimeoutMs`, 2 minutes by default), the time of a turn of an assessment (`turnTimeoutMs`, 1 minute), the time of a turn of an execution (`runTurnTimeoutMs`, 30 minutes), how many assessments and executions run at once (`evalConcurrency`, `runConcurrency`, 3 and 2) and the limit of the queue (`queueLimit`, 20). Edit it by hand when needed; the command line itself has to be installed and logged in first. |

The board of the personal mode needs no credential: it listens on this machine only (`127.0.0.1`) and opens at `http://localhost:5279/` in a browser; its interface answers a call only under a name of this machine, and it takes a write only from the page of the board. Every process of this machine can call the interface of the board, so the board is used on this machine alone — do not forward or proxy port 5279 to another machine.

Node.js 22.13 or later is needed — the tracking store uses the SQLite that Node.js ships — and Git for the documents and the ledger; no third-party package is installed.

## 4. Basic commands

A command is `asdm-backlogs <command> [arguments]`; `asdm-backlogs --help` lists them. Several requirements of one workspace can hold the same code — each has its own `TASK1.1` —, so a command that meets two entries asks for the requirement with `--req REQnnn`.

| Group | Commands | What they do |
|---|---|---|
| The suite | `init [--init-git]`, `req create`, `req reserve`, `ft create`, `task create`, `hotfix create`, `renumber`, `paths`, `vocab list`, `vocab suggest`, `vocab add`, `vocab remove` | Prepare the workspace — `init` checks whether the management area `.asdm` is a Git repository and says so in its report when it is not; `init --init-git` makes it a repository without committing and without a remote —; allocate numbers and write the documents from the templates — the directory of a requirement, the directory and the overview of a feature, the document of a task, the document of a Hotfix entry —; keep a number for a requirement that is to come; insert a feature between two features (`ft create --after FTnn`); give a requirement whose number is in conflict a new number; state where the document and the directory of artifacts of an entry lie; list, suggest, add and take out the values of the two tables a workspace configures. |
| The tracking | `sync`, `check`, `list` | Import the ledger, build the index of the store again out of the documents, write the progress summaries and export the ledger; report the problems of the workspace — a frontmatter that does not follow the data dictionary, a document changed after its review passed — without changing anything; list the entries with their status. |
| The work | `next`, `status`, `work`, `estimate`, `schedule`, `review passed`, `verify`, `verify passed`, `hours confirm`, `show` | List the entries that can be started now; change the status — the event, the frontmatter of the document (or the character in the brackets of a step's line) and the index change together —; open and close a work session by hand and list them; record the two estimates — the agent hours and the human hours —, the planned period and the review passed (the conclusion of an agent, or the confirmation of a person); run the verification and the assertions of a step and append the record the tool captured; confirm the human hours; state everything known about an entry. |
| The dependencies | `dep add`, `dep remove`, `dep list` | Keep the dependencies between entries; a circle is refused, and the `depends_on` of the frontmatter is written by the command. |
| Removal | `remove <code> --yes`, `restore <code> --from <commit>` | Take the documents of an entry out on purpose — a requirement or a feature loses its directory — and record it; take the documents back out of the history of Git. |
| The files | `files <code>`, `attach <code> <path>`, `detach <code> <path>`, `paths <code>` | List the files linked to an entry; link or unlink a file that no convention covers — it is written into the `files` of the frontmatter —; state where the document and the directory of artifacts of an entry lie. |
| The plans and the workspace | `plan create`, `plan update`, `plan remove`, `assign`, `order`, `workspace set` | Create, change and remove a plan; put a requirement into a plan or out of every plan; set the order of the requirements; name the workspace. |
| The board | `board [--port <port>]` | Start the local board and print its address, port 5279 by default — the environment variable `ASDM_BOARD_PORT` sets it as well; when the port is taken the board does not start and a port that is free on this machine is recommended; the lines of the entries carry the actions, and "Activity" at the top opens the activity center. |
| The repositories | `repo register <name> <url>`, `repo list`, `repo clone [<name>]` | Register the repositories of the workspace in `.asdm/config.json` and compile `AGENTS.md` again — nothing is cloned; list the registered repositories and whether each is cloned; clone them under `repos/<name>/` by what is registered. |
| Resuming | `resume (--req REQnnn \| --code <code>) [--copy]` | Write the prompt a new session is pasted into to go on from the point to resume from; with `--copy` it is put on the clipboard as well. |
| The usage | `usage export` | Write the usage of the tokens and the hours of the agents as CSV to the standard output, by requirement, feature, task and step; `--req REQnnn` for one requirement. |

The exit code is `0` when a command was carried out, `1` when it was refused or could not be — an unknown code, a rule of `status` —, and `2` for a command line that is not well formed; the message says which.

## 5. Usage scenarios

### Planning a requirement suite

The documents are the plan. A requirement is created with `req create`, a feature with `ft create`, and both come from templates in the working language; a person or an agent then writes the Solution, the Plan of the requirement and the documents of the features — what is to be done, how, and the tasks and steps with their verification. `sync` registers what the documents hold and writes the progress summary of the Plan between its two markers from the status lines of the feature documents; the table is not edited by hand.

Codes come from the commands or from the documents; a code is never typed by hand for a new entry. A feature that belongs between two existing ones does not renumber them: `ft create --req REQ001 --slug review --title "Review" --after FT04` inserts `FT04A`, whose tasks and steps carry the letter as well (`TASK4A.1`, `STEP4A.1.1`) and which sorts after `FT04` and before `FT05`.

### The daily work of an agent: see, claim, complete

Before starting, the agent runs `next`. It lists the tasks and the Hotfix entries that can be started now — not started, not blocked, with every entry they depend on completed or cancelled —, each with its title, the plan its requirement is in or `not scheduled`, its estimate and what it depends on. An entry in progress is not listed, so that two agents do not claim the same entry.

```bash
asdm-backlogs next
asdm-backlogs status TASK1.1 doing      # claim it: the status, the time of the actual start and a work session are recorded
asdm-backlogs status STEP1.1.1 done      # tick the steps as they are done
asdm-backlogs status TASK1.1 done       # once every step is done
```

When the work stops or is interrupted, the agent leaves the entry with `status TASK1.1 todo`; the work session is closed. Each command writes the tracking store, records the event, writes the status line or the checkbox back into the document and exports the ledger; the board shows the change without being refreshed.

`status` guards the hard rules: an entry is not set in progress while an entry it depends on is not completed, not while its own steps are open before it is completed, and not while it is in progress with a work session that is open — someone is working on it. The command ends with the code `1` and names the reason. What needs a judgment is left to the agent: when an upstream entry was in fact completed and only not marked so, the agent first deals with the cause; when a status must be carried through after all, `--force --reason "<why>"` does it and the reason is recorded with the event.

### Ordering the work with dependencies

A dependency makes an entry wait for another one until that is completed or cancelled, and `next` leaves it out until then:

```bash
asdm-backlogs dep add TASK2.1 depends_on TASK1.1
asdm-backlogs dep list
asdm-backlogs dep import                        # the codes in the existing lines of dependencies become dependencies
```

A dependency may join any two entries and is followed through the whole chain; a circle is refused when it is added. The line of dependencies of a feature document is written by `dep add` and `dep remove` and is not edited by hand. On the board, an entry that waits for another one is marked with what it waits for, and the whole chain can be shown.

### Estimates, time and work sessions

The estimate is recorded in hours on a task when the work is planned; the estimate of a feature or of a requirement is the sum of the entries under it:

```bash
asdm-backlogs estimate TASK1.1 2
asdm-backlogs schedule TASK1.1 --start 2026-01-06 --end 2026-01-10
asdm-backlogs review passed FT01
asdm-backlogs show TASK1.1
```

`show` states the status, the times — created, review passed, planned, actually started, actually completed —, the estimate and the time worked on an entry, the entries it depends on, the files linked to it and its events. Without a period of its own, an entry takes the period of the plan its requirement is in.

A work session opens when an entry comes into progress and closes when it leaves it; the time worked is the sum of its sessions. A session that is open for more than a day is reported by `check` — the agent that worked on it may have been interrupted — and is closed with `work stop <code>`. `work start <code> --note "<text>"` opens a session by hand; `work list --open` lists the open ones.

### Plans: what is scheduled, and in which order

A plan holds requirements; a requirement is in at most one plan, and one that is in no plan is not scheduled. The commands do what the board does, through the same functions:

```bash
asdm-backlogs plan create --name "Iteration 1" --start 2026-01-06 --end 2026-01-31 --status active
asdm-backlogs assign REQ001 --to "Iteration 1"
asdm-backlogs order REQ002 REQ001               # the priority of the moment
asdm-backlogs assign REQ001 --none              # out of every plan
```

`next` lists the entries of the active plans first, then those of the plans that are being planned, then those of the completed plans, and the requirements that are not scheduled last. On the board, a requirement is dragged from one plan to another and into order.

### A status changed in a document by hand

The `status` of a frontmatter, or the box of a step, changed in a document by hand is still taken over by the next `sync` — the documents are the one source and the store is an index built again out of them; the change is recorded as read from the document and the output points out how many were taken over, so that `status` is used the next time. There is no conflict between a document and the store any more: what was written into the store by hand is set back by the documents when the index is built again.

### The layout of the documents, and the conversion

In the new layout every entry has a document of its own, and every `.md` document that enters the backlogs carries a frontmatter:

- The directory of a requirement `REQnnn/`: the Plan `REQnnn-Plan-<slug>.md`, the Solution, drafts, `review-log.md`, `decisions/` with one document per decision, `assets/` and `artifacts/`.
- The directory of a feature `REQnnn/FTnn/`, named by its code: the overview of the feature `REQnnn-FTnn-<slug>.md` and one document per task `TASKn.n-<slug>.md`, with its steps in it; the evidence under `artifacts/TASKn.n/`.
- A Hotfix entry: `REQnnn/hotfix/HOTFIX<n>-<slug>.md`, with its evidence under `hotfix/artifacts/HOTFIX<n>/`.

The fields of a frontmatter stand in four segments, in a fixed order inside each: the identity (`kind`, `code`, `title`), the status and the review (`status`, `review`, `reviewed_at`, `reviewed_by`, `decision`, …), the ownership and the plan (`feature`, `depends_on`, `owner`, `assignee`, `summary`, `deliverables`, the two estimates, the planned dates), and the environment and the dates. A document that is no main-line document states `kind: "document"`. The templates lie in `assets/templates/<language>/` of the skill; `ft create`, `task create` and `hotfix create` write the documents from them.

When documents of the earlier layout — a feature document at the top of the directory of the requirement with its tasks as sections, and the Hotfix entries in one record — are to be kept, rearrange them by hand on a copy with the rules below, then run `sync` and `check`:

1. Every feature: make the directory `FTnn/`, move the feature document into it as the overview (its name stays), and add the frontmatter by the template `feature.md` — `kind: "feature"`, `code: "FTnn"`, `title`, `status` (the former status line) and the fields of the review; write the line of dependencies as `depends_on` and the environment information of the body as the fields of the frontmatter.
2. Every section of a task: split it into `FTnn/TASKn.n-<slug>.md` with the frontmatter of the template `task.md` (`kind: "task"`, `feature: "FTnn"`, `status`); move the steps as they are under the heading of the steps of the document; write their parts in the block form and every recorded result on a line of its own in the form of a log.
3. Every entry of the Hotfix record: split it into `hotfix/HOTFIX<n>-<slug>.md` with the frontmatter of the template `hotfix.md` (`status` is the status the line of dates stated; `date` and `found_in` are copied). A verification step may keep the way it was written — the expected result in the description of the step, no parts; `check` reports no problem for such a step.
4. Every other `.md` document that enters the backlogs — the review log, a reference document — gets `kind: "document"` and the `code` of the requirement; a decision is written as `decisions/DECISION<n>-<slug>.md`, stating who ruled, the words of the person, when and what was ruled.
5. The tracking store, the ledger and the settings written by an earlier version are not migrated: once the documents are rearranged, create a new workspace for the data — delete `.asdm/workspace/.data/` and run `init` —, then run `sync` to build the index and the membership of the plans again.

### Removing or cancelling

An entry the documents hold no longer is marked as deleted by the next `sync`, together with the entries under it, and comes back with its record when a document holds it again; a document that cannot be read as a whole marks nothing. To take an entry out on purpose:

```bash
asdm-backlogs remove TASK1.2                  # refused: nothing changes without --yes
asdm-backlogs remove TASK1.2 --yes            # the document of the task is deleted; the entry and its steps are marked
asdm-backlogs restore TASK1.2 --from <commit> # the documents are taken back from the history of Git; the entry comes back with its record
```

A requirement and a feature lose their directory, a task and a Hotfix entry their document, a step its lines in the document of its task; a number once allocated is not handed out again. An entry that is not to be done any more is set to `cancelled` with `status`, so that its history stays.

### Evidence, reports and the files of an entry

The files of a requirement suite are linked to its entries by the convention of the directories: the Plan, the Solution, the review log, the decision documents under `decisions/`, the other `.md` documents at the top of the directory of the requirement and what lies under `assets/` belong to the requirement, the overview of a feature to its feature, the document of a task to the task, what lies under `FTnn/artifacts/TASKn.n/` to the task, the rest of `FTnn/artifacts/` to the feature and what lies under `hotfix/artifacts/HOTFIX<n>/` to the Hotfix entry. A link in a document that reaches a file of the suite links the file to the entry of the document. The next `sync` registers them.

```bash
asdm-backlogs files TASK1.1
asdm-backlogs attach TASK1.2 docs/notes.md           # a file no convention covers
asdm-backlogs detach TASK1.2 docs/notes.md
asdm-backlogs check
```

`check` reports the files and directories that no convention covers, the links in documents that reach no file — except in evidence: the record of a past run is kept as it was written, so its links are not maintained when documents move — and the Git LFS objects that were not downloaded. On the board, the number of an entry's files is shown on its line and in the tree, and "Browse the files" shows the whole directory of the requirement: texts, images and PDFs are shown in the page, a file of another kind is opened with the system application.

### Several clones of one workspace

The tracking data travels in the ledger `backlogs.jsonl`, which is committed with the repository. `sync` imports the ledger before it reads the documents: a record with a larger revision number than the one in the store replaces it, the same revision with another content is a conflict that is reported, and a code that another record holds is a conflict as well — `renumber REQnnn` gives the requirement a new number. The tracking store itself is not committed; a new clone gets it from the ledger and the documents at its first `sync`.

### A Hotfix to a feature that was merged

A defect or an adjustment to a feature that was merged and installed does not reopen the feature document; it is a Hotfix. `hotfix create --req REQ001 --title "The board is blank"` makes the document of the entry under `hotfix/` of the requirement from the template and allocates the next number (`HOTFIX1`); the entry has six sections — problem, root cause, fix, scope, verification and its relation to the features — and its verification steps are checkbox items with the parts `verify` and `expect`. Its status is the `status` of its frontmatter — the five statuses of every entry: not started, in progress, done, blocked or cancelled — and is changed with `status HOTFIX1 doing` and `status HOTFIX1 done`; the entry is completed once the fix is merged and installed again. The evidence lies under `hotfix/artifacts/HOTFIX<n>/`.

### The usage of the tokens and the export

The tokens and the time every turn of an agent took are kept in the usage table of the tracking store. A session the board started is read after each of its turns and attributed to the entry of the session — an exact attribution; a conversation the board did not start — the command line, an agent in an IDE — is collected when `sync` runs and attributed by the call: each model call goes to the entry whose work session was open when the call ended, and the calls that follow one another with the same entry form one row — when several entries qualify at that moment it goes to the requirement alone, which is an estimate. The board shows the usage in three places: on the line of an entry — the tokens, and the time both as hours worked and as hours of the calls of the model, each named —, in the statistics of a requirement and of a feature — "Tokens" —, and in the detail of a session in the activity center — "Usage of each turn": the cache hits and misses of the input, the thinking in the output, the calls of the model with their time, and the credit.

```bash
asdm-backlogs usage export                     # every requirement
asdm-backlogs usage export --req REQ001        # one requirement
```

The CSV is UTF-8 with a header, one line per requirement, feature, task and step, each number the sum with the entries below; the line of a requirement also carries the usage that was counted for the requirement alone. The columns are: the code, the level, the turns, the calls of the model, the input tokens, of which cache hits, of which cache misses, the output tokens, of which thinking, the credit, the hours worked and the hours of the calls of the model. The credit is left empty when the command line does not state it. A conversation that could not be read is pointed out by `check` and does not count as a problem; when its record is still there, the next `sync` reads it again.

### The board

`asdm-backlogs board` starts the local board on port 5279 of this machine and prints its address, `http://localhost:5279/`; opening it in a browser shows the board — no access token is needed; stop it with Ctrl+C. The board keeps the workspace in step before a read whenever a file of the workspace changed since the last sync — a document, a file of the evidence, the ledger or the settings —, so it shows every change while work goes on; the usage of the conversations that ran outside the page is read again at the latest ten seconds later. It lists the entries that can be started next, what each entry waits for, its estimate and the time worked on it and the work session that is open. The plans are managed there: a requirement is dragged from one plan to another and into order, and a plan is created and changed. Opening a requirement — by its code in the list of a plan, or at `/requirements/<code>` — goes to the reading view at its Plan; a requirement without a Plan says so in place of the document. The entries are filtered, ordered and opened in the list of the plan. In the reading view, a document is shown beside the tree of the entries with its outline, the files of an entry are listed under it, and texts, images and PDFs are shown in the page. The language of the page is chosen in the menu at the top right; the documents and the words of the statuses stay in the working language of the workspace. The board is for this machine alone: the service listens on `127.0.0.1`, answers a call only under a name of this machine and takes a write only from the page of the board; do not forward its port to another machine.

**The actions on the board.** Every change the board makes goes through the command layer, so the rules of `status` hold on the board as well. The actions on the lines of the entries are of four kinds:

- **What needs no agent:** "Start" on an entry of "What is next" — or "Start the selected ones" after ticking a few — makes it in progress at once; "Pause", "Block" — with a reason — and "Cancel" are written directly; "Complete" is written directly once everything under the entry is done. The events record a person on the board.
- **The status actions that need a judgement:** on an entry that is not ready the line offers "Ask the agent to analyse" — the agent only reads the documents, states why and what it suggests, and writes nothing, so the entry stays as it is; when it must go through after all, a person states a reason in the activity center and carries it through. "Complete" on an entry with a step open has the agent find the steps whose recorded results passed while they are not checked and ask a person; once the person confirms, those steps are checked first and the entry is completed.
- **The proposal actions:** "Analyze dependencies" reads "Depends on" and "Preconditions" of a feature document and proposes a table of dependencies; "Align progress" finds what is out of step — steps completed while their task is not marked so. Both wait for a person, who confirms or drops the proposal in the activity center before the server writes.
- **The execution and the drafting:** "Have the agent execute" claims the entry and goes on from the first step that is not completed; the progress and the commands it ran are shown in the activity center, and the board checks whether the entry can be completed once the agent is done. "Draft documents" drafts a Hotfix entry for a requirement, or works out the tasks and the steps of a feature that has none; the result is a change of documents for a person to review in the IDE.

**The activity center.** "Activity" at the top opens the activity center (`/activity`): the sessions of the board in three groups — queued, running and ended —, with filters; a click on a line shows the detail — what the agent concluded and why, the proposal (confirmed or dropped here), the commands it ran with their output, the usage of every turn, the files that changed and the entries that were added, and the result of the verification. A session that needs a person — one that waits for a confirmation, was refused, or did not pass the verification — carries a mark. The group "Started outside the board" lists the entries that are in progress by a work session the command line started, with the time it began, its last event and the identifier of the session.

**Your own agent: "Copy the handover".** On the line of an entry of "What is next", "Copy the handover" puts a complete prompt on the clipboard — it is shown on the page as well, to be copied by hand: it names the entry and its document, has the agent claim it with `status <code> doing` first, carry out the steps and record what they output, and end with `status <code> done` and `sync`. Give that prompt to your own agent — the dialogue of an IDE, or the command line in its non-interactive mode — and the entry it claims appears under "Started outside the board" of the activity center.

**Concurrency and item locks.** A click submits the action at once, and you can go on with something else. Up to three assessments run at once and the commits go one at a time; up to two executions and drafts run at once, and one at a time in a feature. An entry a session waits or runs on is locked together with the entries above and under it: its line states the stage of the session and offers no action; it is unlocked as soon as the session is cancelled. At most twenty sessions wait in the queue. When the board starts again, the sessions that did not end are listed as interrupted.

**A port of its own for every workspace.** The port of the board is unique on this machine: only one workspace can have its board on the default port 5279 at a time. When several workspaces use the board at once, give each its own port — `asdm-backlogs board --port 5282`, or the environment variable `ASDM_BOARD_PORT`; `--port` wins when both are given. The port has to be a whole number from 1 to 65535, else the command ends as a usage error. When the port is taken the board does not start: the error names the port that was to be used, says that the board of this workspace may be running already, detects a port that is free on this machine and recommends it with the command that starts the board. The recommended port is free on this machine at that moment only — the ports the workspaces agreed to keep for something else are not known to the command —; start the board on it once you have confirmed it, or name another port of your own.

### Resuming in a new session with `resume`

A new session need not be told by hand which documents to read and where to start. `asdm-backlogs resume --req REQnnn` writes the prompt to paste into the new session: the documents to read first — the Plan of the requirement, the feature document the point to resume from lies in, the conventions of the workspace and the description of the skill —, the point to resume from — the first step that is not checked of the first feature and task that are neither completed nor cancelled —, the working branch and directory the feature document states, the current baseline of the installed skill and the table structure of the store, the gates at which to stop — a merge, a release, an installation or a push is confirmed by the user first —, and the handover of the entry at that point. To resume from a particular entry, use `asdm-backlogs resume --code <code>`; with `--copy` the prompt is put on the clipboard as well. It only reads and changes nothing.

## 6. The rules an agent follows

The rules are in the [`SKILL.md`](../../../skills/asdm-backlogs-skill/SKILL.md); the ones that matter most:

- Work with `next` and `status`: run `next` before starting, claim an entry with `status <code> doing`, leave progress when the work stops, and complete the entry once its steps are done. Deal with the cause when a command is refused; carry a status through with a reason only when it must go through after all.
- The documents are the one source and the store is their index; never write the store by hand.
- A write to a document changes the target line only.
- `sync` follows every change made by hand and every pull; `check` tells what `sync` would settle.
- Evidence is kept as it was produced; the board is for this machine alone, and it is stopped when the work with it is done.
- A fix to a feature that was merged is a Hotfix; an inserted feature keeps the numbers of the features around it.
- What is not done any more is cancelled or removed, not left behind.
- An agent the board starts runs with the permissions bypassed and is not held to a range of files; where it wrote is listed by the validation layer once the session ended, and a person decides what to keep.
- The tracking store is of structure version 8; a store of version 6 or 7 is migrated on first opening, stores of earlier versions are refused: merging, releasing, installing and converting the documents follow one another.

## 7. Common questions

- **The board says the agent command line is not available, or the session of an action fails at once.** When the board starts it checks the command line named in the `agent` group of the settings — `codebuddy` by default — by running its `--version`: a command that is not there or not on the `PATH`, or a first handshake that fails — most often because nobody is logged in — is shown this way, with the error the command line stated. Run the same command in a terminal to see that it is installed and logged in; when it is not on the `PATH`, put its full path in `command`; change `model` and `args` when they do not fit. Then start the board again. The actions that need no agent — starting an entry of "What is next", pausing, blocking, cancelling, completing once everything under the entry is done — are not affected.
- **What happens to an old workspace when upgrading to this version?** This version reads no tracking store, ledger or settings written by an earlier version, and it migrates nothing: the simplest way is to create a new workspace — run `init` in a new directory and rebuild the requirements still in progress with `req create`, `ft create` and `task create`; when documents of the old workspace are to be kept, rearrange them by hand on a copy with the rules of "The layout of the documents, and the conversion", then delete the old data directory, run `init` and `sync`. A feature branch is released, installed and converted right after it was merged, and the new code is not used to open a real workspace in between; a personal board that is running is stopped before the install and started again once the conversion is done.
- **`<code> is held by several entries (REQ001, REQ002); name the requirement with --req`.** Two requirements hold the same code. Pass `--req REQnnn` with the command.
- **`<code> is marked as deleted; restore it with asdm-backlogs restore <code> first`.** The entry was marked as deleted because no document held it; restore it when its document holds it again.
- **`<code> cannot be set to …` and the code `1`.** A rule of `status` refused the change; the message names the entries it waits for or the steps that are open. Deal with the cause, or carry the status through with `--force --reason "<why>"`.
- **`the tracking store has schema version 5; this version of the skill reads version 6 and no earlier one`.** A newer version of the skill reads a store of an earlier version: it does not upgrade it. When the documents are to be kept, rearrange them as "The layout of the documents, and the conversion" says and create a new workspace for the data (see the previous answer); otherwise create a new workspace. The other way round — the store is of a newer version than the skill reads — a skill of an earlier version opened the store of a newer one: update it in every clone of the workspace.
- **`the tracking store is missing …; run asdm-backlogs init first`.** The workspace was not prepared, or the store of a new clone was not created: run `init`.
- **`sync` ends with the code `1` and reports `Code conflicts`.** A code is held by two documents: give the requirement a new number with `renumber`, or take the document that is too many away.
- **`Port 5279 is taken`.** The board of this workspace may be running already; stop it before starting it again. When it is really the board of another workspace that holds the port, the error recommends a port that is free on this machine with the command to start on it (`asdm-backlogs board --port <recommended port>`): confirm the port and start on it, or name a port of your own. With several workspaces at once, give the board of each its own port (`--port <port>` or the environment variable `ASDM_BOARD_PORT`).
- **`init` says that `.asdm` is not a Git repository.** The tracking data and the documents are kept on this machine only, without a history. There are two ways of making it a repository: with a remote management-area repository (its name is best suffixed `-asdm`), clone it into the root of the workspace with `git clone <remote-url> .asdm`; without one, run `asdm-backlogs init --init-git`, which runs `git init` in `.asdm` — nothing is committed and no remote is set; those two are yours to decide. Being inside the repository of a project above does not count: the management area has to be a repository of its own.
- **A work session is reported as open for more than a day.** The agent that worked on the entry may have been interrupted: `work stop <code>` closes the session.
- **Where is a document opened on the board?** "Open document" hands the document to the application the system opens Markdown files with.
- **Does the skill need a server?** No. The tracking store is a local SQLite file and the ledger is a text file in the repository; nothing is sent over the network.
- **Does the board need a login or an access token?** No. The board of the personal mode listens on this machine only; open `http://localhost:5279/` in a browser — and do not forward port 5279 to another machine.

Help and contributions: a problem or a question goes to the [issue templates](https://github.com/asdm-ai/asdm-skills/issues/new/choose) of the repository, naming the skill; a security problem to the [security policy](../../../SECURITY.md); a contribution to the [contribution guide](../../../CONTRIBUTING.md).
