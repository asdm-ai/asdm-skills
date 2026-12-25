# azure-devops-skill user guide

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../../zh-CN/azure-devops/user-guide.md)

This guide leads from an empty machine to the first command and then serves as the reference for everyday work with `azure-devops-skill`. The skill is for anyone who works with Azure DevOps from scripts or agents and cannot, or does not want to, use the `az devops` extension: the extension cannot connect to an on-premises server, while the skill talks to both products with the same commands. It needs Node.js 20 or later and nothing else — no `az`, no Azure CLI login, no other package — and each of its commands was run against a cloud organization and an on-premises server; the verification record is part of its reference documents. The reference of every command and option is in [commands](../../../skills/azure-devops-skill/references/en-US/commands.md); this guide gives the shorter path and the explanations around it.
## 1. Quick start

### Agent-guided installation

Hand this prompt to your agent — in the chat of CodeBuddy, Claude Code or whichever agent you use. It lets the agent lead you through the steps of this quick start: it installs the skill, asks you what it needs to know, guides the configuration and the first steps, and explains each one as it goes.

```text
You are setting up azure-devops-skill for me, step by step, and then teaching me how to use it. Wait for my answer at each step and never guess a value.

1. Check that Node.js 20 or later is installed (node --version) and tell me what to do when it is missing.
2. Install the skill for yourself: npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -a <your agent> -y — then read the SKILL.md of the installed skill and follow its rules from now on. The command line of the skill is the entry script scripts/asdm-ado.mjs inside the installed directory; call it with Node.js and tell me its path.
3. Ask me which target I work with — Azure DevOps Services (the cloud) or Azure DevOps Server (on-premises) —, the organization or the server address, and the project. Never ask me for the personal access token in the chat. Tell me instead to write the variables into the file ~/.asdm/azure-devops.env (readable by my own account only, outside every repository) or to export them in my shell: ADO_TARGET together with ADO_CLOUD_PAT, ADO_CLOUD_ORG_URL and ADO_CLOUD_PROJECT for the cloud, or with ADO_SERVER_PAT, ADO_SERVER_URL and ADO_SERVER_PROJECT for a server.
4. Once I confirm that the file is written, run the self-check of the skill — asdm-ado env, asdm-ado whoami and asdm-ado doctor — and explain the result in plain words; help me fix what fails before going on.
5. Show me my first reads — asdm-ado project list --output table, asdm-ado repo list --output table and asdm-ado pr list --repo <repository> --output table — and one rehearsed write with --dry-run. Explain that you carry out a write only when I ask for it, and that you complete a pull request only when I say so.
6. Finish with a short guide to everyday use: how to ask you for a pull request, a pipeline run or a work item, what --output and --query do, and where the user guide and the command reference are.
```

**Install the skill** for your agent with the installer of the Agent Skills specification; the [installation page](../install.md) describes the other channels.

**Configure the target.** The skill reads its target, its address and the token from environment variables and never asks for them on the command line. For the cloud, saved as `~/.asdm/azure-devops.env` or exported in your shell:

```sh
ADO_TARGET=cloud
ADO_CLOUD_PAT=<personal access token>
ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
ADO_CLOUD_PROJECT=<project>
```

Keep the file out of every repository and readable by your own account only.

**Check the connection and read before you write.** The path of the command line is `.codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs` with CodeBuddy as the agent; the installer's summary names the directory for another agent. This guide calls the command line `asdm-ado`.

```bash
node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version
asdm-ado whoami
asdm-ado doctor
asdm-ado project list --output table
asdm-ado repo list --output table
asdm-ado pr list --repo <repository> --output table
```

`--output table` (short `-o table`) prints a table to read; the default is JSON, for scripts and agents; `-o tsv` gives tab-separated values.

**Rehearse the first write.** Every write command takes `--dry-run`: it prints the request it would send and sends nothing.

```bash
asdm-ado branch create --repo <repository> --name feature/example --dry-run
asdm-ado branch create --repo <repository> --name feature/example
```

## 2. Configure

The skill never asks for an address or a token on the command line; everything comes from variables. One variable selects the target, and each target has variables of its own, so one environment can hold both.

| Variable | Required | Meaning |
|---|---|---|
| `ADO_TARGET` | Yes, or `--target` on the command line | `cloud` or `server`. |
| `ADO_CLOUD_PAT` | For `cloud` | A personal access token. |
| `ADO_CLOUD_ORG_URL` | For `cloud` | `https://dev.azure.com/<organization>`. |
| `ADO_CLOUD_PROJECT` | No | The project commands use when `--project` is not given. |
| `ADO_SERVER_PAT` | For `server` | A personal access token. |
| `ADO_SERVER_URL` | For `server` | The collection address, `https://<server>/<collection>`. |
| `ADO_SERVER_PROJECT` | No | The project commands use when `--project` is not given. |

Proxies, output format, timeouts, retries and polling have variables of their own; [environment](../../../skills/azure-devops-skill/references/en-US/environment.md) lists them all, and the template [`.env.example`](../../../skills/azure-devops-skill/.env.example) has every name with a comment.

### Where the values come from

A variable can be set in several places. When more than one sets it, the higher one in this list wins:

1. the environment variables of the process;
2. a file named with `--env-file`;
3. `.env.local` in the workspace root;
4. `.env` in the workspace root;
5. `~/.asdm/azure-devops.env`, the per-user file.

The workspace root is the nearest directory, starting from the working directory, that holds a `.asdm` directory; without one, the top-level directory of the Git repository; without either, the working directory. The files hold one `NAME=value` per line; quotes are optional, `#` starts a comment and nothing is expanded.

### Keeping credentials

- Put tokens into the per-user file `~/.asdm/azure-devops.env`, readable by your own account only, or export them in your environment. Either way they are the same for every project; the two files of a workspace exist for a project that needs another target or token.
- The environment files of a workspace must be ignored by Git. `asdm-ado doctor` tells you when they are not.
- Never put a token or a password on a command line: the shell history and the process list keep it. When an option needs a secret, pass the name of a variable instead: `--value @env:NAME`. The value is read from the environment and printed as `[redacted]` by a `--dry-run`.
- Create the personal access token in the user settings of the organization or the server, with a limited lifetime and only the permissions the tasks need. `asdm-ado whoami` shows the identity it belongs to.
- On a server, `git` may need a domain account where a personal access token is not accepted. `ADO_SERVER_USERNAME` and `ADO_SERVER_PASSWORD` exist for `git`; the skill itself does not use them.

### Self-check

```bash
asdm-ado env            # every variable with the layer it comes from; no value is printed
asdm-ado whoami         # the identity behind the token
asdm-ado doctor         # connectivity, identity, access to the project, ignored environment files
```

`asdm-ado doctor` exits with the code of the first failed check and names what to set. `asdm-ado doctor --probe --repo <repository>` goes one step further and creates and deletes a branch to show whether the credentials may write; use a repository set up for such tests.

## 3. Basic commands

A command is `asdm-ado <group> <command> [options]`. `asdm-ado --help` lists the groups and `asdm-ado <group> <command> --help` every option of one command. Every command takes `--target`, `--project`, `--output`, `--query`, `--verbose` and `--env-file`; write commands take `--dry-run` as well.

| Group | What it is for | A typical command |
|---|---|---|
| `project`, `repo`, `branch`, `item`, `commit`, `file` | Projects, repositories, branches and files: list, read, create, delete, push. | `asdm-ado file push --repo app --branch main --message "Fix" --add src/app.js` |
| `pr`, `reviewer` | Pull requests and their reviewers: create, list, show, vote, wait for the policies, complete. | `asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"` |
| `policy` | Branch policies: build validation, minimum reviewer count and policies of other types. | `asdm-ado policy build create --repo app --branch main --pipeline 3` |
| `pipeline`, `artifact` | Pipelines and their runs: create, run, wait, read the timeline and the logs, download artifacts, cancel, rerun. | `asdm-ado pipeline run --id 3 --branch main --wait` |
| `workitem`, `boards` | Work items and boards: types, create, update, query. | `asdm-ado workitem create --type Task --title "Read the logs"` |
| `endpoint`, `pool`, `agent`, `queue` | Service connections, agent pools, agents and queues. | `asdm-ado pool list` |
| `rest` | Any API of the organization or collection that has no command of its own. | `asdm-ado rest GET /_apis/build/definitions?project=app` |

The examples use `app` as a repository, in a project named by `ADO_CLOUD_PROJECT` or `ADO_SERVER_PROJECT`. Replace the names with your own.

### Repositories and branches

```bash
asdm-ado repo list
asdm-ado branch list --repo app
asdm-ado branch create --repo app --name feature/login-fix
asdm-ado branch delete --repo app --name feature/login-fix
```

### Files and commits

`file push` commits local files to a branch in one request; the path of a file in the repository is its path below the working directory.

```bash
asdm-ado file push --repo app --branch feature/login-fix --message "Fix the login" --add src/login.js
asdm-ado item get --repo app --path README.md --branch main
asdm-ado commit list --repo app --branch main --top 5
```

### Pull requests, and completing one

```bash
asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"
asdm-ado pr list --repo app --status active --output table
asdm-ado pr show --id 123
asdm-ado pr policy wait --id 123          # exit code 0 once every policy approved
asdm-ado pr policy list --id 123          # each evaluation and the run it launched
asdm-ado pipeline timeline --id <run>
asdm-ado pr reviewer add --id 123 --user "Ada Lovelace" --required
asdm-ado pr vote --id 123 --vote approve
asdm-ado pr update --id 123 --status completed --wait
```

Completing a pull request merges it. The skill does so only when `--status completed` is stated; completion is asynchronous, so `--wait` reads until the status has changed. `--delete-source-branch` removes the branch with the merge. The order of a change and the rules to follow: [pull request flow](../../../skills/azure-devops-skill/references/en-US/pull-request-flow.md).

### Branch policies

```bash
asdm-ado policy list --repo app --branch main
asdm-ado policy build create --repo app --branch main --pipeline 3
asdm-ado policy reviewers create --repo app --branch main --count 2 --submitter-can-vote
asdm-ado policy update --id 11 --enabled false
asdm-ado policy delete --id 11
```

Build validation makes a pipeline run before a pull request can be completed; `--pipeline` takes an ID or a name. A policy of any other type is created from a JSON file with `policy create`; see [branch policies](../../../skills/azure-devops-skill/references/en-US/branch-policies.md).

### Pipelines and runs

```bash
asdm-ado pipeline list --repo app
asdm-ado pipeline create --name "App CI" --repo app --yaml-path /azure-pipelines.yml --queue "Azure Pipelines"
asdm-ado pipeline run --id 3 --branch main --wait
asdm-ado pipeline runs list --id 3 --top 5 --output table
asdm-ado pipeline timeline --id 55
asdm-ado pipeline timeline --id 55 --stages
asdm-ado pipeline logs get --id 55 --task Checkout
asdm-ado pipeline artifact download --id 55 --name drop --path ./drop
asdm-ado pipeline cancel --id 55
asdm-ado pipeline rerun --id 55
```

`pipeline create` authorizes the new pipeline for its agent queue — a server requires that before a first run — and starts a first run unless `--skip-first-run` is given; `--queue` is the name of a queue from `asdm-ado queue list`; a `--branch` given is the default branch of the definition as well, and `--folder` is the folder to create it in. Variables, template parameters and reading a run: [pipeline operations](../../../skills/azure-devops-skill/references/en-US/pipeline-operations.md).

### Work items

```bash
asdm-ado workitem types
asdm-ado workitem create --type Task --title "Read the logs"
asdm-ado workitem update --id 400 --field System.State=Done
asdm-ado boards query --wiql "SELECT [System.Id], [System.Title] FROM WorkItems WHERE [System.State] = 'Done'"
```

A type is matched by name or by reference name, so `Task` also finds the type under its name in the language of the server.

### Service connections and agent pools

```bash
asdm-ado endpoint list --type azurerm
asdm-ado endpoint show --id <id>
asdm-ado pool list
asdm-ado agent list --pool <pool>
asdm-ado queue list
```

A service connection is created with `endpoint create`; its secrets go in by name (`--secret-param NAME=@env:NAME`) and are never printed back. Agent pools and queues belong to the organization or collection, not to a project.

### Any API

A task without a command of its own is done with `rest`: `asdm-ado rest METHOD PATH`, where `METHOD` is `GET`, `POST`, `PATCH`, `PUT` or `DELETE` and `PATH` is relative to the organization or collection address, as in `asdm-ado rest GET /_apis/build/definitions?project=app`.

## 4. Usage scenarios

### A change with its pull request, seen through to the end

From a branch to a completed pull request; the order of the steps and the rules to follow are in the [pull request flow](../../../skills/azure-devops-skill/references/en-US/pull-request-flow.md).

```bash
asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"
asdm-ado pr list --repo app --status active --output table
asdm-ado pr show --id 123
asdm-ado pr policy wait --id 123          # exit code 0 once every policy approved
asdm-ado pr policy list --id 123          # each evaluation and the run it launched
asdm-ado pipeline timeline --id <run>
asdm-ado pr reviewer add --id 123 --user "Ada Lovelace" --required
asdm-ado pr vote --id 123 --vote approve
asdm-ado pr update --id 123 --status completed --wait
```

### Why a pipeline run failed

Read the stages of a run (a skipped stage has no tasks), then its timeline, then the log of the step that failed; run it again or cancel it.

```bash
asdm-ado pipeline timeline --id 55 --stages
asdm-ado pipeline timeline --id 55
asdm-ado pipeline logs get --id 55 --task Checkout
asdm-ado pipeline cancel --id 55
asdm-ado pipeline rerun --id 55
```

### A new pipeline on a server

A server requires that a pipeline is authorized for its queue before a first run; `pipeline create` does it and starts a first run unless `--skip-first-run` is given.

### Protecting a branch

Build validation makes a pipeline run before a pull request can be completed; `--pipeline` takes an ID or a name.

### The cloud and a server side by side

One variable selects the target, so one environment can hold both; `--target` on a command names one for that command alone.

## 5. Output and exit codes

The result goes to stdout and everything else to stderr. `--output` (or `ADO_OUTPUT`) picks a format:

| Format | For |
|---|---|
| `json` (default) | The whole result with its field names, in a fixed order; for scripts and agents. |
| `tsv` | Tab-separated values; a few columns to keep or to pass on. A list projection such as `[].[id,name]` has no header. |
| `table` | An aligned table, to read in a terminal; a list projection has no header and no rule. |

`--query` filters and reshapes the result before it is formatted. It takes a JMESPath expression, the same syntax as the `--query` of `az`:

```bash
asdm-ado pr list --repo app --query '[].{id:pullRequestId,title:title}' -o tsv
asdm-ado pipeline runs list --id 3 --top 5 --query '[].{id:id,result:result}' -o tsv
asdm-ado pipeline list --repo app --query "[?contains(name,'ci')].[id,name]" -o tsv
```

Quote the expression so that the shell leaves its brackets alone.

The exit codes:

| Code | Meaning |
|---|---|
| `0` | Success. |
| `1` | The operation failed, or a wait ended with a result that is not approved. |
| `2` | Invalid arguments; `--help` shows the options. |
| `3` | A required environment variable is missing; the message names it. |
| `4` | Authentication or permission failed. |
| `5` | A wait timed out. |
| `6` | A write request hit a network error and its outcome is unknown; read the state before you send it again. |

When a result is kept as evidence, keep the exit code with it:

```bash
asdm-ado pr policy list --id 123 > policy.txt 2>&1; echo "exit=$?" >> policy.txt
```

Details: [evidence and output](../../../skills/azure-devops-skill/references/en-US/evidence-and-output.md).

## 6. The cloud and a server

The same commands work on Azure DevOps Services and on Azure DevOps Server. The skill applies the rules that are the same on both and handles their differences itself; these five are the ones you can see:

| Difference | Cloud | Server |
|---|---|---|
| Where the identity is read | A host of its own, derived from the organization address | The collection address |
| Work items | English type names; a work item can be destroyed for good (`workitem delete --destroy`) | Type names in the language of the server; no destruction for good, and the skill refuses |
| A new pipeline | The hosted queue usually needs no authorization | Must be authorized for its queue before its first run; `pipeline create` does it |
| Artifacts of a run | Pipeline artifacts and build artifacts | Build artifacts only |
| After a deletion | A deleted repository can stay in the list for a moment | Objects are gone from the list at once |

To see which one a command talked to: `asdm-ado whoami` names the target, and every write command prints `asdm-ado: target cloud` or `asdm-ado: target server` before it runs. The complete lists of the shared rules and the differences: [cloud and server](../../../skills/azure-devops-skill/references/en-US/cloud-vs-server.md).

## 7. Common questions

- **The command does not start: `missing required environment variable: ADO_TARGET` (exit code `3`).** No target is stated. Pass `--target cloud` or `--target server`, or set `ADO_TARGET`; the variables of that target must be set as well.
- **`HTTP 401` (exit code `4`).** The token is not accepted: expired, or pasted with a line break. `asdm-ado whoami` shows whose it is.
- **`HTTP 403` (exit code `4`).** The identity may not do this; check the permissions of the account in the project.
- **`HTTP 404`.** The object does not exist, or the identity may not see it. Check the ID and the project; `--verbose` shows the address that was called.
- **`is not available in this version` (exit code `2`).** The command does not exist in the installed version of the skill; `asdm-ado --help` lists what does. An old copy is usually the reason (section 9).
- **A list is empty.** `--query` runs before the output; drop it once to see the fields, and check the project.
- **A wait ended with exit code `1` or `5`.** A policy or a run did not approve, or the time ran out. `asdm-ado pr policy list --id 123` and `asdm-ado pipeline runs show --id <run>` show why; `--timeout` or `ADO_POLL_TIMEOUT` gives more time.
- **A write command exited with `6`.** The request was sent and the answer was lost. Read the state with a show or list command before you send it again.
- **How do I switch targets?** `--target` on one command, or `ADO_TARGET` for all of them; the variables of both targets can stay in the same file.
- **Does the skill merge pull requests by itself?** No. It lists, shows and waits; it completes a pull request only when `--status completed` is stated.
- **The installer cannot clone the repository.** The machine cannot reach GitHub; install the npm package from a mirror instead (section 2).
- **Where is the installed skill?** The installer's summary names the path; with CodeBuddy as the agent it is `.codebuddy/skills/azure-devops-skill/` in the project. `npx skills list` shows what is installed.
- **The network needs a proxy.** `ADO_PROXY` for both targets, or `ADO_CLOUD_PROXY` and `ADO_SERVER_PROXY` for one each; `ADO_PROXY_USERNAME`, `ADO_PROXY_PASSWORD` and `ADO_NO_PROXY` belong to them. `http://`, `https://` and `socks5://` addresses work without other software.

Every message and what to do about it: [troubleshooting](../../../skills/azure-devops-skill/references/en-US/troubleshooting.md).
