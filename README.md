<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

**English** | [Chinese README](README.zh-CN.md)

[![CI](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml)

# asdm-skills

The official collection of agent skills published by asdm.ai. Each skill is a directory with a `SKILL.md` file that follows the [Agent Skills open specification](https://agentskills.io) and installs into any agent that supports it. The whole repository is one plugin as well, so a plugin marketplace installs every skill at once.

## Skills

| Skill | What it does |
|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | Operates Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) with one command line: pull requests and branch policies, pipelines and their runs, repositories, branches and files, work items, service connections and agent pools. It calls the REST APIs directly, so it needs nothing but Node.js and works where the `az devops` extension cannot connect. |

## Quick start

1. **Prepare.** Node.js 20 or later; a personal access token for your Azure DevOps organization or server; and, for the installation below, access to GitHub (an npm mirror works too — see the user guide).

2. **Install** the skill into the current project:

   ```bash
   npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
   ```

   The installer asks which agent the skill is for; `-a <agent>` answers in the command and `-g` installs into your user directory instead. The npm package and the CodeBuddy and Claude Code plugin marketplaces are described in the user guide.

3. **Configure.** The skill reads its target, its address and the token from environment variables and never asks for them on the command line. The shortest configuration for the cloud, saved as `~/.asdm/azure-devops.env` or exported in your shell:

   ```sh
   ADO_TARGET=cloud
   ADO_CLOUD_PAT=<personal access token>
   ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
   ADO_CLOUD_PROJECT=<project>
   ```

   Keep the file out of every repository.

4. **Run the first command.** The installer's summary names the directory of the skill; with CodeBuddy as the agent it is `.codebuddy/skills/azure-devops-skill/` inside the project:

   ```bash
   node .codebuddy/skills/azure-devops-skill/scripts/ado.mjs --version
   node .codebuddy/skills/azure-devops-skill/scripts/ado.mjs env
   node .codebuddy/skills/azure-devops-skill/scripts/ado.mjs whoami
   ```

   The user guide calls this command line `ado`. An agent picks the skill up by itself when a task mentions Azure DevOps; the rules it then follows are in the skill's `SKILL.md`.

## Documentation

The [user guide](docs/en-US/user-guide.md) holds everything else: every installation channel, pinning a version, all environment variables and where they may be stored, the first read and write commands, commands by task, output and exit codes, the differences between the cloud and a server, and answers to common questions. The [skill's own README](skills/azure-devops-skill/README.md) points to the reference document of every command.

## Contributing

See the [contribution guide](CONTRIBUTING.md). Every commit needs a sign-off (`git commit -s`); the release process is described in the same guide.

## Security

Please do not report security problems publicly; see the [security policy](SECURITY.md).

## License

[Apache 2.0](LICENSE). Third-party notices are in [NOTICE](NOTICE).
