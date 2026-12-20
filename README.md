<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](README.zh-CN.md)

[![CI](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Release workflow](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml) [![npm](https://img.shields.io/npm/v/@asdm-ai/asdm-skills?logo=npm)](https://www.npmjs.com/package/@asdm-ai/asdm-skills) [![GitHub release](https://img.shields.io/github/v/release/asdm-ai/asdm-skills?label=release)](https://github.com/asdm-ai/asdm-skills/releases) [![Node.js](https://img.shields.io/node/v/@asdm-ai/asdm-skills?logo=node.js)](package.json)
[![License](https://img.shields.io/github/license/asdm-ai/asdm-skills)](LICENSE) [![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8a2be2?logo=github)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Agent Skills](https://img.shields.io/badge/Agent%20Skills-open%20specification-blue)](https://agentskills.io) [![DCO](https://img.shields.io/badge/DCO-signed%20commits-blue)](CONTRIBUTING.md)
# asdm-skills

The official collection of agent skills published by asdm.ai. A skill is a directory with a `SKILL.md` file that follows the [Agent Skills open specification](https://agentskills.io) and tells an agent when to use it and which rules to follow. Every skill of this collection also carries a command line that does the actual work, so it is just as useful from a script or a terminal, without an agent. Each skill installs on its own; the whole repository is one plugin as well, so a plugin marketplace installs every skill at once.

This README introduces the collection: what each skill does, how to choose and install one, and where its documentation lives. The quick start, the configuration and the commands of a skill are described in its own README.

## Skills

| Skill | What it does | Needs | Documentation |
|---|---|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | Operates Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) with one command line: pull requests and branch policies, pipelines and their runs, repositories, branches and files, work items, service connections and agent pools. It calls the REST APIs directly, so it works where the `az devops` extension cannot connect. | Node.js 20 or later; a personal access token for the organization or the server | [README](skills/azure-devops-skill/README.md) with install, configure and quick start; the [user guide](docs/en-US/azure-devops/user-guide.md) for the quick start and the everyday use of this skill |
| [`asdm-backlogs-skill`](skills/asdm-backlogs-skill/) | Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: the codes of requirements, features, tasks and steps; the status, the time worked and the dependencies between them, kept in a tracking store that is the source of truth, with the documents as their readable projection; plans; and the ledger that carries the tracking data through Git. It comes with a local board that shows what can be started next. | Node.js 22.13 or later; Git | [README](skills/asdm-backlogs-skill/README.md) with install, quick start and every command |

Both skills are written for Node.js alone: no third-party package has to be installed.

## Choose a skill

- **You work with Azure DevOps** — pull requests, pipelines, work items, a server the `az devops` extension cannot reach — and want one command line for scripts and agents: [`azure-devops-skill`](skills/azure-devops-skill/README.md).
- **You plan work in documents** — requirements, features, tasks and steps written in Markdown under Git — and want an agent or a command line to keep their status, their time and their dependencies, and to tell what can be started next: [`asdm-backlogs-skill`](skills/asdm-backlogs-skill/README.md).

The skills do not depend on each other and can be installed in any combination.

## Install a skill

A skill is installed with the installer of the Agent Skills specification; `--skill` names the skill and `-a` the agent it is for. The installer asks for the agent when `-a` is not given, and `-g` installs into the user directory instead of the project:

```bash
npx skills add asdm-ai/asdm-skills --skill <skill> -a <agent>
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
```

The npm package `@asdm-ai/asdm-skills` and the plugin marketplaces install the same files; they are described in [Installation, versions and updates](docs/en-US/install.md), together with pinning a version at install time.

What follows the installation is different for each skill, and each skill's README leads through it:

| After the installation | `azure-devops-skill` | `asdm-backlogs-skill` |
|---|---|---|
| Configure | The target, its address and the personal access token are read from environment variables; nothing is asked for on the command line. | Nothing to configure: the command line finds the workspace from the directory it runs in. |
| First command | `node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs whoami` | `node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs init` |
| The path of the command line | `.codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs` with CodeBuddy as the agent; the installer's summary names the directory for another agent | `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs` likewise |

An agent picks a skill up by itself when a task matches the description in its `SKILL.md`; the rules it then follows are written there as well.

## Documentation

| Document | Contents |
|---|---|
| [The README of `azure-devops-skill`](skills/azure-devops-skill/README.md) | Install, configure and quick start of this skill, with a link to the reference document of every command. |
| [The README of `asdm-backlogs-skill`](skills/asdm-backlogs-skill/README.md) | Install, quick start, every command and the library of this skill. |
| [`SKILL.md`](skills/azure-devops-skill/SKILL.md) of each skill | What an agent needs: when to use the skill, the commands and the rules to follow. |
| [The documentation index](docs/en-US/index.md) | Every guide of the repository at a glance. |
| [Installation, versions and updates](docs/en-US/install.md) | Common to every skill: the installation channels, how to run a command line, pin a version, move to a new version and get help. |
| [The user guide of `azure-devops-skill`](docs/en-US/azure-devops/user-guide.md) | Quick start, configuration, basic commands, usage scenarios and common questions of this skill. |
| [The user guide of `asdm-backlogs-skill`](docs/en-US/asdm-backlogs/user-guide.md) | Quick start, configuration, basic commands, usage scenarios and common questions of this skill. |
| [The contribution guide](CONTRIBUTING.md) | How to add a skill, the conventions of the repository, the checks and the release process. |

Each skill keeps its own `CHANGELOG.md`; it is versioned and released on its own.

## Repository layout

```
asdm-skills/
├── skills/
│   ├── azure-devops-skill/   SKILL.md, scripts/, references/ in two languages, README
│   └── asdm-backlogs-skill/  SKILL.md, scripts/, board/, assets/, README
├── docs/                     the user guide, in en-US/ and zh-CN/
├── scripts/                  the tests runner, the secret scan, the release and the sign-off check
├── .codebuddy-plugin/        the plugin manifest of CodeBuddy
├── .claude-plugin/           the plugin manifest of Claude Code
└── package.json              the npm package with the launchers of the command lines
```

## Versions and releases

Every skill has a version of its own, written in its `SKILL.md` and its `CHANGELOG.md`, and a tag of the form `<skill>/v<version>`. A release is made per skill with the workflow `release.yml`; it updates the version, tags the commit, writes the release notes and publishes the npm package. The process is described in the [contribution guide](CONTRIBUTING.md).

## Contributing

See the [contribution guide](CONTRIBUTING.md). Every commit needs a sign-off (`git commit -s`); the release process is described in the same guide.

## Security

Please do not report security problems publicly; see the [security policy](SECURITY.md).

## License

[Apache 2.0](LICENSE). Third-party notices are in [NOTICE](NOTICE).
