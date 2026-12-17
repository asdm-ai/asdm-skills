# Environment and targets / 环境与目标

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/environment.md)

The skill never asks for an address or a credential on the command line: everything comes from variables. This page lists them, explains where they are read from and how one of the two targets is chosen.

## Targets

A target is either the cloud (`cloud`, Azure DevOps Services) or a server (`server`, Azure DevOps Server). The variables of each target have their own names, so one environment can hold both. The target an invocation uses is the first one stated here:

1. `--target cloud` or `--target server` on the command line;
2. the variable `ADO_TARGET`;
3. nothing — every command except `env` stops with exit code `3` and names the missing variable.

## Variables

### Which target

| Variable | Required | Meaning |
|---|---|---|
| `ADO_TARGET` | Yes, or `--target` | `cloud` or `server`. |

### The cloud

| Variable | Required | Meaning |
|---|---|---|
| `ADO_CLOUD_PAT` | For the `cloud` target | A personal access token. |
| `ADO_CLOUD_ORG_URL` | For the `cloud` target | `https://dev.azure.com/<organization>`. |
| `ADO_CLOUD_PROJECT` | No | The project commands use when `--project` is not given. |
| `ADO_CLOUD_PROXY` | No | A proxy for this target only. |

### A server

| Variable | Required | Meaning |
|---|---|---|
| `ADO_SERVER_PAT` | For the `server` target | A personal access token. |
| `ADO_SERVER_URL` | For the `server` target | The collection address, `https://<server>/<collection>`. |
| `ADO_SERVER_PROJECT` | No | The project commands use when `--project` is not given. |
| `ADO_SERVER_PROXY` | No | A proxy for this target only. |
| `ADO_SERVER_USERNAME`, `ADO_SERVER_PASSWORD` | No | An account for `git` when it talks to the server; the skill itself does not use them. |

### Proxies

| Variable | Meaning |
|---|---|
| `ADO_PROXY` | A proxy for both targets; `ADO_CLOUD_PROXY` or `ADO_SERVER_PROXY` wins for their target. |
| `ADO_PROXY_USERNAME`, `ADO_PROXY_PASSWORD` | Credentials for the proxy. |
| `ADO_NO_PROXY` | Comma-separated addresses that connect directly: exact names, or a domain that starts with a dot, or `*`. |

Proxy addresses start with `http://`, `https://` or `socks5://`. Both tunnel kinds are built in; no other software is needed.

### Behaviour

| Variable | Default | Meaning |
|---|---|---|
| `ADO_OUTPUT` | `json` | Output format: `json`, `tsv` or `table`. |
| `ADO_REQUEST_TIMEOUT` | `60` | Seconds one request may take. |
| `ADO_POLL_INTERVAL` | `5` | Seconds between two reads while waiting. |
| `ADO_POLL_TIMEOUT` | `900` | Seconds a wait may take. |
| `ADO_MAX_RETRIES` | `3` | Retries of a read request after a network error or a 429/5xx answer. |
| `ADO_VERBOSE` | `false` | `true` logs every request on stderr. |

## Where the values come from

A variable can be set in several places. When more than one sets it, the higher one in this list wins:

1. the actual environment variables of the process;
2. a file named with `--env-file`;
3. `.env.local` in the workspace root;
4. `.env` in the workspace root;
5. `~/.asdm/azure-devops.env`, the per-user file.

Without `--env-file`, the files of the workspace are read; with it, they replace those two files. The workspace root is the nearest directory (starting at the working directory) that holds a `.asdm` directory; without one, the top-level directory of the `git` repository; without either, the working directory itself.

The files hold one `NAME=value` per line. Quotes are optional, `#` starts a comment, an `export` prefix is allowed and nothing is expanded.

Run `asdm-ado env` to see which source each variable has; it prints no value other than a built-in default.

## Two examples with placeholder addresses

The cloud, in the per-user file:

```sh
ADO_TARGET=cloud
ADO_CLOUD_PAT=<personal access token>
ADO_CLOUD_ORG_URL=https://dev.azure.com/<organization>
ADO_CLOUD_PROJECT=<project>
```

A server, in `.env.local` of a workspace:

```sh
ADO_TARGET=server
ADO_SERVER_PAT=<personal access token>
ADO_SERVER_URL=https://<server>/<collection>
ADO_SERVER_PROJECT=<project>
```

Switch the target for one invocation with `--target`; the other variables stay where they are. Add `.env`, `.env.local` and `azure-devops.env` to `.gitignore`, keep them out of the repository and limit their permissions to your own account. `asdm-ado doctor` tells you when a workspace file is not ignored. See [security](security.md) for the rules about credentials.
