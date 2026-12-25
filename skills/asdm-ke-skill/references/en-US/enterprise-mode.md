# Enterprise mode / 企业版模式

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/enterprise-mode.md)

In enterprise mode (server mode), the ontology data lives on a central `aos-server`, and the `ke` command line is a thin client (REST + Bearer API key). This page covers the setup of enterprise mode, the role permission matrix and its exclusive capabilities.

## Enterprise mode (server mode)

The data lives on the central server, and the CLI is a thin client (REST + Bearer API key, with no local database dependency):

- The connected state is written by `ke login` / `ke server connect --token` to `backend.{kind,url,token}` in `~/.asdm/aos/config.json` (0600) — from then on every command runs in server mode automatically, with no arguments
- Ad-hoc form when not logged in: the `AOS_SERVER_URL` + `AOS_SERVER_TOKEN` environment variables + `--mode server` (or a one-off `--token`)
- For mode detection, the first-run notice and the rules for switching the mode, see the "Run mode: detection, notice and switching" section of `SKILL.md` (`ke server status` / `ke whoami` / `ke login` / `ke server disconnect`)
- **Modes are mutually exclusive**: in the connected state, `--mode local` and `ke ui` are rejected (to prevent split-brain) — in enterprise mode, browse through the Web UI

## Enterprise mode setup (server mode — get an API key, log in, and work within the role's permitted scope)

In enterprise mode, the ontology data lives on a central aos-server (shared by the team), and the CLI is a thin client (REST + Bearer API key).

### 4a. Confirm the server and the source of the API key

The user needs to provide two things: the **server base URL** (for example `http://aos.example.com:3011`) and an **API key**. Where API keys come from (the agent can explain this to the user):

| Key tier | Source |
|---|---|
| platform-admin | When a brand-new stack starts its server for the first time, the superadmin key is generated automatically and **printed once to the server startup log** (`grep "bootstrap platform-admin key"`; shown only this once) — or an existing platform-admin issues one |
| tenant-admin | Only a platform-admin can issue it: create a tenant (`POST /api/tenants` — the response contains that tenant's tenant-admin key, once) or issue a replacement |
| member / readonly-user | Derived by a tenant-admin / platform-admin through the Web "Configuration → User management" page or the API |

> A key is echoed once at issue time (the server stores only its sha256 hash and cannot return it afterwards). **For a credential used by an agent, prefer the least-privileged tier** (readonly-user for pure query scenarios; member when imports are needed).

### 4b. Connect and log in (verification and persistence in one step)

```bash
# Option A (recommended — login runs the whoami check and writes config.json with 0600 in one step; afterwards daily commands run in server mode with no arguments):
ke login <API-Key> --url http://<server-host>:3011
# Output: 已登录 http://…（租户 <tenantId>，角色 <role>）——API Key 已写入 config.json，权限 0600

# Option B (connect with the key completes in one step; ⚠ connect without --token is rejected with 401 — every endpoint enforces API key authentication):
ke server connect --url http://<server-host>:3011 --token <API-Key>

# Verify the identity (echoes {tenantId, role}):
ke whoami

# (Optional) Ad-hoc form (a one-off session that is not persisted): environment variables + explicit --mode
export AOS_SERVER_URL='http://<server-host>:3011'
export AOS_SERVER_TOKEN='<API-Key>'
ke --mode server query Package --all
```

Credential resolution order: the explicit `--token` argument > the value persisted in config (written by a successful `login`; later commands need no arguments) > the `AOS_SERVER_TOKEN` environment variable.

### 4c. Determine the role and the permitted scope (the agent must act according to the role echoed by whoami)

Once `ke whoami` echoes the role, **the agent uses the table below to determine which operations this session may perform** — a command that exceeds the role's permissions returns 403 (401 when the key is invalid or the user is not logged in). Do not repeatedly try commands you are not permitted to run; tell the user that a higher-tier key is needed:

## Roles and permission matrix (the four roles — enterprise mode)

Identity is the credential: each API key is bound to a `(tenant, role)` pair.

| Capability | Command / action | platform-admin | tenant-admin | member | readonly-user |
|---|---|---|---|---|---|
| **Identity** | `ke whoami` identity echo | ✅ | ✅ | ✅ | ✅ |
| **Query and browse** | `query` / `link` / `count` / `snapshot list` / snapshot switching (`POST /api/snapshots/select`) | ✅ (**all tenants**) | ✅ (own tenant) | ✅ (own tenant) | ✅ (own tenant) |
| **Read-only metadata** | `blueprint/analyzer list·install·update·remove` (listing and downloading distribution packages), domain details, compatibility matrix | ✅ | ✅ | ✅ | ✅ |
| **Job monitoring** | `import status` / `job logs` / job list and details | ✅ | ✅ | ✅ | ✅ |
| **Overlay annotations** | `action markReviewed` / `action addNote` | ✅ | ✅ | ✅ | ❌ (read-only tier — by design it must not perform write actions) |
| **Import data** | `ke import start --repo <path>` (three-stage upload: init/batch/commit) | ✅ | ✅ | ✅ | ❌ 403 |
| **Job execution** | `ke daemon start/stop/status/logs/restart` (claim and report dispatched jobs) | ✅ | ✅ | ✅ | ❌ 403 |
| **Blueprint registration** | Upload and registration, activation and retirement of blueprint / analyzer zips (HTTP API or Web admin page) | ✅ | ✅ | ❌ 403 | ❌ 403 |
| **Runtime management** | PATCH name / repository allowlist | ✅ | ✅ | ❌ 403 | ❌ 403 |
| **Key management** | View key metadata / revoke (401 immediately afterwards) | ✅ (any tenant) | ✅ (own tenant) | ❌ 403 | ❌ 403 |
| **Issue keys** | member / readonly-user tiers | ✅ (any tenant) | ✅ (own tenant) | ❌ 403 | ❌ 403 |
| | tenant-admin tier (prevents privilege escalation — only a platform admin can issue it) | ✅ | ❌ | ❌ | ❌ |
| **Tenant management** | Create a tenant (the response contains a one-time tenant-admin key) / disable a tenant (`POST /api/tenants`, etc.) | ✅ | ❌ | ❌ | ❌ |

**Common authentication semantics** (the same for every tier):

- **401 vs 403**: missing, invalid or revoked key → `401 UNAUTHORIZED` (log in again with `ke login`); valid key but insufficient role → `403 FORBIDDEN` (switch to a higher-tier key)
- **Invisible across tenants**: snapshots, blueprints, analyzers, jobs and keys of other tenants are always answered as "not found" (**404 to prevent enumeration** — "no permission" and "not found" are not distinguished); platform-admin is the exception (it can manage any tenant)
- **Single active import job**: each server allows only one active import job at a time; a conflict returns 409 `JOB_CONFLICT`

### 4d. Locating the snapshot in enterprise mode

Enterprise mode needs no local build — the server may already hold a snapshot shared by the team:

```bash
# List the sources and snapshots on the server (visible within the current tenant)
ke --mode server snapshot list

# Queries point by default to the snapshot currently loaded by the server's engine; to pin it, write it to $SKILL_DIR/config.json in the same way
# (the same mechanism as personal mode — see the "Pinning the snapshot" section of `SKILL.md`)
```

If the server has no snapshot and the current role permits imports (member or higher): run `ke import start --repo <absolute path>` (the analysis runs on the local machine and the results are uploaded in three stages) — the command is exactly the same as in personal mode (in the connected state it automatically uses the server backend). **When a readonly-user meets an empty store**: tell the user "The current key is read-only. Ask a team member (member or higher) to run the import, or request a higher-tier key from an administrator".

If the user wants to **move an existing personal-mode local snapshot to the server** (no re-analysis needed):

```bash
ke migrate --to http://<server-host>:3011
# The personal SQLite snapshot → migrates directly to the server through the three-stage upload (outputs countsMatch, the two-sided count reconciliation)
```

## Capabilities specific to enterprise mode

### Snapshot migration (personal mode → server)

```bash
# The local SQLite snapshot migrates directly to the server through the three-stage upload (no re-analysis; outputs countsMatch, the two-sided count reconciliation)
ke migrate --to http://<server-host>:3011
# Credentials come from the value persisted by login or from AOS_SERVER_TOKEN (member role or higher)

# Offline operations channel (server offline / bulk migration — copies the database by connecting to MySQL directly)
ke migrate --direct 'mysql://user:pass@host:3306/db'
```

### daemon (the import executor in enterprise mode)

Register the local machine as a resident import executor of the server (it takes over import jobs dispatched from the Web UI; **connected state only**, member role or higher):

```bash
ke daemon start        # Runs resident in the background (--foreground runs in the foreground; --name sets a custom display name)
ke daemon status       # pid/health port/runtimeId/uptime (JSON)
ke daemon logs -f      # Follows the daily log file (-n shows the last N lines)
ke daemon stop|restart
```

### Blueprint and analyzer management

Packaging and distribution of blueprints (domain models) and analyzers (the language-parsing part) (zip + sha256 content addressing):

```bash
# Packaging (developers — run inside the aos source repository; defaults to the first entry of registry.json)
ke blueprint pack --domain <blueprint package directory> --out <output directory>
ke analyzer pack --family <analyzer package directory> --out <output directory>

# Distribution commands (users — pull from the server and install locally; available to every role)
ke blueprint list                              # Blueprints visible on the server (built-in platform catalog + rows registered in the current tenant)
ke blueprint install <domain>[@<version>]      # Install locally (pull → write to disk → record in the registry)
ke blueprint update <domain>                   # Update to the latest version
ke blueprint remove <domain>[@<version>]       # Remove the local installation
ke analyzer list / install / update / remove   # Same form (keys: java/sql/frontend or an analyzer name)
```

> **Zip upload, registration and activation** (tenant-admin or higher) is done through the Web admin page or the server HTTP API (`POST /api/blueprints`, etc.) — the CLI commands do not include upload/activate.

### Multi-tenant semantics

- Each API key is bound to a `(tenant, role)` pair; data is isolated by tenant
- Snapshots / blueprints / analyzers / jobs / keys of other tenants are always answered as "not found" (404 to prevent enumeration)
- platform-admin can manage any tenant


## Web interface of enterprise mode (aos-web)

Team members open `http://<server-host>` in a browser (the aos-web container's entry point, :80/:443) — **nothing needs to be installed**:

- **API key login**: the login page appears on the first visit (after login the key is stored locally in the browser; when it expires with 401, log in again)
- Import page (connection guide + dispatching import jobs), ontology browsing (snapshots / package tree / object details / dependency graph / action panel), blueprint and analyzer management (tenant-admin and above), user management (tenant-admin and above)

