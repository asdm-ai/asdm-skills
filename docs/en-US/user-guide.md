# asdm-skills user guide

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/user-guide.md)

This guide leads from an empty machine to the first command and then serves as the reference for everyday work with `azure-devops-skill`. It ships with every release (in `docs/` of the npm package) and lives in the repository. The installation channels (section 2) and the notes on versions and help (section 9) apply to every skill of the repository; the configuration, the first use, the commands by task, the output and the differences between the cloud and a server (sections 3 to 8) describe `azure-devops-skill`. The reference documents of a skill, with every command and option, are linked from its own README; this guide gives the shorter path and the explanations around it.

## 1. What asdm-skills is, and who it is for

asdm-skills is the official collection of agent skills published by asdm.ai. A skill is a directory with a `SKILL.md` file that tells an agent when to use it and which rules to follow. Every skill of this repository also carries a command line that does the actual work, so it is just as useful from a script or a terminal, without an agent.

The skills of this repository:

| Skill | What it does |
|---|---|
| [`azure-devops-skill`](../../skills/azure-devops-skill/) | Operates Azure DevOps Services (the cloud) and Azure DevOps Server (on-premises) with one command line: pull requests and branch policies, pipelines and their runs, repositories, branches and files, work items, service connections and agent pools. It calls the REST APIs directly. It is the skill this guide describes. |
| [`asdm-backlogs-skill`](../../skills/asdm-backlogs-skill/) | Tracks the requirement suites of a workspace with the `asdm-backlogs` command line: the status, the time worked and the dependencies of requirements, features, tasks and steps, kept in a tracking store, with plans, a ledger and a local board. Its install, its quick start and every command are in [its own README](../../skills/asdm-backlogs-skill/README.md); it needs no configuration. |

`azure-devops-skill` is for anyone who works with Azure DevOps from scripts or agents and cannot, or does not want to, use the `az devops` extension. The extension cannot connect to an on-premises server; the skill talks to both products with the same commands. It needs Node.js 20 or later and nothing else — no `az`, no Azure CLI login, no other package — and each of its commands was run against a cloud organization and an on-premises server; the verification record is part of its reference documents.

## 2. Install

Four channels carry the same files. Choose by what your machine can reach.

| Channel | Needs | What you get |
|---|---|---|
| Generic installer, the `skills` command | GitHub | One skill, placed for one agent |
| npm package `@asdm-ai/asdm-skills` | npm, or a mirror of it | The whole package; its skills are then placed by the same installer |
| CodeBuddy plugin marketplace | GitHub | Every skill of the repository, as one plugin |
| Claude Code plugin marketplace | GitHub | The same |

Node.js 20 or later runs the skill. The generic installer itself asks for Node.js 22.20 or later.

### The generic installer

```bash
# Into the current project; the installer asks which agent it is for
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill

# Without a prompt, for one agent (codebuddy, claude-code, ...)
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -a codebuddy -y

# Into the user directory: available in every project
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -g
```

### Project directory or user directory

A project installation belongs to one project: the copy sits inside the project and `skills-lock.json` at its root records the repository, the commit and a hash of the content, so a team can pin one version and restore it in another checkout with `npx skills install`. With CodeBuddy as the agent, and the installer in its default copy mode, the copy is in `.codebuddy/skills/azure-devops-skill/`; the summary the installer prints names the path for any other agent. No link is created.

A user installation (`-g`) is made once and works in every project; nothing of it is recorded with a project.

To remove a skill: `npx skills remove azure-devops-skill`.

### npm

The npm package holds the same files as the repository. Use it when GitHub is hard to reach and an npm mirror is not:

```bash
npm install @asdm-ai/asdm-skills
npx skills sync                       # places the skills of node_modules for your agent
npx asdm-ado --version                     # runs the command line straight from the package
```

`skills sync` finds every `skills/<name>/SKILL.md` of the installed package and places the skills the same way `skills add` does; `-y` skips its prompt and `--no-gitignore` leaves `.gitignore` alone.

### Plugin marketplaces

The repository is one plugin that contains every skill. Through a marketplace an agent installs it as a whole:

```bash
# CodeBuddy
codebuddy plugin marketplace add asdm-ai/asdm-skills
codebuddy plugin install asdm-skills@asdm-skills

# Claude Code (inside Claude Code the same two exist as slash commands: /plugin marketplace add and /plugin install)
claude plugin marketplace add asdm-ai/asdm-skills
claude plugin install asdm-skills@asdm-skills
```

Where a marketplace puts the plugin and how it updates it is decided by the agent; to stay on one version, use the installer with a tag or the npm package with an exact version (section 9).

To undo: `codebuddy plugin uninstall asdm-skills@asdm-skills`, then `codebuddy plugin marketplace remove asdm-skills`; the same two with `claude`.

### Pinning a version at install time

Every release is a tag `azure-devops-skill/v<version>` and a version of the npm package (section 9 explains the format):

```bash
npx skills add asdm-ai/asdm-skills@azure-devops-skill/v<version> --skill azure-devops-skill
npm install --save-exact @asdm-ai/asdm-skills@<version>
```

The tags are listed on the [releases page](https://github.com/asdm-ai/asdm-skills/releases) of the repository.

### Running the command line

The command line is the entry script of the skill. It is run with Node.js and gets a command group, a command and options:

```bash
node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version    # after skills add -a codebuddy
npx asdm-ado --version                                                      # after npm install
skills/azure-devops-skill/bin/asdm-ado --version                            # in a checkout of this repository
```

This guide writes `asdm-ado` for it. An alias saves typing:

```bash
alias asdm-ado='node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs'   # adjust the path to your installation
```

## 3. Configure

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

Proxies, output format, timeouts, retries and polling have variables of their own; [environment](../../skills/azure-devops-skill/references/en-US/environment.md) lists them all, and the template [`.env.example`](../../skills/azure-devops-skill/.env.example) has every name with a comment.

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

## 4. First use

With the variables in place, read before you write:

```bash
asdm-ado --version
asdm-ado project list --output table
asdm-ado repo list --output table
asdm-ado pr list --repo <repository> --output table
```

`--output table` (short `-o table`) prints a table to read; the default is JSON, for scripts and agents; `-o tsv` gives tab-separated values.

A write command is rehearsed first. Every write command accepts `--dry-run`: it prints the request it would send and sends nothing.

```bash
asdm-ado branch create --repo <repository> --name feature/example --dry-run
asdm-ado branch create --repo <repository> --name feature/example
```

Before a write command runs it prints the target, the project and the signed-in identity on stderr — read the line before you act on the result. The rules the skill follows, and asks of an agent, are in its [SKILL.md](../../skills/azure-devops-skill/SKILL.md); the two that matter most: a pull request is queried and waited for, and completed only when that is stated; a write that failed in the network is not sent again without a look at the current state (exit code `6`).

## 5. Commands by task

A command is `asdm-ado <group> <command> [options]`. `asdm-ado --help` lists the groups and `asdm-ado <group> <command> --help` every option of one command; [commands](../../skills/azure-devops-skill/references/en-US/commands.md) has them all on one page. Every command takes `--target`, `--project`, `--output`, `--query`, `--verbose`, `--env-file`, and write commands take `--dry-run`.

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

Completing a pull request merges it. The skill does so only when `--status completed` is stated; completion is asynchronous, so `--wait` reads until the status has changed. `--delete-source-branch` removes the branch with the merge. The order of a change and the rules to follow: [pull request flow](../../skills/azure-devops-skill/references/en-US/pull-request-flow.md).

### Branch policies

```bash
asdm-ado policy list --repo app --branch main
asdm-ado policy build create --repo app --branch main --pipeline 3
asdm-ado policy reviewers create --repo app --branch main --count 2 --submitter-can-vote
asdm-ado policy update --id 11 --enabled false
asdm-ado policy delete --id 11
```

Build validation makes a pipeline run before a pull request can be completed; `--pipeline` takes an ID or a name. A policy of any other type is created from a JSON file with `policy create`; see [branch policies](../../skills/azure-devops-skill/references/en-US/branch-policies.md).

### Pipelines and runs

```bash
asdm-ado pipeline list --repo app
asdm-ado pipeline create --name "App CI" --repo app --yaml-path /azure-pipelines.yml --queue "Azure Pipelines"
asdm-ado pipeline run --id 3 --branch main --wait
asdm-ado pipeline runs list --id 3 --top 5 --output table
asdm-ado pipeline timeline --id 55
asdm-ado pipeline logs get --id 55 --task Checkout
asdm-ado pipeline artifact download --id 55 --name drop --path ./drop
asdm-ado pipeline cancel --id 55
asdm-ado pipeline rerun --id 55
```

`pipeline create` authorizes the new pipeline for its agent queue — a server requires that before a first run — and starts a first run unless `--skip-first-run` is given; `--queue` is the name of a queue from `asdm-ado queue list`. Variables, template parameters and reading a run: [pipeline operations](../../skills/azure-devops-skill/references/en-US/pipeline-operations.md).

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

## 6. Output and exit codes

The result goes to stdout and everything else to stderr. `--output` (or `ADO_OUTPUT`) picks a format:

| Format | For |
|---|---|
| `json` (default) | The whole result with its field names, in a fixed order; for scripts and agents. |
| `tsv` | Tab-separated values; a few columns to keep or to pass on. |
| `table` | An aligned table, to read in a terminal. |

`--query` filters and reshapes the result before it is formatted. It takes a JMESPath expression, the same syntax as the `--query` of `az`:

```bash
asdm-ado pr list --repo app --query '[].{id:pullRequestId,title:title}' -o tsv
asdm-ado pipeline runs list --id 3 --top 5 --query '[].{id:id,result:result}' -o tsv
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

Details: [evidence and output](../../skills/azure-devops-skill/references/en-US/evidence-and-output.md).

## 7. The cloud and a server

The same commands work on Azure DevOps Services and on Azure DevOps Server. The skill applies the rules that are the same on both and handles their differences itself; these five are the ones you can see:

| Difference | Cloud | Server |
|---|---|---|
| Where the identity is read | A host of its own, derived from the organization address | The collection address |
| Work items | English type names; a work item can be destroyed for good (`workitem delete --destroy`) | Type names in the language of the server; no destruction for good, and the skill refuses |
| A new pipeline | The hosted queue usually needs no authorization | Must be authorized for its queue before its first run; `pipeline create` does it |
| Artifacts of a run | Pipeline artifacts and build artifacts | Build artifacts only |
| After a deletion | A deleted repository can stay in the list for a moment | Objects are gone from the list at once |

To see which one a command talked to: `asdm-ado whoami` names the target, and every write command prints `asdm-ado: target cloud` or `asdm-ado: target server` before it runs. The complete lists of the shared rules and the differences: [cloud and server](../../skills/azure-devops-skill/references/en-US/cloud-vs-server.md).

## 8. Common questions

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

Every message and what to do about it: [troubleshooting](../../skills/azure-devops-skill/references/en-US/troubleshooting.md).

## 9. Versions, updates, help and contributing

A version has the form `<major>.<minor>.<yyyymmdd>-<n>`, for example `0.1.20261216-1`: the date is the day of the release in the release time zone (`Asia/Shanghai`), and `n` counts the releases of that skill on that day. Each skill has its own version and its own tags, `azure-devops-skill/v<version>`; the npm package carries the version of the skill released with it.

To stay on one version, install by tag or by an exact npm version (section 2); `skills-lock.json` records the commit of what was installed. To move on:

```bash
npx skills update azure-devops-skill                 # a project installation; -g for a user installation
npm install --save-exact @asdm-ai/asdm-skills@<version> && npx skills sync
codebuddy plugin update asdm-skills@asdm-skills
claude plugin update asdm-skills@asdm-skills
```

After an update, `asdm-ado --version` tells what is installed. The changes of every version are in the changelog of the skill (`CHANGELOG.md` in its directory) and in the [release notes](https://github.com/asdm-ai/asdm-skills/releases).

Help and contributions:

- A problem or a question: the [issue templates](https://github.com/asdm-ai/asdm-skills/issues/new/choose) of the repository, naming the skill. Attach the output of `asdm-ado env` — it prints no value — and the error text, after checking them for anything private.
- A security problem: the [security policy](../../SECURITY.md), never a public issue.
- A contribution, or a new skill: the [contribution guide](../../CONTRIBUTING.md); every commit carries a sign-off.
