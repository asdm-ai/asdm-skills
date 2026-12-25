# asdm-ke-skill / ASDM KE Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](README.zh-CN.md)

Query the code ontology of Java and front-end repositories with the `ke` command line of ASDM KE (ASDM Knowledge Engine): packages, classes, interfaces, methods, call chains and reverse call chains, change-impact analysis, database tables, foreign keys, entity-table mapping, MyBatis mappers, front-end components, routes, stores and API call sites — without scanning the source tree file by file. The skill ships no program of its own: it guides an AI coding agent and relies on the separately installed `ke` command line.

## Requirements

- Node.js 18 or later — it runs the `ke` command line.
- The `ke` command line 0.3.16 or later. It is not published on npm; see [Install the `ke` command line](#install-the-ke-command-line).
- A Java repository (Maven or Gradle), a front-end repository (Vue, React, TypeScript or Dart), or a workspace that aggregates several repositories.
- To share the ontology of a team in enterprise mode: the base address of an `aos-server` and an API key.

## Install

**With a skill installer:** the skill follows the [Agent Skills specification](https://agentskills.io), so an installer can place a copy for your agent:

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill -a codebuddy -y
```

The installed directory is `asdm-ke-skill/`; with CodeBuddy as the agent it is `.codebuddy/skills/asdm-ke-skill/` in the project. The copy that ships with the `ke` command line itself keeps the older directory name `asdm-aos-skill`.

See the [repository README](../../README.md) for npm and the plugin marketplaces, and the [user guide](../../docs/en-US/asdm-ke/user-guide.md) for every step from the installation to the first query.

## Install the `ke` command line

The skill needs the `ke` command line. It is not open source and is not published on npm — `npm install -g` cannot install it. Personal-mode users get it from the ASDM Account Center:

1. Sign up and sign in at `https://account.asdm.ai`.
2. On the onboarding page after signing in, accept the agreements (the Terms of Service, the Privacy Policy and the ASDM KE Personal License) and complete your profile.
3. Open the "KE Personal Edition" page of the console.
4. Under "Install with one command", choose the macOS / Linux tab or the Windows tab and click "Copy command". The one-time ticket inside the command is filled in at this moment; it is valid for 15 minutes.
5. Open a terminal (PowerShell on Windows), paste the command and press Enter. Confirm with `ke --version`; `ke upgrade` updates the command line later on.

When the ticket has expired, copy the command again. Users of an enterprise deployment copy the install command from the "Tools download" card on the console home page. An agent never installs or upgrades `ke` on its own; it asks you to do so and waits.

## Quick start

Install the skill in the repository you want to analyze, then ask your agent:

- "Build the ontology." The agent checks that `ke` is ready, runs `ke import start --repo <repository>`, writes the resulting snapshot ID into `config.json` of the skill directory and tells you how to open `ke ui`.
- "Who calls this method?" or "What does changing this method affect?" — answered with `ke link calledBy`.
- "Which classes implement this interface?" — a reverse lookup with `ke query Class --where "implementsInterfaceIds=…"`.
- "Which table does this entity map to?" — `ke link entityTable`.

To be led through these steps by an agent, copy the prompt at the start of the quick start in the [user guide](../../docs/en-US/asdm-ke/user-guide.md).

## Documentation

| Document | Contents |
|---|---|
| [SKILL.md](SKILL.md) | What the agent needs: when to use the skill, the initialization, the readiness check, the rules to follow. |
| [CLI readiness check](references/en-US/cli-readiness.md) | The PowerShell version of the readiness check; uninstalling a leftover package of the previous npm generation. |
| [Enterprise mode](references/en-US/enterprise-mode.md) | Initialization, the four roles and their permissions, snapshot migration, the daemon, blueprints and analyzers. |
| [Import and snapshots](references/en-US/import-and-snapshots.md) | The data directory, import jobs, ontology visualization, front-end analysis and aggregate workspaces. |
| [Ontology model](references/en-US/ontology-model.md) | The object types, the links and the actions. |
| [Command reference](references/en-US/commands.md) | `query`, `count`, `link`, `action` and the other commands with their options. |
| [Analysis guide](references/en-US/analysis-guide.md) | Workflows by task, and the technical limits. |
| [中文文档](README.zh-CN.md) | The same documents in Chinese. |

## License

The skill is licensed under [Apache 2.0](../../LICENSE). Only the skill is open source: the `ke` command line it relies on is not; it is provided under the ASDM KE Personal License.
