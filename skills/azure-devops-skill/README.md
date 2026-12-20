# azure-devops-skill / Azure DevOps Skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](README.zh-CN.md)

One command line for Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises): pull requests and their policies, pipelines and their runs, repositories, work items, service connections and agent pools. It calls the REST APIs directly, so it needs nothing but Node.js and works where the `az devops` extension cannot connect.

## Requirements

- Node.js 20 or later.
- Network access to the organization or to the server.
- A personal access token for each target you use.

## Install

**From this repository:** run the entry script where it is, or put the `bin` directory on your `PATH`:

```bash
node skills/azure-devops-skill/scripts/asdm-ado.mjs --help
skills/azure-devops-skill/bin/asdm-ado --help
```

**With a skill installer:** the skill follows the [Agent Skills specification](https://agentskills.io), so an installer can place a copy for your agent:

```bash
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill
```

See the [repository README](../../README.md) for npm and plugin marketplaces, and the [user guide](../../docs/en-US/azure-devops/user-guide.md) for every installation channel, configuration, and the commands by task.

## Configure

The skill reads its configuration from environment variables or from a `.env`-style file; nothing is asked for on the command line. The shortest configuration for the cloud, saved as `~/.asdm/azure-devops.env` (or exported in your shell):

```sh
ADO_TARGET=cloud
ADO_CLOUD_PAT=<personal access token>
ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
ADO_CLOUD_PROJECT=<project>
```

For a server, name the collection address and the server's variables instead:

```sh
ADO_TARGET=server
ADO_SERVER_PAT=<personal access token>
ADO_SERVER_URL=https://<server>/<collection>
```

Keep these files out of every repository and read [environment](references/en-US/environment.md) for every variable, including proxies, output and the wait and retry settings. [security.md](references/en-US/security.md) explains how to pass a secret by the name of an environment variable (`@env:NAME`).

## Quick start

To be led through these steps by an agent, copy the prompt at the start of the quick start in the [user guide](../../docs/en-US/azure-devops/user-guide.md).

```bash
asdm-ado env                                     # what is set, and where it comes from
asdm-ado doctor --project <project>               # connectivity, identity, access to the project
asdm-ado whoami                                  # the identity behind the token
asdm-ado pr list --repo <repo> -o table          # the active pull requests of a repository
asdm-ado pipeline runs list --id <pipeline> --top 3 -o table
```

A change through a pull request:

```bash
asdm-ado branch create --repo <repo> --name feature/example
asdm-ado file push --repo <repo> --branch feature/example --message "Example" --add README.md
asdm-ado pr create --repo <repo> --source feature/example --target-branch main --title "Example"
asdm-ado pr policy wait --id <pullRequestId>
```

## Documentation

| Document | Contents |
|---|---|
| [Commands](references/en-US/commands.md) | Every command with its options and the exit codes. |
| [Environment](references/en-US/environment.md) | The variables, where they are read from, the two targets. |
| [Cloud and server](references/en-US/cloud-vs-server.md) | The rules shared by both products and the three differences. |
| [Pull request flow](references/en-US/pull-request-flow.md) | The order of commands for a change and the rules to follow. |
| [Pipeline operations](references/en-US/pipeline-operations.md) | Creating, authorizing, running and reading a pipeline. |
| [Branch policies](references/en-US/branch-policies.md) | Build validation, reviewer counts and policies of other types. |
| [Evidence and output](references/en-US/evidence-and-output.md) | Output formats, `--query`, archiving results. |
| [Security](references/en-US/security.md) | Rules that protect credentials. |
| [Troubleshooting](references/en-US/troubleshooting.md) | Every error message and what to do. |
| [中文文档](README.zh-CN.md) | The same documents in Chinese. |

## License

[Apache 2.0](../../LICENSE). The bundled JMESPath library is listed in [NOTICE](../../NOTICE).
