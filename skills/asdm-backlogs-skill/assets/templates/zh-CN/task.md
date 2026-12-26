---
schema: 1
kind: "task"
code: "{{TASK_CODE}}"
title: "{{TITLE}}"
status: "todo"
review: "draft"
feature: "{{FT_CODE}}"
depends_on: []
owner: "{{OWNER}}"
assignee: "{{ASSIGNEE}}"
deliverables: []
estimate_agent_hours: {{AGENT_HOURS}}
estimate_human_hours: {{HUMAN_HOURS}}
---

# {{TASK_CODE}}: {{TITLE}}

#### 改动详情

**修改文件**：

**新建文件**：

#### 交付物

（收尾时登记进 frontmatter 的 `deliverables`：每一项是 `file`——相对于需求目录的路径——和一句话的 `summary`。）

#### 执行和验收步骤

- [ ] **STEP{{STEP_PREFIX}}.1**（static · <步骤标题>）：<要做的事>。
  - verify:
      ```sh
      <可执行的命令或检查>
      ```
  - expect:
      - <可判定的结果>
  - assert:
      - <在验证动作之后运行的断言，返回 0 即成立>
  - record:
      - <带时区的日期时间> · <agent、user 或 tool> · <结论> · <实测的结果>
