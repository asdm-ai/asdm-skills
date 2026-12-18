# {{REQ_CODE}} Plan: {{TITLE}}

> **Status: ⏳ Not started**

> **Date of design**: {{DATE}}.
> **Codes**: the requirement is `{{REQ_CODE}}`, a feature is `FTnn`, a task `TASKn.n` and a step `STEPn.n.m`, none with a hyphen. Codes are allocated by `asdm-backlogs` or read from the document that holds them; they are never typed by hand.

---

## How to continue

1. In the progress summary, find the first task that is not done, open its feature document and continue with the steps of that task.
2. After each task: tick its steps, add the recorded results below them and update the status line of the task in the feature document, then run `asdm-backlogs sync` — the progress summary follows the status in the feature documents.

## References

| Document | Purpose |
|---|---|
| [{{REQ_CODE}}-Solution-{{SLUG}}.md](./{{REQ_CODE}}-Solution-{{SLUG}}.md) | The solution |
| [review-log.md](./review-log.md) | The review log |

## Background

## Goals

## Overall arrangement

(How the work splits into features, in which order they are carried out and which points wait for the user.)

## Progress summary

<!-- backlogs:progress:start -->
| Feature | Task | Status | Deliverable |
|---|---|---|---|
<!-- backlogs:progress:end -->

## Archiving

`$ARCHIVE` = `.asdm/workspace/backlogs/{{REQ_CODE}}/artifacts`.

- **One directory per feature:** the top level of `artifacts/FT<nn>/` holds the test report, the screenshots or the closing record only.
- **One directory per task for its evidence:** `artifacts/FT<nn>/TASK<n.n>/`, with the prefix `TASK<n.n>-` in the file names.
- **Evidence is committed, credentials never are:** a token, a password or a key is recorded as its length or its first six characters only.

## Milestones

| Milestone | Features | Judgeable criteria |
|---|---|---|
| M1 | | |

## Test accounts and data

| Account or data | Created by | Usable for | Destructive operations that are forbidden |
|---|---|---|---|

## Risks

| Risk | Impact | Mitigation |
|---|---|---|

## Design decisions

| # | Decision | Origin |
|---|---|---|
| 1 | Branching: (the branch each repository works on and how changes are merged.) | |

## Open questions

| # | Matter | Suggestion | State |
|---|---|---|---|

## To be supplied (by the user)

| Matter | When |
|---|---|

## Estimates

| Feature | Tasks | Main effort |
|---|---|---|
