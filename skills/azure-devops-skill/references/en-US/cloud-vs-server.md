# Cloud and server / 云端与服务器

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/cloud-vs-server.md)

The same commands work on Azure DevOps Services (the cloud) and on Azure DevOps Server. The skill follows the rules below, so that a command does not have to ask which one it talks to. You only need this page when a result surprises you.

## The same on both

These rules were measured on both products and behave the same way:

| Rule | What the skill does |
|---|---|
| API versions | `7.1` by default. Four APIs need another version: connection data (`5.1-preview.1`), policy evaluations (`7.1-preview.1`), pipeline resource authorization (`5.1-preview.1`) and the test summary (`7.1-preview`). A service connection is deleted with `5.0`; `7.1` answers `405`. |
| Reviewers | Adding, removing and voting use the identity's GUID, never another form of identifier. |
| Starting a run | Runs start through the pipelines API. Template parameters travel in `templateParameters` and queue-time variables in `variables`; only a variable marked as overridable can be set at queue time. |
| Listing pipelines | The list carries neither the YAML path nor the repository; `pipeline show` reads them from the definition. |
| Creating a pipeline | The definition gets no branch filter of its own, because such a filter overrides the triggers in the YAML. The queue goes into the definition by its ID. |
| Agent queues | Queues exist below a project only; the organization-level address answers `400`. |
| Pipeline resources | A resource of a pipeline is asked for by its kind (`queue`, `endpoint`, `variablegroup`); the pipeline is named by its ID. |
| Branches | `branch create` and `branch delete` send the list of reference updates as the body of the request itself. |
| Repositories | A repository is deleted by its ID; given by its name, the API answers `400`. |
| Policy evaluations | Are listed below the project and named by the project ID and the pull request ID. An evaluation is run again by updating it. |
| Policies added to an open pull request | Are evaluated on the next change of its source branch. |
| Build validation settings | The file name patterns are a list of paths. |
| Work item types | Are read from the project and matched by name, so no language is assumed. |
| Work items | Are created below the project; the type follows the dollar sign of the address directly. |
| Service connections | Need an authorization with at least one parameter; a connection without authentication gets an inert one. |
| Artifacts | A zip is asked for by the name of the artifact. The credential follows a download only to the target and to the other hosts of the service. |
| Completing a pull request | Sends only `status` and `lastMergeSourceCommit`; the whole object or the target commit is refused. Completion is asynchronous, so `--wait` reads until the status has changed. |
| Updating a policy | The whole configuration is sent back. |
| Running a pipeline again | Re-queueing the old run is not supported; `pipeline rerun` starts a new run on the same branch and commit. |
| Secret variables | Are hidden by the server once they are saved. |
| Network errors | Read requests are retried; a write request that failed in the network is not sent again (exit code `6`). |

## What differs

| Difference | Cloud | Server | What the skill does |
|---|---|---|---|
| Where the identity is read | Under `vssps.dev.azure.com`, a host of its own. | Under the collection address. | The host is derived from the organization address; any other host is kept. |
| Work items | English type names; a work item can be destroyed for good. | Type names in the server's language (Chinese on some installations); no permanent destruction. | `workitem create` matches `Task` to `任务` through the reference name. `workitem delete --destroy` is refused with an explanation. |
| A new pipeline | The hosted queue usually needs no authorization. | The pipeline must be authorized for its queue before its first run; a run queued before that stays waiting and has to be triggered again. | `pipeline create` always authorizes the pipeline for the queue; `pipeline authorize` does it on its own. |
| Artifacts of a run | Pipeline artifacts (`publish` in the YAML) and build artifacts. | Build artifacts only: the pipeline artifact task is not available on a server. | `pipeline artifact download` reads both. A pipeline that must run on both targets publishes a build artifact. |
| After a deletion | A deleted repository can stay in the list for a moment. | Objects are gone from the list at once. | `sandbox-matrix` reads the counts again for a short while before reporting an object as left behind. |

## How to see which one you are talking to

- `asdm-ado whoami` names the target and the identity.
- Every write command states `asdm-ado: target cloud` or `asdm-ado: target server` on stderr before it runs.
- `ADO_TARGET` and `--target` decide the target; [environment](environment.md) explains the order.
