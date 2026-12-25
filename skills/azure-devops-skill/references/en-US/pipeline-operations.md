# Pipeline operations / 流水线操作

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/pipeline-operations.md)

This page covers creating a pipeline, running it and reading what a run did. The commands are listed in [commands](commands.md).

## Creating a pipeline

A pipeline is a YAML file in a repository. Push the file first, then create the definition:

```bash
asdm-ado file push --repo app --branch main --message "Add pipeline" --add azure-pipelines.yml
asdm-ado pipeline create --name "App CI" --repo app --yaml-path /azure-pipelines.yml --queue "Azure Pipelines"
```

What `pipeline create` does, in this order:

1. creates the definition without a branch filter, so the `trigger` in the YAML applies — a branch filter on the definition would override it;
2. authorizes the pipeline for the agent queue (`--queue` is the name of a queue from `asdm-ado queue list`);
3. starts a first run on `--branch`, or on the default branch of the repository, unless `--skip-first-run` is given. A `--branch` given is the default branch of the definition as well.

`--folder` creates the definition in a folder other than the root. To change the default branch of a definition later, use `asdm-ado pipeline update --id <id> --branch <branch>`. `asdm-ado pipeline list` reports neither the YAML path nor the default branch — the listing API does not carry them; read one definition with `asdm-ado pipeline show --id <id>`.

On a server the second step is required before any run; a run queued before the authorization stays waiting and has to be triggered again. The skill authorizes on both targets, so you do not have to ask which one it is. `asdm-ado pipeline authorize --id <id> --queue <queue>` does the authorization on its own, and `asdm-ado pipeline resource list` shows what is authorized.

## Variables

- `asdm-ado pipeline variable set --id 1 --name BuildConfiguration --value release` sets an ordinary variable.
- `--secret` makes it a secret; the server hides the value from then on and the skill never prints it.
- `--allow-override` lets a run set the variable when it is queued.
- Pass a value that must not appear on the command line as `--value @env:NAME`.

## Running

```bash
asdm-ado pipeline run --name "App CI" --branch feature/x --parameter environment=production --variable replicas=2 --wait
```

- `--parameter` sets a template parameter; `--variable` sets a queue-time variable that is marked as overridable. Repeat either option for several values. A value may be `@env:NAME`.
- `--wait` reads until the run completes and exits with `1` unless it succeeded.
- `asdm-ado pipeline rerun --id 55` starts a new run on the branch and the commit of run 55. `asdm-ado pipeline cancel --id 55` cancels a run.

## Reading a run

| To see | Command |
|---|---|
| The runs of a pipeline, filtered by branch or commit | `asdm-ado pipeline runs list --id 1 --branch main --top 5` |
| One run with its result and web address | `asdm-ado pipeline runs show --id 55` |
| Every task with its stage, job, state and result | `asdm-ado pipeline timeline --id 55` |
| Every stage with its result, the skipped ones included | `asdm-ado pipeline timeline --id 55 --stages` |
| The log of one task | `asdm-ado pipeline logs get --id 55 --task Checkout` |
| The published artifacts | `asdm-ado pipeline artifacts --id 55` |
| An artifact on disk | `asdm-ado pipeline artifact download --id 55 --name drop --path ./drop` |
| The tests of the run | `asdm-ado pipeline test-summary --id 55` |

The download address of an artifact is often outside the organization; the credential is sent with the download only when the target itself serves the file.
