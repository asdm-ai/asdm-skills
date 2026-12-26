<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](README.zh-CN.md)

[![CI](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Release workflow](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/release.yml) [![npm](https://img.shields.io/npm/v/@asdm-ai/asdm-skills?logo=npm)](https://www.npmjs.com/package/@asdm-ai/asdm-skills) [![GitHub release](https://img.shields.io/github/v/release/asdm-ai/asdm-skills?label=release)](https://github.com/asdm-ai/asdm-skills/releases) [![Node.js](https://img.shields.io/node/v/@asdm-ai/asdm-skills?logo=node.js)](package.json)
[![License](https://img.shields.io/github/license/asdm-ai/asdm-skills)](LICENSE) [![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8a2be2?logo=github)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml) [![Agent Skills](https://img.shields.io/badge/Agent%20Skills-open%20specification-blue)](https://agentskills.io) [![DCO](https://img.shields.io/badge/DCO-signed%20commits-blue)](CONTRIBUTING.md)
# asdm-skills

The official collection of agent skills published by asdm.ai. A skill is a directory with a `SKILL.md` file that follows the [Agent Skills open specification](https://agentskills.io) and tells an agent when to use it and which rules to follow. Some skills of this collection carry a command line that does the actual work, so they are just as useful from a script or a terminal, without an agent; others guide an agent that runs a command line installed separately, and say how to get it. Each skill installs on its own; the whole repository is one plugin as well, so a plugin marketplace installs every skill at once.

This README introduces the collection: what each skill does, how to choose and install one, and where its documentation lives. The quick start, the configuration and the commands of a skill are described in its own README.

## Skills

| Skill | What it does | Needs | Documentation |
|---|---|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | Operates Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) with one command line: pull requests and branch policies, pipelines and their runs, repositories, branches and files, work items, service connections and agent pools. It calls the REST APIs directly, so it works where the `az devops` extension cannot connect. | Node.js 20 or later; a personal access token for the organization or the server | [README](skills/azure-devops-skill/README.md) with install, configure and quick start; the [user guide](docs/en-US/azure-devops/user-guide.md) for the quick start and the everyday use of this skill |
| [`asdm-backlogs-skill`](skills/asdm-backlogs-skill/) | Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: the codes of requirements, features, tasks and steps; the status, the time worked and the dependencies between them, kept in a tracking store that is the source of truth, with the documents as their readable projection; plans; and the ledger that carries the tracking data through Git. It comes with a local board that shows what can be started next. | Node.js 22.13 or later; Git | [README](skills/asdm-backlogs-skill/README.md) with install, quick start and every command |
| [`asdm-ke-skill`](skills/asdm-ke-skill/) | Guides an AI coding agent to query the code ontology of Java and front-end repositories with the `ke` command line of ASDM KE: call chains and reverse call chains, change-impact analysis, database tables and their mapping to entities and MyBatis mappers, front-end components, routes, stores and API call sites. The skill has no command line of its own; `ke` is installed separately from the ASDM Account Center. | Node.js 18 or later; the `ke` command line 0.3.16 or later | [README](skills/asdm-ke-skill/README.md) with install, how to get `ke`, quick start and every command |

Both skills are written for Node.js alone: no third-party package has to be installed.

## Choose a skill

- **You work with Azure DevOps** — pull requests, pipelines, work items, a server the `az devops` extension cannot reach — and want one command line for scripts and agents: [`azure-devops-skill`](skills/azure-devops-skill/README.md).
- **You plan work in documents** — requirements, features, tasks and steps written in Markdown under Git — and want an agent or a command line to keep their status, their time and their dependencies, and to tell what can be started next: [`asdm-backlogs-skill`](skills/asdm-backlogs-skill/README.md).
- **You want an agent to understand a large Java or front-end repository** — who calls a method, what a change affects, which table an entity maps to, which page calls which API — without scanning every file: [`asdm-ke-skill`](skills/asdm-ke-skill/README.md).

The skills do not depend on each other and can be installed in any combination.

## Agent-guided installation

To be led through the installation, the configuration and the first steps by an agent, copy this prompt into the chat of your agent — CodeBuddy, Claude Code or whichever agent you use. It works for every skill of this collection: the agent asks which skill you need, installs it, guides you through what the skill needs, checks that it works and teaches you the basics. The guide of each skill has a prompt of its own with more detail for that skill.

```text
Help me install and configure the skills of asdm-skills and teach me how to use them. Work step by step, wait for my answer at each step and never guess a value.

1. Ask me which skill I need unless my task already makes it clear: azure-devops-skill to operate Azure DevOps (the cloud or an on-premises server), asdm-backlogs-skill to track the requirement suites of a workspace, asdm-ke-skill to query the code ontology of a Java or front-end repository, or any of them. Check that Node.js is installed (node --version): 20 or later for azure-devops-skill, 22.13 or later for asdm-backlogs-skill, 18 or later for asdm-ke-skill.
2. Install each skill for yourself: npx skills add asdm-ai/asdm-skills --skill <skill> -a <your agent> -y — then read the SKILL.md of each installed skill and follow its rules from now on. The command line of a skill is the entry script in its scripts directory (asdm-ado.mjs for azure-devops-skill, asdm-backlogs.mjs for asdm-backlogs-skill); run it with Node.js and tell me its path. asdm-ke-skill has no command line of its own: it guides you and needs the ke command line, which I install myself (see the next step).
3. Guide me through the configuration of each skill, and never ask me for a secret in the chat.
   - azure-devops-skill: ask me which target I work with — Azure DevOps Services (the cloud) or Azure DevOps Server (on-premises) —, the organization or the server address, and the project. Have me write the variables into the file ~/.asdm/azure-devops.env (readable by my own account only, outside every repository) or export them in my shell: ADO_TARGET together with ADO_CLOUD_PAT, ADO_CLOUD_ORG_URL and ADO_CLOUD_PROJECT for the cloud, or with ADO_SERVER_PAT, ADO_SERVER_URL and ADO_SERVER_PROJECT for a server.
   - asdm-backlogs-skill: ask me for the workspace root — the directory that holds the management area .asdm, a Git repository of its own; create the .asdm directory only with my consent — and for the working language of the documents, zh-CN or en-US. Then run the command line in that directory with: init --lang <the language I chose>.
   - asdm-ke-skill: the skill needs the ke command line (0.3.16 or later), which is not published on npm. When ke is missing or too old, do not install or upgrade it yourself and never issue or fill in a ticket for me: tell me to sign up and sign in at https://account.asdm.ai, to open the "KE Personal Edition" page of the console, to click "Copy command" under "Install with one command" and to paste the command into a terminal, and wait until I confirm.
4. Check that everything works and explain the result in plain words, helping me fix what fails: for azure-devops-skill run asdm-ado env, asdm-ado whoami and asdm-ado doctor; for asdm-backlogs-skill show me what init created and run asdm-backlogs check; for asdm-ke-skill run ke --version and ke server status.
5. Teach me the basics. With azure-devops-skill: read before writing (asdm-ado project list --output table and asdm-ado pr list --repo <repository> --output table), rehearse a write with --dry-run, and carry out a write or complete a pull request only when I ask for it. With asdm-backlogs-skill: create the first requirement with req create, register it with sync, and explain next, status and board. With asdm-ke-skill: run the readiness check and ke server status, build the ontology of my repository with ke import start --repo <absolute path>, pin the snapshot, and show me a first reverse call chain with ke link calledBy. Then point me to the user guide of each skill in the documentation of the repository (https://github.com/asdm-ai/asdm-skills, under docs/).
```

## Install a skill

A skill is installed with the installer of the Agent Skills specification; `--skill` names the skill and `-a` the agent it is for. The installer asks for the agent when `-a` is not given, and `-g` installs into the user directory instead of the project:

```bash
npx skills add asdm-ai/asdm-skills --skill <skill> -a <agent>
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
npx skills add asdm-ai/asdm-skills --skill asdm-backlogs-skill
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill
```

The npm package `@asdm-ai/asdm-skills` and the plugin marketplaces install the same files; they are described in [Installation, versions and updates](docs/en-US/install.md), together with pinning a version at install time.

What follows the installation is different for each skill, and each skill's README leads through it:

| After the installation | `azure-devops-skill` | `asdm-backlogs-skill` | `asdm-ke-skill` |
|---|---|---|---|
| Configure | The target, its address and the personal access token are read from environment variables; nothing is asked for on the command line. | Nothing to configure: the command line finds the workspace from the directory it runs in. | Nothing to configure. The skill needs the separately installed `ke` command line; its README tells how to get it from the ASDM Account Center. |
| First command | `node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs whoami` | `node .codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs init` | `ke server status`, a command of the `ke` command line that is installed separately |
| The path of the command line | `.codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs` with CodeBuddy as the agent; the installer's summary names the directory for another agent | `.codebuddy/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs` likewise | None of its own: the agent runs `ke`, which is installed outside the repository |

An agent picks a skill up by itself when a task matches the description in its `SKILL.md`; the rules it then follows are written there as well.

## Documentation

| Document | Contents |
|---|---|
| [The README of `azure-devops-skill`](skills/azure-devops-skill/README.md) | Install, configure and quick start of this skill, with a link to the reference document of every command. |
| [The README of `asdm-backlogs-skill`](skills/asdm-backlogs-skill/README.md) | Install, quick start, every command and the library of this skill. |
| [The README of `asdm-ke-skill`](skills/asdm-ke-skill/README.md) | Install, how to get the `ke` command line, quick start and the reference documents of this skill. |
| [`SKILL.md`](skills/azure-devops-skill/SKILL.md) of each skill | What an agent needs: when to use the skill, the commands and the rules to follow. |
| [The documentation index](docs/en-US/index.md) | Every guide of the repository at a glance. |
| [Installation, versions and updates](docs/en-US/install.md) | Common to every skill: the installation channels, how to run a command line, pin a version, move to a new version and get help. |
| [The user guide of `azure-devops-skill`](docs/en-US/azure-devops/user-guide.md) | Quick start, configuration, basic commands, usage scenarios and common questions of this skill. |
| [The user guide of `asdm-backlogs-skill`](docs/en-US/asdm-backlogs/user-guide.md) | Quick start, configuration, basic commands, usage scenarios and common questions of this skill. |
| [The user guide of `asdm-ke-skill`](docs/en-US/asdm-ke/user-guide.md) | Quick start, configuration, basic commands, usage scenarios and common questions of this skill. |
| [The contribution guide](CONTRIBUTING.md) | How to add a skill, the conventions of the repository, the checks and the release process. |

Each skill keeps its own `CHANGELOG.md`; it is versioned and released on its own.

## Repository layout

```
asdm-skills/
├── skills/
│   ├── azure-devops-skill/   SKILL.md, scripts/, references/ in two languages, README
│   ├── asdm-backlogs-skill/  SKILL.md, scripts/, board/, assets/, README
│   └── asdm-ke-skill/        SKILL.md, references/ in two languages, tests/, README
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
