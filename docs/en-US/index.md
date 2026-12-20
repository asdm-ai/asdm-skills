# asdm-skills documentation

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/index.md)

asdm-skills is the official collection of agent skills published by asdm.ai. A skill is a directory with a `SKILL.md` file that tells an agent when to use it and which rules to follow; every skill of this collection also carries a command line that does the actual work, so it is just as useful from a script or a terminal, without an agent. The skills do not depend on each other and are installed and released one by one.
## The guide of each skill

| Skill | What it does | Its guide |
|---|---|---|
| [`azure-devops-skill`](../../skills/azure-devops-skill/) | Operates Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) with one command line: pull requests and branch policies, pipelines and their runs, repositories, branches and files, work items, service connections and agent pools. | [User guide](azure-devops/user-guide.md) |
| [`asdm-backlogs-skill`](../../skills/asdm-backlogs-skill/) | Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: the status, the time worked and the dependencies of requirements, features, tasks and steps, kept in a tracking store that is the source of truth, with plans, a ledger that travels through Git and a local board. | [User guide](asdm-backlogs/user-guide.md) |

Each guide leads from the installation to the first command and then serves as the reference for everyday work with its skill: a quick start, the configuration, the basic commands, usage scenarios and answers to common questions.

## Pages common to every skill

- [Installation, versions and updates](install.md) — the four installation channels, pinning a version, running a command line, moving to a new version and where to get help.

## How the documentation is organized

Every page exists in English and in Chinese, at the same depth under `en-US/` and `zh-CN/`; the first line of each page switches between the two. A skill keeps the reference of its own commands in `references/` inside its directory, linked from its README and from its guide here. The rules an agent follows are in the `SKILL.md` of each skill.

The [README of the repository](../../README.md) introduces the collection in short; the [contribution guide](../../CONTRIBUTING.md) explains how to add a skill and how a release is made.
