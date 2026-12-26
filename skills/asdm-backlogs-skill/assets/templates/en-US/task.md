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

#### What changes

**Files changed**:

**Files made**:

#### Deliverables

(Registered in the `deliverables` of the frontmatter at the wrap-up: each a `file` — a path relative to the directory of the requirement — and a one-line `summary`.)

#### Steps of execution and acceptance

- [ ] **STEP{{STEP_PREFIX}}.1** (static · <title of the step>): <what is to be done>.
  - verify:
      ```sh
      <the command or the check>
      ```
  - expect:
      - <what tells that the step passed>
  - assert:
      - <an assertion run after the verification; it holds when it returns 0>
  - record:
      - <date and time with its zone> · <agent, user or tool> · <conclusion> · <what was measured>
