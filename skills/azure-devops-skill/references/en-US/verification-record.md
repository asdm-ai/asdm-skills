# Verification record / 验证记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/verification-record.md)

The commands were run against real targets on **2026-12-16**: one sandbox project on Azure DevOps Services (the cloud) and one on Azure DevOps Server. The optional sandbox matrix (`tests/integration/sandbox-matrix.mjs`) passed every operation on each target, and afterwards both projects held the same objects as before.

| Target | Operations passed | Cleanup |
|---|---|---|
| Azure DevOps Services (the cloud) | 16/16 | cleanup ok |
| Azure DevOps Server | 16/16 | cleanup ok |

**2026-12-25** A fix to the pipeline commands was verified on one project of Azure DevOps Services (the cloud): the counts of `pipeline test-summary` match the Tests tab of the run; `pipeline runs list --top` returns no more runs than stated; a list projection with `-o tsv` or `-o table` has no header; `pipeline timeline` names the stage and the job of every task, and `--stages` lists the stages that were skipped. The changes to the definition commands were verified on one temporary definition only: created with `--branch` and `--folder`, read, changed with `--branch`, read again and deleted; the IDs and revisions of every other definition of the project were the same before and after.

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
- `pipeline list` reports neither the YAML path nor the default branch: the listing API does not carry them. Read one definition with `pipeline show --id` to see both.
- The shape in which a server answers `pipeline test-summary` was not verified against a run that had test results; both shapes, the flat counts and the counts by outcome, are covered by the automated tests.

See [cloud and server](cloud-vs-server.md) for the rules behind these limits.
