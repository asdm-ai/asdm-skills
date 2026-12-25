# 验证记录

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/verification-record.md) ｜ 中文

**2026-12-16** 在真实目标上运行了各条命令：Azure DevOps Services（云端）上的一个沙箱项目，以及 Azure DevOps Server 上的一个沙箱项目。可选的实测脚本（`tests/integration/sandbox-matrix.mjs`）在每个目标上的操作全部通过，实测之后两个项目里的对象与实测之前相同。

| 目标 | 通过的操作 | 清理 |
|---|---|---|
| Azure DevOps Services（云端） | 16/16 | cleanup ok |
| Azure DevOps Server | 16/16 | cleanup ok |

**2026-12-25** 在 Azure DevOps Services（云端）的一个项目上复核了流水线命令的一次修复：`pipeline test-summary` 的各项数目与这次运行的 Tests 页一致；`pipeline runs list --top` 返回的运行数不超过给出的数目；`-o tsv` 与 `-o table` 下的列表投影没有表头；`pipeline timeline` 为每个任务标出所属的阶段与作业，`--stages` 列出了被跳过的阶段。定义命令的改动只在一条临时定义上核对：带 `--branch` 与 `--folder` 建立、读取、用 `--branch` 修改缺省分支、再读取，随后删除；建立前后项目里其余定义的编号与修订号相同。

## 实测脚本在每个目标上做了什么

依次是：

1. 记录项目里的仓库、流水线、策略与服务连接的数量。
2. 创建仓库并推送流水线文件。
3. 创建分支。
4. 创建流水线并为队列授权。
5. 在流水线上设置变量，其中一个是机密。
6. 带着模板参数与排队时覆盖的变量触发一次运行，并等待它结束。
7. 读取这次运行的时间线、日志、制品与测试汇总。
8. 创建拉取请求。
9. 创建生成验证策略并等待评估。
10. 完成拉取请求的合并。
11. 再触发一次运行并取消它。
12. 按原来的分支与提交重新触发一次运行。
13. 创建、修改并删除工作项。
14. 创建并删除服务连接。
15. 删除自己创建的全部对象。
16. 核对各类对象的数量与开始时相同。

## 已知的限制

- 服务器不支持永久销毁工作项；`workitem delete --destroy` 在服务器上会被拒绝并给出说明。
- 在服务器上，新流水线首次运行前必须先为队列授权；`pipeline create` 会完成授权。
- 服务器上没有流水线制品。需要在两端运行的流水线应发布生成工件。

- `pipeline list` 不返回 YAML 文件路径与缺省分支：定义列表接口不提供它们。要看这两项，用 `pipeline show --id` 读取单条定义。
- `pipeline test-summary` 在服务器上的返回形状没有用带测试结果的运行核对过；平面字段与按结果分组两种形状都由自动化测试覆盖。

这些限制背后的规则见[云端与服务器](cloud-vs-server.md)。
