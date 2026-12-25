# 证据与输出

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/evidence-and-output.md) ｜ 中文

命令把结果打印到标准输出，其余信息到标准错误。本页说明输出格式，以及把结果作为证据归档时要注意的事项。

## 格式

`--output` 或 `-o` 选择格式；`ADO_OUTPUT` 设定默认值。

| 格式 | 用途 |
|---|---|
| `json`（默认） | 带字段名的完整结果，有缩进。字段顺序固定，便于两个结果相互比较。 |
| `tsv` | 制表符分隔：一行一个值；或一行表头（第一个对象的键）加每个对象一行；列表投影（如 `[].[id,name]`）没有表头，每个子列表一行。适合脚本和保存少数几列。 |
| `table` | 对齐的表格，键是列名；列表投影（如 `[].[id,name]`）没有表头与分隔线，只有按列对齐的数据行。适合在终端里阅读。 |

## `--query`

`--query` 接受 JMESPath 表达式，写法与 `az` 的 `--query` 相同，现有文档里的表达式可以继续使用。结果先被筛选再格式化：

```bash
asdm-ado repo list --project app --query '[].name' -o tsv
asdm-ado pipeline runs list --id 3 --top 3 --query '[].{id:id,result:result}' -o tsv
asdm-ado policy list --project app --query 'length(@)' -o tsv
```

给表达式加引号，免得 shell 解释其中的方括号。

## 标准错误上的内容

- 写命令的横幅：`asdm-ado: target cloud, project app, user <名称>`。它告诉归档的读者结果是哪个目标、哪个身份产生的。
- 带 `--verbose` 时每个请求一行：方法、地址、状态和耗时。
- 错误及其处理提示。

`--dry-run` 把将要发送的每个请求以 JSON 形式打印到标准输出，一个也不发送。

## 退出码

`0` 成功 · `1` 操作失败 · `2` 参数错误 · `3` 缺少必需的环境变量 · `4` 认证或权限不足 · `5` 等待超时 · `6` 写请求遇到网络错误、结果未知。

归档结果时把退出码一并保存：

```bash
asdm-ado pr policy list --id 123 > policy.txt 2>&1; echo "exit=$?" >> policy.txt
```

## 归档证据

- 保存命令的标准输出与退出码；标准错误上的横幅写明目标与身份。
- 用 `--query` 和 `-o tsv` 把结果精简到要紧的几列。
- 等待的结果要与取数的时间一起保存；稍后再读状态可能已经不同。
- 绝不把个人访问令牌或机密变量写进命令行、日志或文件。用 `@env:` 读入的取值在 `--dry-run` 的输出里会被替换，机密也从不回显；见[安全](security.md)。
- `rest` 与策略命令的 JSON 输出是服务器的应答，字段顺序由服务器决定。
