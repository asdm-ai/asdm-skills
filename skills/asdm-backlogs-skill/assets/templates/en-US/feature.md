---
schema: 1
kind: "feature"
code: "{{FT_CODE}}"
title: "{{TITLE}}"
status: "todo"
review: "draft"
depends_on: []
owner: "{{OWNER}}"
assignee: "{{ASSIGNEE}}"
deliverables: []
estimate_agent_hours: {{AGENT_HOURS}}
estimate_human_hours: {{HUMAN_HOURS}}
baseline:
  repo: "TODO"
  ref: "main"
branch: "TODO"
env:
  node: "22.13"
env_min:
  node: "22.13"
env_checked_on: "{{DATE}}"
test_data: temporary
production: none
---

# {{REQ_CODE}} Feature {{FT_NO}}: {{TITLE}}

> This overview states the preconditions, the rules of execution and the known pitfalls of the environment; the tasks are documents of their own in the directory of the feature (`{{REQ_CODE}}/{{FT_CODE}}/`), made with `task create`. Evidence lies under `{{FT_CODE}}/artifacts/TASK<n.n>/`.

## Preconditions

### Environment

| Aspect | Used in this round | State | Purpose |
|---|---|---|---|
| Code baseline | the `baseline` of the frontmatter | to check | |
| Working branch | the `branch` of the frontmatter | to create | |
| Runtime | the `env` of the frontmatter | to check | |
| Processes and ports | the `ports` of the frontmatter | — | |
| Artifacts | `FT<nn>/artifacts/` (`paths <code>` gives the path) | to create | evidence |
| External services | the `external` of the frontmatter | — | |

### Preconditions one by one

| Precondition | Criterion | State |
|---|---|---|

### Gates of the preconditions

| Category of step | Groups of preconditions it needs |
|---|---|

### Known pitfalls of the environment

## Outline of the design

## Tasks

### Rules of execution

1. Every step is carried out: run its verification and record what it actually output; tick it with `asdm-backlogs status <step> done` and add the recorded results under it — one on a line, in the form of a log.
2. The tasks are executed in the order of their numbers; the next task does not start before every step of the current one passed and is ticked.
3. Every step is accepted: it has a verification and an expected output; a step written anew uses the block form (the label on a line of its own) and may state assertions.
4. A status is changed by a command only: the status of a task is in the frontmatter of its own document and is changed with `asdm-backlogs status`, never by hand.
5. At the wrap-up of a task its deliverables are registered in its `deliverables` and it is stated in one sentence in `summary`; run `asdm-backlogs sync` after every task.

## Checklist of the end-to-end verification

| Scenario | Expected | Task |
|---|---|---|
| <scenario> | <expected> | <task code> |

## Risks and their mitigation

| Risk | Impact | Mitigation |
|---|---|---|
