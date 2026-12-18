# {{REQ_CODE}} Feature {{FT_NO}}: {{TITLE}}

> **Status: ⏳ Not started**

> **Depends on**: (the features or the external conditions this feature depends on; write "none".)
> **Branch and archive**: (the working branch; the evidence goes to `artifacts/{{FT_CODE}}/`.)

---

## Preconditions

### Environment

| Aspect | Used in this round | State | Purpose |
|---|---|---|---|
| Code baseline | | ⬜ To be checked | |
| Working branch | | ⬜ To be created | |
| Runtime | | ⬜ To be checked | |
| Processes and ports | | — | |
| Artifact directory | `$ARCHIVE` = `.asdm/workspace/backlogs/{{REQ_CODE}}/artifacts/{{FT_CODE}}` | ⬜ To be created | The evidence |
| External dependencies | | — | |

### Precondition checklist

| Precondition | Criterion | Current state |
|---|---|---|

### Gates

| Kind of step | Preconditions needed |
|---|---|

### Known pitfalls

## Background

## Design

## Tasks

### Rules (global)

1. Steps are mandatory — run them and record the actual output; tick a step once it has passed and add the recorded results below it.
2. Tasks run in the order of their numbers; the next task does not start before every step of the current one has passed and is ticked.
3. Every step is followed by an executable verification action and its expected output.
4. Status: the status line of a task reads `⬜ Not started` until it runs and `✅ Done` once every step has passed; the status line below the title of the feature changes only after the feature is closed.
5. Run `asdm-backlogs sync` after each task; the progress summary of the Plan follows.

Values for the start of every step:

```sh
ROOT=<the root of the workspace>; cd "$ROOT"; R=.asdm/workspace/backlogs/{{REQ_CODE}}; ARCHIVE="$R/artifacts/{{FT_CODE}}"
```

### TASK{{FT_NO}}.1: <Title of the task>

**Status: ⬜ Not started**

> <One sentence on what the task is for.>

#### Changes

**New files**:

**Changed files**:

#### Deliverables

#### Steps

- [ ] **STEP{{FT_NO}}.1.1** (static · <Title of the step>): <What is to be done.>
  - Verification: <An executable command or check>
  - Expected output: <A result that can be judged>
- [ ] **STEP{{FT_NO}}.1.2** (UI · exempt): This task has no user interface; its interface is carried by <feature document and step>.
  - Verification: `grep -c -E '^### TASK<n\.n>:' "$ROOT/$R/<feature document>"`
  - Expected output: `1`

## End-to-end checklist

| Scenario | Expected | Task |
|---|---|---|
| <Scenario> | <Expected> | TASK{{FT_NO}}.1 |

## Risks

| Risk | Impact | Mitigation |
|---|---|---|

## Estimates

| Task | Estimate |
|---|---|
| TASK{{FT_NO}}.1 <Title of the task> | <Estimate> |
