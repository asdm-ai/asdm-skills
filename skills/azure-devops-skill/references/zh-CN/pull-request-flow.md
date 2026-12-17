# 拉取请求流程

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/pull-request-flow.md) ｜ 中文

本页是一次经由拉取请求的改动通常的命令顺序，以及 skill 遵循的规则。

## 规则

- **默认只查询和等待。** skill 做的是列出、查看和等待。只有在明确给出 `--status completed` 时才完成拉取请求；用户没有要求合并就不要加这个参数。
- **写入前先说明目标。** 每条写命令都会在标准错误上打印目标、项目和当前登录的身份。用户没有明确要求改动时，先用 `--dry-run` 试一遍。
- **一个分支对应一次改动。** 为改动建一个分支，把文件推送到这个分支，再从它创建拉取请求。
- **不盲目重发。** 写命令以 `6` 退出时，先读取现状（见[故障处理](troubleshooting.md)）。

## 通常的顺序

1. 从默认分支建分支，并把文件推送上去：

   ```bash
   asdm-ado branch create --repo app --name feature/login-fix
   asdm-ado file push --repo app --branch feature/login-fix --message "Fix the login" --add src/login.js
   ```

2. 创建拉取请求。结果里有编号和网页地址：

   ```bash
   asdm-ado pr create --repo app --source feature/login-fix --target-branch main --title "Fix the login"
   ```

3. 等分支策略评估完成，再读评估结果：

   ```bash
   asdm-ado pr policy wait --id 123
   asdm-ado pr policy list --id 123
   ```

   生成验证策略会列出它触发的运行的 `buildId`；用 `asdm-ado pipeline runs show --id <buildId>`、`asdm-ado pipeline timeline` 和 `asdm-ado pipeline logs get --task <名称>` 查看失败原因。

4. 某条评估没有运行、或它的运行被取消时，重新运行它并再等一次：

   ```bash
   asdm-ado pr policy queue --id 123 --evaluation <evaluationId>
   ```

5. 需要时添加审阅人或投票。审阅人用显示名称或账号指定，skill 会替你找到对应的身份：

   ```bash
   asdm-ado pr reviewer add --id 123 --user "Ada Lovelace" --required
   asdm-ado pr vote --id 123 --vote approve
   ```

6. 只在收到要求时完成。完成是异步的，所以 `--wait` 会读取直到拉取请求变为已完成：

   ```bash
   asdm-ado pr update --id 123 --status completed --wait
   ```

   加上 `--delete-source-branch` 可以在合并时删除源分支。放弃一次改动用 `--status abandoned`。

## 只看不改

给出了 `--id` 时，`pr show` 与 `pr list` 不需要 `--repo`。`pr list` 可以用 `--status`、`--source` 和 `--target-branch` 筛选。`pr reviewer list` 显示投票，`pr thread list` 显示评论及其文件位置。
