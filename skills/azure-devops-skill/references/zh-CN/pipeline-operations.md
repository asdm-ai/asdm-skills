# 流水线操作

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/pipeline-operations.md) ｜ 中文

本页讲创建流水线、触发运行，以及读取一次运行做了什么。命令清单见[命令](commands.md)。

## 创建流水线

流水线是仓库里的一个 YAML 文件。先推送文件，再创建定义：

```bash
asdm-ado file push --repo app --branch main --message "Add pipeline" --add azure-pipelines.yml
asdm-ado pipeline create --name "App CI" --repo app --yaml-path /azure-pipelines.yml --queue "Azure Pipelines"
```

`pipeline create` 依次做三件事：

1. 创建定义，不设分支筛选，让 YAML 里的 `trigger` 生效——定义上的分支筛选会覆盖它；
2. 为流水线授权代理队列（`--queue` 是 `asdm-ado queue list` 列出的队列名称）；
3. 在 `--branch`（默认是仓库的默认分支）上启动首次运行，除非给出 `--skip-first-run`。给出的 `--branch` 同时成为定义的缺省分支。

`--folder` 把新定义建立在指定的目录里（默认是根目录）。定义建好之后要改缺省分支，用 `asdm-ado pipeline update --id <id> --branch <branch>`。`asdm-ado pipeline list` 不返回 YAML 文件路径与缺省分支——定义列表接口不提供它们，用 `asdm-ado pipeline show --id <id>` 读取单条定义。

在服务器上，第二步必须在任何运行之前完成；授权前排队的运行会一直等待，需要重新触发。skill 在两端都会授权，所以不必分辨是哪一个目标。`asdm-ado pipeline authorize --id <id> --queue <queue>` 可以单独授权，`asdm-ado pipeline resource list` 显示已授权的资源。

## 变量

- `asdm-ado pipeline variable set --id 1 --name BuildConfiguration --value release` 写入一个普通变量。
- `--secret` 把它设为机密；此后服务器会隐藏它的取值，skill 也从不打印它。
- `--allow-override` 允许运行在排队时设置这个变量。
- 不能出现在命令行上的取值写成 `--value @env:NAME` 传入。

## 触发

```bash
asdm-ado pipeline run --name "App CI" --branch feature/x --parameter environment=production --variable replicas=2 --wait
```

- `--parameter` 设模板参数；`--variable` 设排队时覆盖的变量，它须标记为可在排队时设置。两个参数都可以重复给出多个值，取值可以写成 `@env:NAME`。
- 带 `--wait` 时读取直到运行结束；运行不成功以 `1` 退出。
- `asdm-ado pipeline rerun --id 55` 按运行 55 的分支与提交触发一条新的运行。`asdm-ado pipeline cancel --id 55` 取消一次运行。

## 读取运行

| 要看的内容 | 命令 |
|---|---|
| 某条流水线的运行，按分支或提交筛选 | `asdm-ado pipeline runs list --id 1 --branch main --top 5` |
| 一次运行的结果与网页地址 | `asdm-ado pipeline runs show --id 55` |
| 每个任务所属的阶段、作业及其状态与结果 | `asdm-ado pipeline timeline --id 55` |
| 各个阶段及其结果，包括被跳过的阶段 | `asdm-ado pipeline timeline --id 55 --stages` |
| 某个任务的日志 | `asdm-ado pipeline logs get --id 55 --task Checkout` |
| 已发布的制品 | `asdm-ado pipeline artifacts --id 55` |
| 把制品下载到磁盘 | `asdm-ado pipeline artifact download --id 55 --name drop --path ./drop` |
| 这次运行的测试 | `asdm-ado pipeline test-summary --id 55` |

制品的下载地址常常不在组织之内；只有当文件由目标自己提供时，凭据才随下载请求发送。
