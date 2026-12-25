# Commands / 命令

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/commands.md)

Every command is run as `asdm-ado <group> <command> [options]`. This page lists every command with its options. [Environment and targets](environment.md) explains how the target and the project are chosen; [evidence and output](evidence-and-output.md) explains the output formats and `--query`.

## Options every command accepts

| Option | Meaning |
|---|---|
| `--target cloud\|server` | The target of this invocation, instead of `ADO_TARGET`. |
| `--project NAME` | The project of this invocation, instead of the default project of the target. |
| `--output json\|tsv\|table`, `-o` | The output format. Default: JSON. |
| `--query JMESPATH` | Filters and reshapes the result before it is printed; the syntax is the one of `az`. |
| `--verbose` | Logs every request on stderr with its method, address and duration. |
| `--dry-run` | Write commands only: prints each request that would be sent and sends none. Reads needed to build the request are still sent. |
| `--env-file PATH` | Loads the variables from this file instead of the workspace `.env` and `.env.local`. |
| `--help`, `-h` | Shows the options of the command; needs no target. |

Commands that create or change nothing can be run freely. A command that writes states its target, project and identity on stderr before it runs, whatever the output format.

## Identity and configuration

| Command | Options | What it does |
|---|---|---|
| `env` | — | Lists every variable with its source layer; never prints a value other than a built-in default. |
| `whoami` | — | Shows the identity the credentials belong to. |
| `doctor` | `--probe`, `--repo NAME`, `--branch NAME` | Checks connectivity, identity, access to the project and whether `.env` files are ignored by git. With `--probe` it creates and deletes a branch in `--repo` (from `--branch`, default `main`) to show whether the credentials may write. Exits with the code of the first failed check. |

## Any API

| Command | Options | What it does |
|---|---|---|
| `rest METHOD PATH` | `--body JSON\|@file`, `--api-version VERSION` | Calls any REST API. `METHOD` is `GET`, `POST`, `PATCH`, `PUT` or `DELETE`; `PATH` starts with `/` and is relative to the organization or collection address. The default version is `7.1`. |

## Projects

| Command | Options | What it does |
|---|---|---|
| `project list` | — | Lists the projects. |
| `project show` | `--id ID` or `--name NAME` | Shows one project. |

## Repositories, branches and files

| Command | Options | What it does |
|---|---|---|
| `repo list` | — | Lists the repositories of the project. |
| `repo show` | `--repo NAME` | Shows one repository. |
| `repo create` | `--name NAME` | Creates an empty repository. |
| `repo delete` | `--repo NAME` | Deletes a repository with its history. Cannot be undone. |
| `branch list` | `--repo NAME` | Lists the branches with the commit each one points to. |
| `branch create` | `--repo NAME`, `--name NAME`, `--from BRANCH` | Creates a branch at the tip of another one; by default the default branch of the repository. |
| `branch delete` | `--repo NAME`, `--name NAME` | Deletes a branch. |
| `file push` | `--repo NAME`, `--branch BRANCH`, `--message TEXT`, `--add PATH` (repeat), `--edit PATH` (repeat) | Commits local files to a branch in one push. The path of a file in the repository is its path below the working directory. `--add` creates or replaces a file, `--edit` changes a file that exists on the branch. The branch is created when it does not exist. |
| `item get` | `--repo NAME`, `--path PATH`, `--branch BRANCH`, `--out FILE` | Reads a file; the content goes to stdout or to `--out`. |
| `commit list` | `--repo NAME`, `--branch BRANCH`, `--top N` | Lists the commits of a branch, newest first. |

## Pull requests

The pull request commands that take only `--id` find the repository of the pull request themselves; pass `--repo` to spare that request.

| Command | Options | What it does |
|---|---|---|
| `pr create` | `--repo NAME`, `--source BRANCH`, `--target-branch BRANCH`, `--title TEXT`, `--description TEXT` | Opens a pull request and reports its ID and web address. |
| `pr show` | `--id ID`, `--repo NAME` | Shows one pull request. |
| `pr list` | `--repo NAME`, `--status active\|all\|completed\|abandoned`, `--source BRANCH`, `--target-branch BRANCH` | Lists pull requests. |
| `pr update` | `--id ID`, `--repo NAME`, `--title TEXT`, `--description TEXT`, `--status active\|abandoned\|completed`, `--delete-source-branch`, `--wait` | Changes the title or the description, abandons, or completes a pull request. Completing merges it; it happens only when `--status completed` is stated. `--wait` reads until the pull request has reached the status. |
| `pr policy list` | `--id ID`, `--repo NAME` | Lists the policy evaluations with their status and the run each one launched. |
| `pr policy queue` | `--id ID`, `--evaluation ID`, `--repo NAME` | Runs one policy evaluation again. |
| `pr policy wait` | `--id ID`, `--repo NAME`, `--timeout SECONDS` | Waits until every evaluation has a result. Exit code `0` when all are approved, `1` when one is not, `5` on timeout. |
| `pr reviewer add` | `--id ID`, `--user NAME`, `--required`, `--repo NAME` | Adds a reviewer by display name or account. |
| `pr reviewer remove` | `--id ID`, `--user NAME`, `--repo NAME` | Removes a reviewer. |
| `pr reviewer list` | `--id ID`, `--repo NAME` | Lists the reviewers with their votes. |
| `pr vote` | `--id ID`, `--vote approve\|approve-with-suggestions\|wait-for-author\|reject\|reset`, `--user NAME`, `--repo NAME` | Votes as the signed-in identity, or as `--user`. |
| `pr thread list` | `--id ID`, `--repo NAME` | Lists the comment threads with their file positions. |

## Branch policies

| Command | Options | What it does |
|---|---|---|
| `policy list` | `--repo NAME`, `--branch BRANCH`, `--type NAME\|ID` | Lists the policies of the project; the options keep the ones that apply to a repository, a branch or a type (`build`, `minimumReviewerCount` or an ID). |
| `policy show` | `--id ID` | Shows one policy configuration. |
| `policy types` | — | Lists the policy types the server offers. |
| `policy build create` | `--repo NAME`, `--branch BRANCH`, `--pipeline ID\|NAME`, `--blocking true\|false`, `--enabled true\|false`, `--valid-duration MINUTES`, `--filename-pattern PATTERN` (repeat) | Adds build validation: the pipeline has to pass before the pull request can be completed. |
| `policy reviewers create` | `--repo NAME`, `--branch BRANCH`, `--count N`, `--submitter-can-vote`, `--blocking`, `--enabled` | Requires a number of reviewers. |
| `policy update` | `--id ID`, `--enabled true\|false`, `--blocking true\|false`, `--settings-file FILE` | Enables, disables, blocks or unblocks a policy, or merges settings from a JSON file into it. |
| `policy delete` | `--id ID` | Deletes a policy configuration. |
| `policy create` | `--config-file FILE` | Creates a policy of any type from a JSON object: `{ "type": "build", "isBlocking": true, "isEnabled": true, "settings": { ... } }`. |

## Pipelines and runs

| Command | Options | What it does |
|---|---|---|
| `pipeline list` | `--repo NAME` | Lists the pipelines of the project, or of one repository. The listing API carries neither the YAML path nor the default branch: read them with `pipeline show`. |
| `pipeline show` | `--id ID` or `--name NAME` | Shows one pipeline with the path of its YAML file, its default branch and its queue. |
| `pipeline create` | `--name NAME`, `--repo NAME`, `--yaml-path PATH`, `--queue NAME`, `--branch BRANCH`, `--folder PATH`, `--skip-first-run` | Creates a YAML pipeline, authorizes it for its agent queue and starts a first run on `--branch` unless `--skip-first-run` is given. A `--branch` given is the default branch of the definition as well; `--queue` is the name of a queue from `queue list`. |
| `pipeline update` | `--id ID`, `--name NAME`, `--yaml-path PATH`, `--queue NAME`, `--folder PATH`, `--branch BRANCH` | Changes the name, the YAML file, the queue, the folder or the default branch of a pipeline. |
| `pipeline delete` | `--id ID` | Deletes a pipeline with its run history. |
| `pipeline authorize` | `--id ID`, `--queue NAME` | Authorizes a pipeline for an agent queue. |
| `pipeline resource list` | `--id ID` | Lists the resources a pipeline may use. |
| `pipeline variable list` | `--id ID` | Lists the variables of a pipeline; the values of secrets are hidden by the server. |
| `pipeline variable set` | `--id ID`, `--name NAME`, `--value VALUE\|@env:NAME`, `--secret`, `--allow-override` | Sets a variable. The value of a secret is never printed back. |
| `pipeline variable delete` | `--id ID`, `--name NAME` | Deletes a variable. |
| `pipeline run` | `--id ID` or `--name NAME`, `--branch BRANCH`, `--commit SHA`, `--parameter NAME=VALUE` (repeat), `--variable NAME=VALUE` (repeat), `--wait` | Starts a run and reports its ID and web address. `--parameter` sets a template parameter, `--variable` a queue-time variable (which must be marked as overridable). `--wait` exits with `1` unless the run succeeds. |
| `pipeline runs list` | `--id ID`, `--branch BRANCH`, `--commit SHA`, `--status STATUS`, `--result RESULT`, `--top N`, `--order ORDER` | Lists runs, newest first; `--top N` is the maximum number returned. |
| `pipeline runs show` | `--id ID` | Shows one run. |
| `pipeline wait` | `--id ID`, `--timeout SECONDS` | Waits until a run completes. Exit code `1` when it did not succeed, `5` on timeout. |
| `pipeline cancel` | `--id ID`, `--wait` | Cancels a run. |
| `pipeline rerun` | `--id ID`, `--wait` | Starts a new run of the same pipeline on the branch and the commit of an earlier one. |
| `pipeline timeline` | `--id ID`, `--task NAME`, `--stages` | Lists the tasks of a run with their stage, job, state and result; `--stages` lists the stages only. |
| `pipeline logs list` | `--id ID` | Lists the logs of a run. |
| `pipeline logs get` | `--id ID`, `--log NUMBER` or `--task NAME`, `--out FILE` | Reads one log; the text goes to stdout or to `--out`. |
| `pipeline artifacts` | `--id ID`, `--name NAME` | Lists the published artifacts. |
| `pipeline artifact download` | `--id ID`, `--name NAME`, `--path DIRECTORY` | Downloads an artifact and extracts it into a directory. |
| `pipeline test-summary` | `--id ID` | Summarizes the tests of a run: the total and the counts of passed, failed, aborted, skipped and other outcomes. |

## Agent pools

Agent pools and queues belong to the organization or collection, not to a project.

| Command | Options | What it does |
|---|---|---|
| `pool list` | — | Lists the agent pools. |
| `pool show` | `--id ID` or `--name NAME` | Shows one pool. |
| `pool create` | `--name NAME`, `--auto-provision`, `--auto-update` | Creates an agent pool. |
| `pool delete` | `--id ID` or `--name NAME` | Deletes an agent pool. |
| `agent list` | `--pool NAME\|ID` | Lists the agents of a pool with their operating system. |
| `queue list` | — | Lists the agent queues of the project with the pool each one uses. The queues exist below a project only. |

## Work items

| Command | Options | What it does |
|---|---|---|
| `workitem types` | — | Lists the work item types of the project. |
| `workitem show` | `--id ID` | Shows a work item with every field. |
| `workitem create` | `--type TYPE`, `--title TEXT`, `--field NAME=VALUE` (repeat) | Creates a work item. The type is matched against the types of the project by name, reference name or the last part of the reference name, so `Task` also finds `任务`. |
| `workitem update` | `--id ID`, `--title TEXT`, `--field NAME=VALUE` (repeat) | Changes a work item. |
| `workitem delete` | `--id ID`, `--destroy` | Deletes a work item to the recycle bin; `--destroy` removes it for good and exists on the cloud only. |
| `boards query` | `--wiql QUERY` or `--query-file FILE`, `--top N` | Runs a WIQL query and lists the work items it returns. |

## Service connections

| Command | Options | What it does |
|---|---|---|
| `endpoint list` | `--type TYPE` | Lists the service connections of the project. Authorization data and secrets are never reported. |
| `endpoint show` | `--id ID` | Shows one service connection. |
| `endpoint create` | `--name NAME`, `--type TYPE`, `--url URL`, `--auth-scheme SCHEME`, `--param NAME=VALUE` (repeat), `--secret-param NAME=VALUE\|NAME=@env:NAME` (repeat), `--data NAME=VALUE` (repeat) | Creates a service connection in the project. |
| `endpoint delete` | `--id ID` | Deletes a service connection. |

## Exit codes

`0` success · `1` the operation failed · `2` invalid arguments · `3` a required environment variable is missing · `4` authentication or permission failed · `5` a wait timed out · `6` a write request hit a network error and its outcome is unknown.
