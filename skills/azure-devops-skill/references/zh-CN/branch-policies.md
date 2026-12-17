# 分支策略

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/branch-policies.md) ｜ 中文

分支策略是对合并到某个分支的拉取请求的规则：流水线必须通过、若干审阅人必须批准等等。本页说明如何创建和维护它们。命令清单见[命令](commands.md)。

## 查看

- `asdm-ado policy list` 列出项目的策略。`--repo` 与 `--branch` 保留作用于某个分支的策略，包括整个项目的策略；`--type` 按名称（`build`、`minimumReviewerCount`）或 ID 筛选。
- `asdm-ado policy show --id 11` 查看一条配置及其设置。
- `asdm-ado policy types` 列出服务器提供的类型。

## 生成验证策略

```bash
asdm-ado policy build create --repo app --branch main --pipeline 3
```

`--pipeline` 也可以写流水线名称（`--pipeline "App CI"`）。此后合并到该分支的拉取请求会触发一次运行，运行成功后才能完成拉取请求。参数：

- `--blocking false` 让策略只警告、不阻止；
- `--valid-duration 720` 让通过的运行在这么多分钟内有效；
- `--filename-pattern 'src/*'` 把策略限定在匹配的路径上，可以重复给出多个模式；
- `--enabled false` 创建时就处于停用状态。

## 最少审阅人数

```bash
asdm-ado policy reviewers create --repo app --branch main --count 2 --submitter-can-vote
```

`--count` 是需要批准的人数；`--submitter-can-vote` 允许作者算作审阅人。

## 修改策略

服务器要求发回整份配置，所以 `policy update` 会先读取、修改、再整体发回：

```bash
asdm-ado policy update --id 11 --enabled false      # 停用
asdm-ado policy update --id 11 --blocking false     # 只警告、不阻止
asdm-ado policy update --id 11 --settings-file settings.json
```

设置文件是一个 JSON 对象，其中的键替换策略里的同名设置，其余设置保持不变。

## 其他类型

`asdm-ado policy types` 列出你的服务器在上面两种之外提供的类型。用一个 JSON 文件创建，文件里写明类型、是否阻止、是否启用以及该类型的设置：

```json
{
  "type": "commentRequirements",
  "isBlocking": true,
  "isEnabled": true,
  "settings": { "message": "Keep comments polite", "scope": [{ "refName": "refs/heads/main", "matchKind": "Exact" }] }
}
```

```bash
asdm-ado policy create --config-file policy.json
```

## 删除

`asdm-ado policy delete --id 11` 删除一条策略。拿不准写命令会发送什么时，先用 `--dry-run` 运行一遍。
