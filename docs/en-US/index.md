# asdm-skills documentation

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/index.md)

asdm-skills is the official collection of agent skills published by asdm.ai. A skill is a directory with a `SKILL.md` file that tells an agent when to use it and which rules to follow; some skills of this collection also carry a command line that does the actual work, so they are just as useful from a script or a terminal, without an agent; others guide an agent that runs a command line installed separately. The skills do not depend on each other and are installed and released one by one.
## The guide of each skill

| Skill | What it does | Its guide |
|---|---|---|
| [`azure-devops-skill`](../../skills/azure-devops-skill/) | Operates Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) with one command line: pull requests and branch policies, pipelines and their runs, repositories, branches and files, work items, service connections and agent pools. | [User guide](azure-devops/user-guide.md) |
| [`asdm-backlogs-skill`](../../skills/asdm-backlogs-skill/) | Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: the status, the time worked and the dependencies of requirements, features, tasks and steps, kept in a tracking store that is the source of truth, with plans, a ledger that travels through Git and a local board. | [User guide](asdm-backlogs/user-guide.md) |
| [`asdm-ke-skill`](../../skills/asdm-ke-skill/) | Guides an AI coding agent to query the code ontology of Java and front-end repositories with the `ke` command line of ASDM KE: call chains and reverse call chains, change-impact analysis, database tables and their mapping to entities and MyBatis mappers, and front-end components, routes, stores and API call sites. The skill has no command line of its own; `ke` is installed separately from the ASDM Account Center. | [User guide](asdm-ke/user-guide.md) |

Each guide leads from the installation to the first command and then serves as the reference for everyday work with its skill: a quick start, the configuration, the basic commands, usage scenarios and answers to common questions.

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

## Pages common to every skill

- [Installation, versions and updates](install.md) — the four installation channels, pinning a version, running a command line, moving to a new version and where to get help.

## How the documentation is organized

Every page exists in English and in Chinese, at the same depth under `en-US/` and `zh-CN/`; the first line of each page switches between the two. A skill keeps the reference of its own commands in `references/` inside its directory, linked from its README and from its guide here. The rules an agent follows are in the `SKILL.md` of each skill.

The [README of the repository](../../README.md) introduces the collection in short; the [contribution guide](../../CONTRIBUTING.md) explains how to add a skill and how a release is made.
