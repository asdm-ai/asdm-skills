# Branch policies / 分支策略

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English | [中文](../zh-CN/branch-policies.md)

A branch policy is a rule for completing pull requests into a branch: a pipeline has to pass, a number of reviewers has to approve, and so on. This page shows how to create and keep them. The commands are listed in [commands](commands.md).

## Looking

- `ado policy list` lists the policies of the project. `--repo` and `--branch` keep the ones that apply to a branch, including those of the whole project; `--type` selects by name (`build`, `minimumReviewerCount`) or by ID.
- `ado policy show --id 11` shows one configuration with its settings.
- `ado policy types` lists what the server offers.

## Build validation

```bash
ado policy build create --repo app --branch main --pipeline 3
```

The pipeline can be named too (`--pipeline "App CI"`). A pull request into the branch then launches a run, and the pull request can be completed only when the run succeeds. Options:

- `--blocking false` makes the policy warn instead of block;
- `--valid-duration 720` keeps a passing run valid for that many minutes;
- `--filename-pattern 'src/*'` limits the policy to paths that match; repeat the option for several patterns;
- `--enabled false` creates the policy switched off.

## Minimum number of reviewers

```bash
ado policy reviewers create --repo app --branch main --count 2 --submitter-can-vote
```

`--count` is the number of approvals; `--submitter-can-vote` lets the author count as a reviewer.

## Changing a policy

The server insists on the whole configuration, so `policy update` reads it, changes it and sends it back:

```bash
ado policy update --id 11 --enabled false      # switch off
ado policy update --id 11 --blocking false     # warn instead of block
ado policy update --id 11 --settings-file settings.json
```

The settings file is a JSON object whose keys replace the ones of the policy; the other settings stay.

## Any other type

`ado policy types` names the types your server offers beyond the two above. Create one from a JSON file that states the type, whether it blocks and is enabled, and the settings of that type:

```json
{
  "type": "commentRequirements",
  "isBlocking": true,
  "isEnabled": true,
  "settings": { "message": "Keep comments polite", "scope": [{ "refName": "refs/heads/main", "matchKind": "Exact" }] }
}
```

```bash
ado policy create --config-file policy.json
```

## Removing

`ado policy delete --id 11` removes a policy. Run write commands with `--dry-run` first when you are not sure what they will send.
