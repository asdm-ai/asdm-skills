# Verification record / 验证记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/verification-record.md)

The commands were run against real targets on **2026-12-16**: one sandbox project on Azure DevOps Services (the cloud) and one on Azure DevOps Server. The optional sandbox matrix (`tests/integration/sandbox-matrix.mjs`) passed every operation on each target, and afterwards both projects held the same objects as before.

| Target | Operations passed | Cleanup |
|---|---|---|
| Azure DevOps Services (the cloud) | 16/16 | cleanup ok |
| Azure DevOps Server | 16/16 | cleanup ok |

## What the matrix did on each target

In this order:

1. Recorded how many repositories, pipelines, policies and service connections the project holds.
2. Created a repository and pushed the file of a pipeline.
3. Created a branch.
4. Created a pipeline and authorized it for its queue.
5. Set variables on the pipeline, one of them a secret.
6. Started a run with a template parameter and a queue-time variable, and waited for it.
7. Read the timeline, a log, an artifact and the test summary of the run.
8. Created a pull request.
9. Created a build validation policy and waited for its evaluation.
10. Completed the merge of the pull request.
11. Started another run and cancelled it.
12. Started a run again from the same branch and commit.
13. Created, updated and deleted a work item.
14. Created and deleted a service connection.
15. Removed every object it had created.
16. Checked that the counts were the same as at the start.

## Known limits

- A server does not destroy a work item for good; `workitem delete --destroy` is refused there with an explanation.
- On a server, a new pipeline must be authorized for its queue before its first run; `pipeline create` authorizes it.
- A server has no pipeline artifacts. A pipeline that must run on both targets publishes a build artifact.

See [cloud and server](cloud-vs-server.md) for the rules behind these limits.
