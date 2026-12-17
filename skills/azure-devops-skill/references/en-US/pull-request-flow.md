# Pull request flow / 拉取请求流程

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/pull-request-flow.md)

This page is the usual order of commands for a change that goes through a pull request, and the rules the skill follows.

## Rules

- **Query and wait by default.** The skill lists, shows and waits. It completes a pull request only when `--status completed` is stated; never add that option unless the user asked for the merge.
- **Show the target before writing.** Each write command prints the target, the project and the signed-in identity on stderr. Run it with `--dry-run` first when the user has not been explicit about the change.
- **A branch belongs to one change.** Create a branch for the change, push to it, and open the pull request from it.
- **Do not retry blindly.** When a write command exits with `6`, read the current state first (see [troubleshooting](troubleshooting.md)).

## The usual order

1. Create a branch from the default branch and push the files to it:

   ```bash
   asdm-ado branch create --repo app --name feature/login-fix
   asdm-ado file push --repo app --branch feature/login-fix --message "Fix the login" --add src/login.js
   ```

2. Open the pull request. The result carries the ID and the web address:

   ```bash
   asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"
   ```

3. Wait for the branch policies to be evaluated, then read what they decided:

   ```bash
   asdm-ado pr policy wait --id 123
   asdm-ado pr policy list --id 123
   ```

   A build validation lists the `buildId` of the run it launched; `asdm-ado pipeline runs show --id <buildId>`, `asdm-ado pipeline timeline` and `asdm-ado pipeline logs get --task <name>` show what failed.

4. When an evaluation did not run or its run was cancelled, run it again and wait once more:

   ```bash
   asdm-ado pr policy queue --id 123 --evaluation <evaluationId>
   ```

5. Add reviewers or vote when asked for. A reviewer is named by display name or account; the skill resolves the identity for you:

   ```bash
   asdm-ado pr reviewer add --id 123 --user "Ada Lovelace" --required
   asdm-ado pr vote --id 123 --vote approve
   ```

6. Complete only on request. Completion is asynchronous, so `--wait` reads until the pull request is completed:

   ```bash
   asdm-ado pr update --id 123 --status completed --wait
   ```

   Add `--delete-source-branch` to remove the branch with the merge. To give up a change, use `--status abandoned`.

## Looking without changing

`pr show` and `pr list` need no `--repo` when `--id` is given. `pr list` takes `--status`, `--source` and `--target-branch`. `pr reviewer list` shows the votes and `pr thread list` the comments with their file positions.
