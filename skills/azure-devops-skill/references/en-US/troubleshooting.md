# Troubleshooting / 故障处理

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/troubleshooting.md)

Every error ends the command with a message and, where it helps, a hint. The exit code says what kind of problem it is. [Evidence and output](evidence-and-output.md) lists the codes.

## The command does not start

| Message | Meaning | What to do |
|---|---|---|
| `missing required environment variable: ADO_TARGET` (exit `3`) | No target is stated. | Pass `--target cloud` or `--target server`, or set `ADO_TARGET`. |
| `The "cloud" target needs ADO_CLOUD_PAT and ADO_CLOUD_ORG_URL` (exit `3`) | The target is known but its address or token is missing. | Set the two variables; `asdm-ado env` shows where each value comes from. |
| `missing required environment variable: NAME` after an option of the form `@env:NAME` (exit `3`) | The variable behind the option is not set. | Export it in the environment before the command. |
| `unknown option "--..."` or `nothing to update` (exit `2`) | The options are wrong. | Run the command with `--help`. |
| `is not available in this version` (exit `2`) | The command does not exist in this version of the skill. | `asdm-ado --help` lists what exists. |

## The server answers

| Message | Meaning | What to do |
|---|---|---|
| `HTTP 401` (exit `4`) | The token is not accepted. | Is it expired, or pasted with a line break? `asdm-ado whoami` reads the identity the token belongs to. |
| `HTTP 403` (exit `4`) | The identity may not do this. | Check the permissions of the account: the security role in the project, or the pipeline's permission to use a resource (`asdm-ado pipeline resource list`). |
| `HTTP 404` | The object does not exist, or the identity may not see it. | Check the ID and the project; `--verbose` shows the address that was called. |
| `HTTP 405` on `endpoint delete` | A service connection cannot be deleted with the default API version. | The skill uses version `5.0` for that command; use the skill instead of a call of your own. |
| `HTTP 405` on a policy update | Only part of a policy was sent. | Send the whole configuration; `asdm-ado policy update` does. |
| `HTTP 409` on a push or a branch | The branch moved since it was read, or the branch exists. | Read the branch again and repeat the command. |

## A wait did not finish

| Message | Meaning | What to do |
|---|---|---|
| `gave up waiting for ...` (exit `5`) | The operation was not done in time. | Read the state with a show command. `--timeout` (seconds) or `ADO_POLL_TIMEOUT` gives more time; the completion of a pull request and a run on a busy agent can take long. |
| `pipeline X is still not authorized for the queue` | A server did not accept the authorization. | `asdm-ado pipeline authorize` on its own, then `asdm-ado pipeline resource list`. On a server a run queued before the authorization stays waiting: trigger it again. |
| A run waits for an agent forever | No agent of the queue can take it. | `asdm-ado agent list --pool <name>`; on the cloud use the hosted queue, on a server a queue whose agents are online. |

## The network

| Message | Meaning | What to do |
|---|---|---|
| `the request failed (getaddrinfo ENOTFOUND ...)` | The address cannot be resolved. | Check `ADO_CLOUD_ORG_URL` or `ADO_SERVER_URL`; the server address is the collection address. |
| `the proxy ... refused the tunnel`, `did not accept a SOCKS5 handshake` | The proxy does not forward. | Check the proxy address, its scheme and its credentials; `ADO_NO_PROXY` connects listed addresses directly. |
| `the request timed out after N seconds` | The server did not answer. | Raise `ADO_REQUEST_TIMEOUT` when the line is slow, or look at the server. |
| `the request did not complete (...)` (exit `6`) | A write request failed in the network after it was sent. | Read the current state with a show or list command before you send it again. |

## Results that look wrong

- **A list is empty.** `--query` is applied before the output: `asdm-ado pr list --repo app --query '[].name'` prints nothing when a pull request has no field `name`. Drop `--query` once to see the fields.
- **A `--query` expression is rejected.** Quote it, so that the shell leaves its brackets and quotes alone; on Windows use double quotes around the whole expression.
- **A work item type is not found.** On a server the type names are in the server's language. `asdm-ado workitem types` lists them; `Task` and `Bug` are matched through their reference names as well.
- **The result of a completion is still `active`.** Completion is asynchronous. Use `pr update --status completed --wait`, or read the pull request again.
- **A run is `notStarted` after `pipeline run`.** That is its state right after queueing; `pipeline wait --id <id>` waits for the end.

## Finding out more

- `asdm-ado env` — where every variable comes from, without values.
- `asdm-ado doctor` — connectivity, identity, access to the project and the `.env` files; `--probe --repo <sandbox>` shows whether the credentials may write.
- `--verbose` — every request with method, address, status and duration.
- `--dry-run` — the requests a write command would send, with secrets masked.
