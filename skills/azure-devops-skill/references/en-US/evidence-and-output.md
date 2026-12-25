# Evidence and output / 证据与输出

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/evidence-and-output.md)

Commands print their result on stdout and everything else on stderr. This page explains the formats and what to keep in mind when a result is archived as evidence.

## Formats

`--output` or `-o` chooses the format; `ADO_OUTPUT` sets the default.

| Format | Use |
|---|---|
| `json` (default) | The whole result with its field names, indented. Field order is fixed, so two results can be compared. |
| `tsv` | Tab-separated: one value per line, or a header line with the keys of the first object followed by one line per object; a list projection such as `[].[id,name]` has no header, one line per row. Good for scripts and for storing a few columns. |
| `table` | An aligned table with the keys as columns; a list projection such as `[].[id,name]` has no header and no rule, only its rows aligned by column. Good for reading in a terminal. |

## `--query`

`--query` takes a JMESPath expression, the same syntax as the `--query` of `az`, so expressions from existing documentation keep working. The result is filtered before it is formatted:

```bash
asdm-ado repo list --project app --query '[].name' -o tsv
asdm-ado pipeline runs list --id 3 --top 3 --query '[].{id:id,result:result}' -o tsv
asdm-ado policy list --project app --query 'length(@)' -o tsv
```

Quote the expression so the shell does not interpret its brackets.

## What goes to stderr

- The banner of a write command: `asdm-ado: target cloud, project app, user <name>`. It tells the reader of an archive which target and identity produced the result.
- With `--verbose`, one line per request: method, address, status and duration.
- Errors, with a hint.

A `--dry-run` prints each request that would be sent, as JSON on stdout, and sends none.

## Exit codes

`0` success · `1` the operation failed · `2` invalid arguments · `3` a required environment variable is missing · `4` authentication or permission failed · `5` a wait timed out · `6` a write request hit a network error and its outcome is unknown.

When a result is archived, keep the exit code with it:

```bash
asdm-ado pr policy list --id 123 > policy.txt 2>&1; echo "exit=$?" >> policy.txt
```

## Archiving evidence

- Store the stdout of the command and the exit code; the banner on stderr names the target and the identity.
- Use `--query` and `-o tsv` to keep a result to the columns that matter.
- Keep the output of a wait together with the time it was taken; a status read later can differ.
- Never put a personal access token or a secret variable in a command line, a log or a file. Values read with `@env:` are masked in `--dry-run` output and secrets are never printed back; see [security](security.md).
- The JSON output of `rest` and of the policy commands is the server's answer; its field order is the server's.
