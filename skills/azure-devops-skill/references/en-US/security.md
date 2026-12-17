# Security / 安全

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/security.md)

These rules protect the credentials the skill works with. The skill enforces most of them itself; the rest is up to whoever runs it.

## Credentials come from the environment

- A personal access token is read from `ADO_CLOUD_PAT` or `ADO_SERVER_PAT`. It is never a command-line option.
- The skill sends the token in the `Authorization` header of its requests and keeps it in memory only. It is not written to a file, not logged and not printed.
- The environment files that hold a token (`.env`, `.env.local`, `~/.asdm/azure-devops.env`) must stay out of any repository. Add them to `.gitignore` and limit their permissions to your own account. `asdm-ado doctor` warns when a workspace file is not ignored.

## Secrets on the command line

A password, a token or any other secret must not appear on a command line, where the shell history and process lists would keep it. Pass it by name instead:

```bash
export PIPELINE_TOKEN=...      # in the environment, not in the command
asdm-ado pipeline variable set --id 1 --name Token --value @env:PIPELINE_TOKEN --secret
asdm-ado pipeline variable set --id 1 --name Token --value @env:PIPELINE_TOKEN --secret --dry-run   # shows [redacted]
```

When the variable is not set the command stops with exit code `3` and names the variable. The same form works for `--variable` of `pipeline run`, for `--secret-param` of `endpoint create` and for any value of the repeatable `name=value` options.

## What the skill does with secrets

- A secret variable is never printed back after it is set, whatever the server returns.
- A `--dry-run` prints the request it would send with every value that came from the environment replaced by `[redacted]`.
- The listing and showing of service connections never report their authorization data.
- Errors and logs are passed through a filter that removes the token, proxy credentials and `Authorization` headers.
- `--verbose` logs addresses, never headers.

## Writing safely

- Every write command states the target, the project and the signed-in identity before it runs. Read it before you act on the result.
- Run a write command with `--dry-run` first when the change was not requested explicitly.
- Completing a pull request merges it. The skill does so only with `--status completed`; see [pull request flow](pull-request-flow.md).
- `asdm-ado doctor --probe` creates and deletes a branch in the repository you name. Use it with a sandbox repository only.
- A write request that failed in the network is not sent again; exit code `6` means the outcome is unknown. Read the state before you try again.

## Reporting a problem

When you report an issue, attach the output of `asdm-ado env` (it prints no value), the banner line of the command and the error text. Check them for anything private before you send them.
