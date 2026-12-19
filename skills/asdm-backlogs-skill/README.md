# asdm-backlogs-skill / ASDM Backlogs Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](README.zh-CN.md)

Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: it reads requirements, features, tasks and steps out of the documents, keeps their status in step between the documents and a tracking store, manages plans and carries the tracking data through Git in a ledger.

## Requirements

- Node.js 22.13 or later (the tracking store uses the `node:sqlite` module that Node.js ships from that version on).
- Git, for the documents and the ledger.
- No third-party packages; nothing has to be installed.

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
| `init [--lang zh-CN \| en-US]` | Prepares the workspace: completes its standard skeleton, takes the working language and creates the data directory `.asdm/workspace/.data/` with the tracking store and the ledger. |
| `req create --slug <slug> --title <title>` | Allocates the next requirement number and creates its directory with the Solution, the Plan and the review log. |
| `ft create --req REQnnn --slug <slug> --title <title> [--after FTnn]` | Allocates the next feature number inside a requirement and creates its feature document; with `--after`, the feature is inserted after the one named and takes the next letter after its number (`FT04A` follows `FT04`). |
| `req reserve <number> <slug>` | Keeps a number for a requirement that is to come; allocating a number skips it. |
| `hotfix create --req REQnnn [--title <title>]` | Makes the Hotfix record of a requirement from the template; with a title, appends an entry with the next number (`HOTFIX1`) and registers it. |
| `sync` | Imports the ledger, registers what the documents hold, keeps every status in step between the documents and the store, writes the progress summary of every Plan and exports the ledger. |
| `check` | Reports the problems of the workspace without changing anything. |
| `list [--req REQnnn] [--status <status>]` | Lists the entries by level with their status; a requirement that is in a plan is listed with the name of the plan. |
| `renumber REQnnn` | Gives a requirement whose number is in conflict a new number and renames its directory and files. |
| `board` | Starts the local board of the personal mode on port 5279 of this machine and prints its address with the access token of this start; the page shows the plans and the requirement suites, and every change it makes goes through the library into the documents. |

## Library

The personal mode stores its data in SQLite through the shared data model of ASDM backlogs, a library under `scripts/lib/`; the commands are built on it.

| Module | Contents |
|---|---|
| `scripts/lib/schema.mjs` | The tracking store: the five tables, their indexes and the `meta` table. |
| `scripts/lib/codes.mjs` | Parsing, formatting and allocating the four kinds of codes (`REQ001`, `FT01`, `TASK1.1`, `STEP1.1.1`). |
| `scripts/lib/docs.mjs` | Reading a requirement suite out of its documents; locating an entry by document path and code. |
| `scripts/lib/status.mjs` | The status values, their symbols and lines, and the three-way comparison that keeps documents and the store in step. |
| `scripts/lib/ledger.mjs` | Exporting the store to JSON Lines and importing it back under the revision rules. |
| `scripts/lib/progress.mjs` | The status line and the progress summary of a Plan. |
| `scripts/lib/backlogs.mjs` | The plans — a name, a description, a period and a status — and the name and the description of the workspace: creating a plan, changing it, removing it, putting a requirement into one and taking it out again. |
| `scripts/lib/board/server.mjs` | The local service of the board and the `board` command; the page of the board is in `board/` and needs no build. |
| `scripts/lib/board/watch.mjs` | The watching of the files of the workspace for the board — the documents of the requirement suites and the ledger — which tells the service of a change once the files have stayed quiet. |
| `scripts/lib/cli-*.mjs` | The commands, one module per group of commands. |

## Development

The tests use Node.js's built-in test runner, an in-memory database and temporary directories; they need no network. Run the tests of this skill from the root of the repository:

```bash
node --test skills/asdm-backlogs-skill/tests/*.test.mjs
```

The tests that need `node:sqlite` are skipped on Node.js 20.

## License

[Apache 2.0](../../LICENSE).
