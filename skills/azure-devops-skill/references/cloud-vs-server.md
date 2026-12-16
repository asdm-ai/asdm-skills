# Cloud and server / 云端与服务器

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English | [中文](zh-CN/cloud-vs-server.md)

The same commands work on Azure DevOps Services (the cloud) and on Azure DevOps Server. The skill follows the rules below, so that a command does not have to ask which one it talks to. You only need this page when a result surprises you.

## The same on both

These rules were measured on both products and behave the same way:

| Rule | What the skill does |
|---|---|
| API versions | `7.1` by default. Four APIs need another version: connection data (`5.1-preview.1`), policy evaluations (`7.1-preview.1`), pipeline resource authorization (`5.1-preview.1`) and the test summary (`7.1-preview`). A service connection is deleted with `5.0`; `7.1` answers `405`. |
| Reviewers | Adding, removing and voting use the identity's GUID, never another form of identifier. |
| Template parameters | Travel in `templateParameters`. |
| Queue-time variables | Travel in `parameters` as a JSON string; only a variable marked as overridable can be set this way. |
| Completing a pull request | Sends only `status` and `lastMergeSourceCommit`; the whole object or the target commit is refused. Completion is asynchronous, so `--wait` reads until the status has changed. |
| Updating a policy | The whole configuration is sent back; sending only the changed fields answers `405`. |
| Running a pipeline again | Re-queueing the old run is not supported; `pipeline rerun` starts a new run on the same branch and commit. |
| Listing pipelines | The list has no YAML path; `pipeline show` reads it from the definition. |
| Creating a pipeline | The definition gets no branch filter of its own, because such a filter overrides the triggers in the YAML. |
| Run numbers | The number of a run equals the number of its pipeline. |
| Work item types | Are read from the project and matched by name, so no language is assumed. |
| Secret variables | Are hidden by the server once they are saved. |
| Network errors | Read requests are retried; a write request that failed in the network is not sent again (exit code `6`). |

## What differs

| Difference | Cloud | Server | What the skill does |
|---|---|---|---|
| Where the identity is read | Under `vssps.dev.azure.com`, a host of its own. | Under the collection address. | The host is derived from the organization address; any other host is kept. |
| Work items | English type names; a work item can be destroyed for good. | Type names in the server's language (Chinese on some installations); no permanent destruction. | `workitem create` matches `Task` to `任务` through the reference name. `workitem delete --destroy` is refused with an explanation. |
| A new pipeline | The hosted queue usually needs no authorization. | The pipeline must be authorized for its queue before its first run; a run queued before that stays waiting and has to be triggered again. | `pipeline create` always authorizes the pipeline for the queue; `pipeline authorize` does it on its own. |

## How to see which one you are talking to

- `ado whoami` names the target and the identity.
- Every write command states `ado: target cloud` or `ado: target server` on stderr before it runs.
- `ADO_TARGET` and `--target` decide the target; [environment](environment.md) explains the order.
