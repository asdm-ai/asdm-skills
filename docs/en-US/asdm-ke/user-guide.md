# asdm-ke-skill user guide

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../../zh-CN/asdm-ke/user-guide.md)

This guide leads from an empty machine to the first query and then serves as the reference for everyday work with `asdm-ke-skill`. The skill is for anyone who wants an AI coding agent to answer questions about the structure of a Java or front-end repository — who calls a method, what a change affects, which table an entity maps to, which page calls which API — without the agent scanning the whole source tree. The skill has no command line of its own: it guides the agent, and everything it does goes through the `ke` command line of ASDM KE, which is installed separately (section 1).

## 1. Quick start

### Agent-guided installation

Hand this prompt to your agent — in the chat of CodeBuddy, Claude Code or whichever agent you use. It lets the agent lead you through the steps of this quick start: it installs the skill, guides the installation of the `ke` command line, builds the ontology and explains each step as it goes.

```text
You are setting up asdm-ke-skill for me, step by step, and then teaching me how to use it. Wait for my answer at each step and never guess a value.

1. Check that Node.js 18 or later is installed (node --version) and tell me what to do when it is missing.
2. Install the skill for yourself: npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill -a <your agent> -y — then read the SKILL.md of the installed skill and follow its rules from now on. The skill has no command line of its own.
3. Run the readiness check of SKILL.md for the ke command line, which must be 0.3.16 or later. When ke is missing or too old, do not install or upgrade it yourself: tell me to sign up and sign in at https://account.asdm.ai, to open the "KE Personal Edition" page of the console, to click "Copy command" under "Install with one command" and to paste the command into a terminal. Never issue or fill in a ticket for me, and wait until I confirm that the installation is done.
4. Run ke server status and tell me which run mode is active — personal mode, with the data in ~/.asdm/aos on this machine, or enterprise mode, connected to a server — and that I can switch. Then ask me which repository to analyze.
5. Build the ontology: run ke import start --repo <absolute path of the repository>, then write the snapshotId of the result into config.json in the directory of the installed skill. Explain the result in plain words and tell me that ke ui shows the ontology in a browser.
6. Show me my first queries — ke query Package --all, ke link calledBy for a method I name, ke count Method — each with --snapshot. Finish with a short guide to everyday use: how to ask you about a call chain, the impact of a change, a table or an interface, and where the user guide and the command reference are.
```

**Install the skill** for your agent with the installer of the Agent Skills specification; the [installation page](../install.md) describes the other channels.

```bash
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill
```

With CodeBuddy as the agent the skill is installed in `.codebuddy/skills/asdm-ke-skill/` of the project; the installer's summary names the directory for another agent.

**Install the `ke` command line.** The skill needs the `ke` command line 0.3.16 or later. It is not open source and is not published on npm — `npm install -g` cannot install it. Personal-mode users get it from the ASDM Account Center:

1. Sign up and sign in at `https://account.asdm.ai`.
2. On the onboarding page after signing in, accept the agreements (the Terms of Service, the Privacy Policy and the ASDM KE Personal License) and complete your profile.
3. Open the "KE Personal Edition" page of the console.
4. Under "Install with one command", choose the macOS / Linux tab or the Windows tab and click "Copy command". The one-time ticket inside the command is filled in at this moment; it is valid for 15 minutes.
5. Open a terminal (PowerShell on Windows), paste the command and press Enter. Confirm with `ke --version`; `ke upgrade` updates the command line later on.

When the ticket has expired, copy the command again. Users of an enterprise deployment copy the install command from the "Tools download" card on the console home page.

Only the skill is open source (Apache 2.0); the `ke` command line is not — it is provided under the ASDM KE Personal License.

**Check that `ke` is ready.** `SKILL.md` holds a readiness check that the agent runs once per session. By hand:

```bash
ke --version
```

**Find out the run mode.** The command line works in personal mode by default, with the data in `~/.asdm/aos` on your machine. `ke server status` tells which mode is active; section 2 describes how to connect to the server of a team.

```bash
ke server status
```

**Build the ontology.** The analysis runs on your machine; `.sql` files (DDL), MyBatis mapper XML and front-end sources are detected automatically. The last line of the output is the result, with its `snapshotId`:

```bash
ke import start --repo /absolute/path/to/repository
```

The skill keeps that ID in `config.json` of its own directory, so that every later query reads the same snapshot. Ask your agent to build the ontology and it does this for you; by hand:

```bash
echo '{"snapshotId": "<snapshotId from the result>"}' > .codebuddy/skills/asdm-ke-skill/config.json
```

**Ask the first questions.** Every query names the snapshot with `--snapshot`:

```bash
SNAPSHOT_ID=$(jq -r .snapshotId .codebuddy/skills/asdm-ke-skill/config.json)
ke query Package --all --snapshot "$SNAPSHOT_ID"
ke count Method --snapshot "$SNAPSHOT_ID"
ke link calledBy --src mtd:com.example.UserService.login --snapshot "$SNAPSHOT_ID"
```

`ke ui` opens the ontology graph in a browser at http://localhost:3012.

## 2. Configure

The skill needs no configuration of its own: the command line works without environment variables in personal mode, and the only file the skill writes is `config.json` in its own directory.

| What | Where | Meaning |
|---|---|---|
| Run mode | Decided by the `ke` command line | Personal mode (local mode) when no server is connected; enterprise mode (server mode) after `ke login`. `ke server status` shows it. |
| Data directory | `~/.asdm/aos` | The SQLite store with every snapshot, created on the first command. `AOS_DATA_DIR` or `--snapshot-dir <path>` moves it — for tests, for example. |
| Pinned snapshot | `config.json` in the directory of the skill | `{"snapshotId": "…"}` — the snapshot every `query`, `link` and `action` command reads. Not `~/.asdm/aos/config.json`, which is the command line's own configuration. |
| Enterprise connection | `~/.asdm/aos/config.json`, written by `ke login` | The server address and the API key. `ke server disconnect` clears them. |
| Large repositories | `NODE_OPTIONS=--max-old-space-size=8192` | Gives the import more memory on repositories of many thousands of files. |

### Personal mode and enterprise mode

| | Personal mode (local mode) | Enterprise mode (server mode) |
|---|---|---|
| Data | Local SQLite in `~/.asdm/aos` | Central `aos-server`; the command line is a thin client (REST + API key) |
| Import | `ke import start` writes to the local store | `ke import start` uploads in three stages |
| Authentication | None | An API key on every endpoint; four roles |
| Boundaries | Only the built-in `softwareEng` blueprint domain | Domain-scoped import, snapshots shared by the team, permissions by role |

To use the ontology shared by a team, give the command line an API key and the server address:

```bash
ke login <API key> --url http://<server-host>:3011
ke whoami                                     # the tenant and the role of the key
ke snapshot list                              # the snapshots the team shares
```

The run mode is a state of the whole machine: other sessions and the Code Wiki skill switch with it. `ke server disconnect` returns to personal mode. An API key passed on the command line stays in the shell history; run `ke login` in a terminal of your own when you care about that, and let the agent continue with `ke server status`. The roles of keys, where they come from and the permission matrix: [Enterprise mode](../../../skills/asdm-ke-skill/references/en-US/enterprise-mode.md).

### Gateway route rules

When a gateway rewrites the path between the front end and the back end, the automatic matching of API calls to back-end methods needs help: a file `.asdm/aos/aos-gateway-routes.json` in the repository (or the aggregate root) declares which front-end prefix reaches which back end. Details: [Import and snapshots](../../../skills/asdm-ke-skill/references/en-US/import-and-snapshots.md).

## 3. Basic commands

A command is `ke <command> [options]`. `ke --help` lists the commands. Queries print a JSON array by default; `--pretty` prints a table for reading in a terminal. The exit code is `0` on success and `1` on failure.

| Command | What it is for | A typical call |
|---|---|---|
| `query` | Objects of one type, all of them or filtered with `--where`; `--field` keeps some fields only | `ke query Class --where "name=UserService" --snapshot "$SNAPSHOT_ID"` |
| `count` | How many objects match, without fetching them | `ke count Method --where "isTest=true" --snapshot "$SNAPSHOT_ID"` |
| `link` | Follow a link from one object to the objects it points at | `ke link calledBy --src mtd:com.example.UserService.login --snapshot "$SNAPSHOT_ID"` |
| `action` | Controlled actions: `markReviewed`, `addNote` | `ke action addNote --params '{"objectId":"cls:com.example.UserService","note":"Core service"}' --snapshot "$SNAPSHOT_ID"` |
| `import` | Build the ontology: `start`, then `status`, `pause`, `resume` | `ke import start --repo /absolute/path/to/repository --force` |
| `login`, `whoami` | Sign in to a server with an API key; show the tenant and the role | `ke login <API key> --url http://<server-host>:3011` |
| `server` | `status`, `connect`, `disconnect` | `ke server status` |
| `snapshot` | List or delete snapshots | `ke snapshot list` |
| `ui` | The ontology graph in a browser | `ke ui` |

`--where` takes four forms: `key=value` (equal, or a member of an array), a bare `key` (the field is not empty), `key>N` (a numeric comparison) and `key~=value` (contains); several conditions are separated by commas. Every command with its options and examples: [Command reference](../../../skills/asdm-ke-skill/references/en-US/commands.md).

## 4. Usage scenarios

The examples use `com.example` names; replace them with the names of your repository. `SNAPSHOT_ID` is the pinned snapshot (section 1).

### Before changing a method: who calls it?

```bash
ke link calledBy --src "mtd:com.example.UserService.login" --snapshot "$SNAPSHOT_ID"
ke link calls --src "mtd:com.example.UserService.login" --snapshot "$SNAPSHOT_ID"
```

`calledBy` walks up to the callers — the code a change affects; `calls` walks down to the methods it uses. Run `calledBy` again on a caller to go one level further.

### Who implements an interface, and who extends a class?

`extends` and `implements` are one-way links: they are followed from the class to its parent. The reverse is a query on the array fields of the classes:

```bash
ke query Interface --where "name=UserService" --snapshot "$SNAPSHOT_ID"
ke query Class --where "implementsInterfaceIds=intf:com.example.UserService" --snapshot "$SNAPSHOT_ID"
ke query Class --where "extendsClassIds=cls:com.example.BaseController" --snapshot "$SNAPSHOT_ID"
```

### From a table to the code, and back

```bash
ke query Table --where "name=order_item" --snapshot "$SNAPSHOT_ID"
ke link fkReferences --src table:order_item --snapshot "$SNAPSHOT_ID"
ke link entityOf --src table:order_item --snapshot "$SNAPSHOT_ID"
ke query Mapper --where "mappedTable=order_item" --snapshot "$SNAPSHOT_ID"
```

`entityTable` goes from an entity to its table, `entityOf` from a table to the entities that map to it; JPA and MyBatis entities are both covered. `fkReferences` lists the tables a table references — what a dropped table would take with it.

### From a controller to the table

```bash
ke query Method --where "name=create" --all --field "id" --snapshot "$SNAPSHOT_ID"
ke link calls --src "mtd:com.example.OrderController.create(:Order)" --snapshot "$SNAPSHOT_ID"
ke link mapperMapsTable --src mapper:com.example.OrderMapper --snapshot "$SNAPSHOT_ID"
```

Step by step: the controller method, the service methods it calls, the mapper interface its implementation uses, and the table the mapper operates on.

### From the front end to the back end

```bash
ke query ApiEndpoint --all --snapshot "$SNAPSHOT_ID"
ke link apiToBackend --src "api:GET:/user/list" --snapshot "$SNAPSHOT_ID"
ke link backendToApi --src "mtd:com.example.UserController.list" --snapshot "$SNAPSHOT_ID"
```

Front-end components, routes and stores are objects of the same snapshot; `link references`, `link routesTo` and `link usedByStore` walk between them. Worked examples for each kind of question: [Analysis guide](../../../skills/asdm-ke-skill/references/en-US/analysis-guide.md).

### After the code changed

```bash
ke import start --repo /absolute/path/to/repository --force
```

Importing the same repository again without `--force` is skipped, because nothing changed; with it the ontology is rebuilt and the pinned snapshot ID stays valid.

### A workspace of several repositories

When a directory holds a front-end repository and one or more back-end repositories, import the directory itself: every sub-repository is analyzed on its own and the results are merged into one snapshot, with the API calls of the front end matched across repositories.

```bash
ke import start --repo /absolute/path/to/workspace
```

### Sharing the ontology with a team

Connect with `ke login`, locate a snapshot with `ke snapshot list` and write its ID into `config.json`; or move a snapshot built locally to the server with `ke migrate --to <server address>`. What each role may do: [Enterprise mode](../../../skills/asdm-ke-skill/references/en-US/enterprise-mode.md).

## 5. Common questions

- **The agent stops and says that `ke` is not installed.** The skill never installs the command line on its own. Copy the install command from the "KE Personal Edition" page of the ASDM Account Center (`https://account.asdm.ai`) and run it (section 1); when the ticket has expired, copy the command again.
- **The agent says that `ke` is too old.** Run `ke upgrade`, or copy the install command again; the directory of the old version is kept, so you can go back.
- **Is `ke` open source? Can I install it with npm?** No to both. Only the skill is open source (Apache 2.0). The `ke` command line is provided under the ASDM KE Personal License and comes from the Account Center or from the console of an enterprise deployment; `npm install -g` cannot install it.
- **A leftover `aos` command of the previous generation.** A package of the previous npm generation (command `aos`) takes the compatibility alias of `ke`. Uninstall it with `npm uninstall -g <package>` and run the install command again; afterwards `aos` and `ke` mean the same command.
- **"No completed snapshot" or an empty result.** The ontology has not been built for this repository. Ask the agent to build it, or run `ke import start --repo <absolute path>`; in enterprise mode run `ke server status` first and check `ke snapshot list`.
- **A query does not find what a previous query found.** Queries read the snapshot pinned in `config.json`, not the latest one. After an incremental import or an import with `--commit`, write the new snapshot ID into the file.
- **`401` from a `ke` command.** The API key is missing, invalid or revoked: run `ke login` again.
- **`403` from a `ke` command.** The key is valid but its role does not allow the operation; ask an administrator for a key of a higher role.
- **`404` for a snapshot that exists.** Snapshots of other tenants are answered as "not found"; use the API key of that tenant.
- **`409 JOB_CONFLICT` on an upload.** The server already runs an import job; wait until it finishes or is paused.
- **`no such table` from a `ke` command.** The installed version is broken (an early package without the SQLite migrations). Upgrade as described above; the data directory does not have to be deleted — the migrations run on the first command after the upgrade.
- **Does the skill change my repository?** No. It writes one file, `config.json`, in its own directory; the ontology data lives in `~/.asdm/aos`, outside every repository.
- **Where is the installed skill?** With CodeBuddy as the agent it is `.codebuddy/skills/asdm-ke-skill/` in the project; the installer's summary names the path for another agent. The copy that ships with the `ke` command line itself keeps the older directory name `asdm-aos-skill`.
- **The installer cannot clone the repository.** The machine cannot reach GitHub; see the [installation page](../install.md) for the other channels.

Every command and its options: [Command reference](../../../skills/asdm-ke-skill/references/en-US/commands.md); the limits of the analysis: [Analysis guide](../../../skills/asdm-ke-skill/references/en-US/analysis-guide.md).
