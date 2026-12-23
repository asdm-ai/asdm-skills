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

3. **Create the first requirement** and register what its documents hold:

   ```bash
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs req create --slug demo --title "A requirement"
   node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs sync
   ```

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
| `ft create --req REQnnn --slug <slug> --title <title> [--after FTnn]` | Allocates the next feature number inside a requirement and creates its feature document; with `--after`, the feature is inserted after the one named and takes the next letter after its number (`FT04A` follows `FT04`). |
| `req reserve <number> <slug>` | Keeps a number for a requirement that is to come; allocating a number skips it. |
| `hotfix create --req REQnnn [--title <title>]` | Makes the Hotfix record of a requirement from the template; with a title, appends an entry with the next number (`HOTFIX1`) and registers it. |
| `sync` | Imports the ledger, registers what the documents hold, keeps every status in step between the documents and the store, writes the progress summary of every Plan and exports the ledger. |
| `check` | Reports the problems of the workspace without changing anything. |
| `list [--req REQnnn] [--status <status>] [--deleted]` | Lists the entries by level with their status; a requirement that is in a plan is listed with the name of the plan; with `--deleted`, the entries that were marked as deleted are listed as well. |
| `next [--req REQnnn]` | Lists the entries that can be started now — not started, not blocked, with every entry they depend on completed or cancelled — in the order of the plans: the plan each requirement is in, then the dependency order, then the documents. An entry in progress is not listed, so that two agents do not claim the same entry. |
| `status <code> <status> [--force --reason "<why>"]` | Changes the status of a feature, a task, a step or a Hotfix entry: the tracking store, the event of the change, the document and the ledger together; steps take `done` and `todo`. An entry is refused while an entry it depends on is not completed, while its own steps are open, or while it is in progress with a work session that is open — `--force --reason` carries it through and records the reason. |
| `work start <code> [--note "<text>"]`, `work stop <code>`, `work list [--open]` | Opens and closes a work session by hand, and lists the sessions; a session that is open for more than a day is reported by `check`. |
| `estimate <code> <hours>`, `schedule <code> [--start <day>] [--end <day>]`, `review passed <code>` | Records the estimate of a task in hours, the period an entry is planned for, and that the review of an entry passed. |
| `show <code>` | States everything the tracking holds about an entry: its status, its times, its estimate and the time worked on it, the entries it depends on, the files linked to it and its events. |
| `dep add <code> depends_on <other>`, `dep remove <code> depends_on <other>`, `dep list [<code>]`, `dep import` | Keeps the dependencies between entries — a circle is refused, and the line of dependencies of a feature document is written by the command —; `dep import` turns the codes that the existing lines of dependencies name into dependencies. |
| `remove <code> --yes`, `restore <code>` | Takes an entry out of its documents on purpose — a requirement loses its directory, any other entry its section or its line — and marks it as deleted; nothing changes without `--yes`. `restore` takes the mark of deletion away. |
| `files <code>`, `attach <code> <path>`, `detach <code> <path>` | Lists the files linked to an entry — by the convention of the directories and by the links in the documents, which the next `sync` registers —, and links or unlinks a file that no convention covers. |
| `renumber REQnnn` | Gives a requirement whose number is in conflict a new number and renames its directory and files. |
| `plan create`, `plan update <plan>`, `plan remove <plan>`, `assign REQnnn [--to <plan>] [--none]`, `order REQnnn …`, `workspace set --name <name> [--description <text>]` | The plans and the workspace: what the board does with the same functions — creating, changing and removing a plan, putting a requirement into a plan or out of every plan, setting the order of the requirements, and naming the workspace. |
| `board [--port <port>]` | Starts the local board of the personal mode on this machine and prints its address — the page opens there without an access token. The port is taken from `--port`, then from the environment variable `ASDM_BOARD_PORT`, else it is 5279: with several workspaces at once, give each its own port with `asdm-backlogs board [--port <port>]`. When the port is taken the board does not start: the error names the port that was to be used, detects a port that is free on this machine and recommends it with the command that starts the board — which is used once you confirm it. The page shows the plans and the requirement suites, and every change it makes goes through the library into the documents. The actions on the lines of the entries are of four kinds — what the board carries out at once, a status action an agent assesses, a proposal an agent makes and a person confirms, and an execution or a drafting the agent writes itself —; the activity center (`/activity`) lists the sessions of the board and the entries started outside it, and "Copy handover" puts the prompt on the clipboard that has a person's own agent work on an entry. |
| `resume (--req REQnnn \| --code <code>) [--copy]` | Writes the prompt that is pasted into a new session to take up the execution of a requirement: the documents to read first, the point to resume from (the first step that is not checked), the working branch and directory, the current baseline, the gates at which to stop, the first step, and the handover of the entry at that point. `--req` names the requirement (`asdm-backlogs resume --req REQ001`) and `--code` the entry to resume from (`asdm-backlogs resume --code TASK1.1`); one of them has to be given. With `--copy` the prompt is put on the clipboard as well. It only reads and changes nothing. |
| `usage export [--req REQnnn]` | Writes the usage of the tokens and the hours of the agents as CSV to the standard output — the turns, the calls of the model, the tokens read and written, the hours worked and the hours of the calls of the model —, one line per requirement, feature, task and step, each the sum with the entries below; with `--req` for one requirement alone. |

## Library

The personal mode stores its data in SQLite through the shared data model of ASDM backlogs, a library under `scripts/lib/`; the commands are built on it.

| Module | Contents |
|---|---|
| `scripts/lib/schema.mjs` | The tracking store: its eight tables that travel with the ledger — the entries, the plans and their members, the links between entries, the events, the work sessions, the files linked to entries and the usage of the turns —, its two tables that stay local — the sessions of the board and the progress of reading the usage —, their indexes and the `meta` table; a store of an earlier version is brought to the current one when it is opened for writing, and the structure is of version 5. |
| `scripts/lib/tracking.mjs` | The events of an entry, the times and the work sessions that follow its status, the estimate and the planned period, and how a code names an entry. |
| `scripts/lib/ready.mjs` | What an entry depends on, what it waits for and whether it can be started; the order of the entries that can be started. |
| `scripts/lib/files.mjs` | The files of a requirement suite: their type, the entry each belongs to by the convention of the directories or by a link in a document, and how the store keeps the links. |
| `scripts/lib/codes.mjs` | Parsing, formatting and allocating the four kinds of codes (`REQ001`, `FT01`, `TASK1.1`, `STEP1.1.1`). |
| `scripts/lib/docs.mjs` | Reading a requirement suite out of its documents; locating an entry by document path and code. |
| `scripts/lib/status.mjs` | The status values, their symbols and lines, and the three-way comparison that keeps documents and the store in step. |
| `scripts/lib/ledger.mjs` | Exporting the store to JSON Lines and importing it back under the revision rules. |
| `scripts/lib/progress.mjs` | The status line and the progress summary of a Plan. |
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
