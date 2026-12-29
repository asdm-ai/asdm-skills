# asdm-backlogs-skill / ASDM Backlogs Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](README.zh-CN.md)

Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: it reads requirements, features, tasks and steps out of the documents; keeps their status, the time worked on them and their dependencies in a tracking store that is the source of truth — the documents keep a readable projection of the status; manages plans; tells what can be started next; carries the tracking data through Git in a ledger; and comes with a local board that shows all of it while work goes on. It uses the SQLite that Node.js ships, so it needs Node.js 22.13 or later and no third-party packages.king data through Git in a ledger.

## Requirements

- Node.js 22.13 or later (the tracking store uses the `node:sqlite` module that Node.js ships from that version on).
- Git, for the documents and the ledger.
- No third-party packages; nothing has to be installed.

## Quick start

To be led through these steps by an agent, copy the prompt at the start of the quick start in the [user guide](../../docs/en-US/asdm-backlogs/user-guide.md).

1. **Install** the skill for your agent (above); the installer's summary names the directory of the command line. With CodeBuddy as the agent it is `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs` inside the project.
2. **Prepare the workspace** once: the command line finds the root of the workspace by its `.asdm` directory and creates the tracking store and the ledger. The management area `.asdm` is meant to be a Git repository of its own (the name of the remote repository is best suffixed `-asdm`); there are two ways to get one: with a remote management-area repository, clone it as `.asdm` in the root of the workspace with `git clone <remote-url> .asdm`; without one, create the `.asdm` directory and run `init --init-git` to make it a Git repository. `init` checks this: when `.asdm` is not a repository the rest is carried out as usual and the last line of the report says so.

   ```bash
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs init --lang zh-CN
   ```

3. **Create the first requirement, its first feature and its first task**, and build the index of the tracking store out of their documents:

   ```bash
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs req create --slug demo --title "A requirement"
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs ft create --req REQ001 --slug demo --title "A first feature"
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs task create --feature FT01 --slug demo --title "A first task"
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs sync
   ```

   A feature is a directory named by its code under the directory of the requirement (`REQ001/FT01/`), with the overview of the feature and one document per task in it; the frontmatter of every document is the one source of the snapshot of its entry — the layout and the way of writing are in the section "Documents and data" of the [SKILL.md](SKILL.md). This version reads no tracking store, ledger or settings written by an earlier one: for an old workspace create a new workspace, and rearrange the documents that are to be kept by hand with the conversion rules of the user guide.

4. **Work with the commands an agent uses too:** `next` says what can be started, `status` claims an entry and completes it, `show` states what is known about an entry, `board` opens the local board on port 5279 of this machine (with several workspaces at once, give each its own port with `--port <port>`) that shows the plans and the entries while work goes on — with the actions on the entries, the activity center and "Copy handover" for your own agent; `resume` writes the prompt a new session takes up the execution of a requirement from; `usage export` writes the usage of the tokens and the hours of the agents as CSV.

The rest of this README lists every command and the library; the rules an agent follows are in the [SKILL.md](SKILL.md).

## Command line

**From this repository:** run the entry script where it is, or use the launcher in the `bin` directory:

```bash
node skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs --version
skills/asdm-backlogs-skill/bin/asdm-backlogs --version
```

**With a skill installer:** the skill follows the [Agent Skills specification](https://agentskills.io), so an installer can place a copy for your agent:

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
```

The commands of the personal mode:

| Command | What it does |
|---|---|
| `init [--lang zh-CN \| en-US] [--init-git]` | Prepares the workspace: completes its standard skeleton (with `repos/` and `worktrees/` under the root of the workspace), takes the working language and creates the data directory `.asdm/workspace/.data/` with the tracking store and the ledger. It also checks whether the management area `.asdm` is a Git repository of its own: when it is not, the rest is carried out as usual and the last line of the report says so — the tracking data and the documents are kept on this machine only; with `--init-git`, `git init` is run in it (nothing is committed and no remote is set), and a repository that is there already is left as it is. |
| `repo register <name> <url>` | Registers a repository in the `repos` of `.asdm/config.json` — the name follows the rule of a slug and must not be registered already —, leaves everything else in the file as it is and compiles `AGENTS.md` again; when `repos/<name>` is not there yet, it names the command `asdm-backlogs repo clone <name>`. It clones nothing itself. |
| `repo list` | Lists the registered repositories and whether each is cloned under `repos/`; for one that is not, it gives the command `asdm-backlogs repo clone <name>`. |
| `repo clone [<name>]` | Clones by what the manifest states with `git clone` into `repos/<name>/`: with a name, that repository alone; without one, every registered repository that is not cloned yet. A directory that is there is skipped and named; a repository that cannot be cloned does not stop the others, and the command ends by naming the ones that failed with a non-zero exit code. |
| `req create --slug <slug> --title <title>` | Allocates the next requirement number and creates its directory with the Solution, the Plan and the review log. |
| `ft create --req REQnnn --slug <slug> --title <title> [--after FTnn]` | Allocates the next feature number of a requirement and creates the directory of the feature `REQnnn/FTnn/` — named by its code — with the overview of the feature in it; with `--after` it is inserted after the feature named and takes the next letter after that feature's number (`FT04A`). |
| `task create --feature FTnn --slug <slug> --title <title> [--after TASKn.n]` | Allocates the next task number of a feature and creates the document of the task in the directory of the feature, with its steps in it; with `--after` it is inserted after the task named. |
| `req reserve <number> <slug>` | Keeps a number for a requirement that is to come; allocating a number skips it. |
| `hotfix create --req REQnnn --title <title> [--slug <slug>]` | Creates the document of a Hotfix entry with the next number (`HOTFIX1`) under `hotfix/` of the requirement, with its six sections from the template. |
| `sync` | Imports the ledger, builds the index of the tracking store again out of the documents — the status from the frontmatter and the boxes —, writes the progress summary of every Plan and exports the ledger. |
| `check` | Reports the problems of the workspace without changing anything. |
| `vocab list`, `vocab suggest`, `vocab add <table> <value> --zh <text> --en <text>`, `vocab remove <table> <value>` | The two tables of values a workspace configures — the categories of a step and where a Hotfix entry was found: list them, suggest the values the documents use that no table holds, add one after a person confirmed it, take one out. |
| `list [--req REQnnn] [--status <status>] [--deleted]` | Lists the entries by level with their status; a requirement that is in a plan is listed with the name of the plan; with `--deleted`, the entries that were marked as deleted are listed as well. |
| `next [--req REQnnn]` | Lists the entries that can be started now — not started, not blocked, with every entry they depend on completed or cancelled — in the order of the plans: the plan each requirement is in, then the dependency order, then the documents. An entry in progress is not listed, so that two agents do not claim the same entry. |
| `status <code> <status> [--force --reason "<why>"]` | Changes the status of a feature, a task, a step or a Hotfix entry: the tracking store, the event of the change, the document and the ledger together; steps take `done` and `todo`. An entry is refused while an entry it depends on is not completed, while its own steps are open, or while it is in progress with a work session that is open — `--force --reason` carries it through and records the reason. |
| `work start <code> [--note "<text>"]`, `work stop <code>`, `work list [--open]` | Opens and closes a work session by hand, and lists the sessions; a session that is open for more than a day is reported by `check`. |
| `estimate <code> --agent <hours> --human <hours>`, `schedule <code> [--start <day>] [--end <day>]`, `review passed <code> [--decision DECISION<n> --quote "<words>"]` | Records the two estimates of an entry — the agent hours and the human hours —, its planned period and its review passed — the conclusion of an agent, or the confirmation of a person recorded with the decision and their words. |
| `verify <step> [--req REQnnn]`, `verify passed <code> [--req REQnnn]`, `hours confirm <code> [--human <hours>]` | Runs the verification and the assertions of a step and appends the record the tool captured; records that the verification before the implementation is completed; gives the estimated human hours and records the number a person confirms — only a person can. |
| `show <code>` | States everything the tracking holds about an entry: its status, its times, its estimate and the time worked on it, the entries it depends on, the files linked to it and its events. |
| `dep add <code> depends_on <other>`, `dep remove <code> depends_on <other>`, `dep list [<code>]` | Keeps the dependencies between entries — the `depends_on` of a frontmatter, written by the command; a circle is refused — and lists them. |
| `remove <code> --yes`, `restore <code> --from <commit>` | Takes an entry out of its documents on purpose — a requirement or a feature loses its directory, a task or a Hotfix entry its document, a step its line — and records it; nothing changes without `--yes`. `restore` takes the documents back out of the history of Git. |
| `files <code>`, `attach <code> <path>`, `detach <code> <path>`, `paths <code>` | Lists the files linked to an entry — by the convention of the directories, by the links in its documents and by the `files` of its frontmatter —, links and unlinks a file no convention covers; `paths` states where the document and the directory of artifacts of an entry lie. |
| `renumber REQnnn` | Gives a requirement whose number is in conflict a new number and renames its directory and files. |
| `plan create`, `plan update <plan>`, `plan remove <plan>`, `assign REQnnn [--to <plan>] [--none]`, `order REQnnn …`, `workspace set --name <name> [--description <text>]` | The plans and the workspace: what the board does with the same functions — creating, changing and removing a plan, putting a requirement into a plan or out of every plan, setting the order of the requirements, and naming the workspace. |
| `board [--port <port>]` | Starts the local board of the personal mode on this machine and prints its address — the page opens there without an access token. The port is taken from `--port`, then from the environment variable `ASDM_BOARD_PORT`, else it is 5279: with several workspaces at once, give each its own port with `asdm-backlogs board [--port <port>]`. When the port is taken the board does not start: the error names the port that was to be used, detects a port that is free on this machine and recommends it with the command that starts the board — which is used once you confirm it. The page shows the plans and the requirement suites, and every change it makes goes through the library into the documents. The actions on the lines of the entries are of four kinds — what the board carries out at once, a status action an agent assesses, a proposal an agent makes and a person confirms, and an execution or a drafting the agent writes itself —; the activity center (`/activity`) lists the sessions of the board and the entries started outside it, and "Copy handover" puts the prompt on the clipboard that has a person's own agent work on an entry. |
| `resume (--req REQnnn \| --code <code>) [--copy]` | Writes the prompt that is pasted into a new session to take up the execution of a requirement: the documents to read first, the point to resume from (the first step that is not checked), the working branch and directory, the current baseline, the gates at which to stop, the first step, and the handover of the entry at that point. `--req` names the requirement (`asdm-backlogs resume --req REQ001`) and `--code` the entry to resume from (`asdm-backlogs resume --code TASK1.1`); one of them has to be given. With `--copy` the prompt is put on the clipboard as well. It only reads and changes nothing. |
| `usage export [--req REQnnn]` | Writes the usage of the tokens and the hours of the agents as CSV to the standard output — the turns, the calls of the model, the tokens read and written, the hours worked and the hours of the calls of the model —, one line per requirement, feature, task and step, each the sum with the entries below; with `--req` for one requirement alone. |

## Library

The personal mode stores its data in SQLite through the shared data model of ASDM backlogs, a library under `scripts/lib/`; the commands are built on it.

| Module | Contents |
|---|---|
| `scripts/lib/schema.mjs` | The tracking store of structure version 8: three index tables — the entries, the files linked to them and the links between them — that `sync` builds again out of the documents; six tables of the history that travel with the ledger — the plans and their members, the events, the reserved numbers, the usage of the turns and the work sessions —; two tables that stay local — the sessions of the board and how far the records of a conversation were read. A store of version 6 or 7 is migrated the first time it is opened for writing — back up `backlogs.db` before; the usage of a store of version 7 is attributed again by the call when it is migrated. A store of an earlier version is refused. |
| `scripts/lib/tracking.mjs` | The events of an entry, the times and the work sessions that follow its status, the time of the last activity and the activity of an entry in progress, the two estimates, the planned period, the gate of the execution, and how a code names an entry and the frontmatter of its document is written. |
| `scripts/lib/ready.mjs` | What an entry depends on, what it waits for and whether it can be started; the order of the entries that can be started. |
| `scripts/lib/files.mjs` | The files of a requirement suite: their type, the entry each belongs to by the convention of the directories or by a link in a document, and how the store keeps the links. |
| `scripts/lib/codes.mjs` | Parsing, formatting and allocating the four kinds of codes (`REQ001`, `FT01`, `TASK1.1`, `STEP1.1.1`). |
| `scripts/lib/docs.mjs` | Reading a requirement suite out of its documents on the new layout — a feature per directory, a task per document, a Hotfix entry per document —, the frontmatter of every document, the steps with their parts and their recorded results; locating an entry by document path and code. |
| `scripts/lib/frontmatter.mjs` | Parsing a document into its frontmatter and its body, changing the frontmatter and nothing else — the body stays byte for byte —, and the fixed form the frontmatter is written in. |
| `scripts/lib/dictionary.mjs` | The data dictionary: the seven kinds of documents, the fields of a frontmatter in their four segments, what each field is in each kind, and the check of a frontmatter against it. |
| `scripts/lib/revision.mjs` | The fingerprint of the plan content of a document and whether it changed after its review passed. |
| `scripts/lib/vocab.mjs` | The two tables of values a workspace configures: read, suggested, confirmed and written. |
| `scripts/lib/status.mjs` | The status values, their symbols and their words — a Hotfix entry states its status with its own words. |
| `scripts/lib/ledger.mjs` | The ledger as JSON Lines: the history exported after every write, appended and never revised; the import adds what the store does not hold and writes over a record only when the ledger states a later time. |
| `scripts/lib/progress.mjs` | The progress summary of a Plan between its two markers — two tables of six columns, the features with their tasks and the Hotfix entries, out of the frontmatter of the documents. |
| `scripts/lib/backlogs.mjs` | The plans — a name, a description, a period and a status — and the name and the description of the workspace: creating a plan, changing it, removing it, putting a requirement into one and taking it out again. |
| `scripts/lib/actions.mjs` | The definitions of the actions of the board, the parsing of the conclusion of an agent and of its proposals, and the texts of the refusals of the hard rules. |
| `scripts/lib/agent.mjs` | Starting the agent command line over ACP, the handshake, a turn with its timeouts, ending a process and checking that none is left. |
| `scripts/lib/sessions.mjs` | The sessions of the board — the queue, the stages, the limits of concurrency, the item locks, the validation layer after a commit — and the work of a status action, of a proposal action and of an execution. |
| `scripts/lib/workspace-lock.mjs` | The lock of the workspace that every write of a document or of the ledger takes, so that processes write one after the other. |
| `scripts/lib/usage.mjs` | Reading the usage out of the records of a conversation, writing a turn into the store, collecting the usage of the conversations the board did not start when `sync` runs, and the export as CSV. |
| `scripts/lib/handover.mjs` | The handover a person copies for their own agent: the prompt that names the entry, claims it, states the way of working and ends the work. |
| `scripts/lib/cli-repo.mjs` | `repo register`, `repo list` and `repo clone`: registering the repositories of a workspace, listing whether they are cloned, and cloning them by what the manifest states. |
| `scripts/lib/cli-resume.mjs` | `resume`: the prompt that takes up the execution — the point to resume from, the documents to read first, the baseline, the gates and the handover —, and writing the clipboard. |
| `scripts/lib/board/server.mjs` | The local service of the board and the `board` command; the page of the board is in `board/` and needs no build. |
| `scripts/lib/board/watch.mjs` | The watching of the files of the workspace for the board — the documents of the requirement suites and the ledger — which tells the service of a change once the files have stayed quiet. |
| `scripts/lib/cli-*.mjs` | The commands, one module per group of commands. |

## Documentation

The [user guide](../../docs/en-US/asdm-backlogs/user-guide.md) leads from the installation to the first requirement and through the usage scenarios of everyday work; the rules an agent follows are in the [`SKILL.md`](SKILL.md), and the texts of the page in both languages are listed in the [documentation index](../../docs/en-US/index.md).

## Development

The tests use Node.js's built-in test runner, an in-memory database and temporary directories; they need no network. Run the tests of this skill from the root of the repository:

```bash
node --test skills/asdm-backlogs-skill/tests/*.test.mjs
```

The tests that need `node:sqlite` are skipped on Node.js 20.

## License

[Apache 2.0](../../LICENSE).
