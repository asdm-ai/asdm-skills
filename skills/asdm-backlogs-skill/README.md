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

Version 0.1.0 answers `--version` only; the commands are added in later versions.

## Library

Version 0.1.0 holds the shared data model of ASDM backlogs as a library under `scripts/lib/`. The personal mode stores the data in SQLite through this library, and the commands of the later versions are built on it.

| Module | Contents |
|---|---|
| `scripts/lib/schema.mjs` | The tracking store: the five tables, their indexes and the `meta` table. |
| `scripts/lib/codes.mjs` | Parsing, formatting and allocating the four kinds of codes (`REQ001`, `FT01`, `TASK1.1`, `STEP1.1.1`). |
| `scripts/lib/docs.mjs` | Reading a requirement suite out of its documents; locating an entry by document path and code. |
| `scripts/lib/status.mjs` | The status values, their symbols and lines, and the three-way comparison that keeps documents and the store in step. |
| `scripts/lib/ledger.mjs` | Exporting the store to JSON Lines and importing it back under the revision rules. |

## Development

The tests use Node.js's built-in test runner, an in-memory database and temporary directories; they need no network. Run the tests of this skill from the root of the repository:

```bash
node --test skills/asdm-backlogs-skill/tests/*.test.mjs
```

The tests that need `node:sqlite` are skipped on Node.js 20.

## License

[Apache 2.0](../../LICENSE).
