# Command reference / 命令参考

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/commands.md)

This page explains the `ke` query, traversal and action commands one by one. Complete the readiness check and initialization in `SKILL.md` before running them.

> In the commands below, replace `$SKILL_DIR` with the actual absolute path of the Skill directory (it is only used to read the snapshot-pinning configuration in `config.json`). Personal-mode data lives in the default data directory `~/.asdm/aos`, and enterprise-mode data lives on the central server — neither requires specifying a data directory in the command.
>
> **Prerequisite**: before running the commands below, make sure the CLI is installed (see the "Readiness check" section of `SKILL.md`) and that initialization is complete (see the "Initialization flow" section of `SKILL.md`).
>
> **⚠ Pinning the snapshot (important)**: before running any query/link/action, read the pinned snapshot ID and append `--snapshot` (queries target the most recent complete snapshot by default, and when multiple snapshots coexist this drifts to the latest import):
>
> ```bash
> SNAPSHOT_ID=$(jq -r .snapshotId "$SKILL_DIR/config.json")
> ke query Package --all --snapshot "$SNAPSHOT_ID"
> ```
>
> For brevity, some examples below omit `--snapshot "$SNAPSHOT_ID"` — **agents must always append it when executing**. `import start/status/pause/resume` (by jobId), `ui`, and `login/whoami` do not need `--snapshot`.

## query — Querying objects

```bash
# Query all packages (⚠ always append --snapshot "$SNAPSHOT_ID" when actually executing; see the snapshot-pinning rule above)
ke query Package --all --snapshot "$SNAPSHOT_ID"

# Filter by condition
ke query Class --where "visibility=public" --snapshot "$SNAPSHOT_ID"

# Human-readable format
ke query Method --where "name=getUser" --snapshot "$SNAPSHOT_ID"

# Database table queries
ke query Table --all                          # All tables (with columns / primary key / comments)
ke query Table --where "name=oms_cart_item"   # Structure of a single table (columns is a nested array)

# Mapper queries
ke query Mapper --all                         # All Mappers
ke query Mapper --where "name=OmsCartItemMapper"
ke query Mapper --where "mappedTable=oms_order"  # Reverse lookup: the data access layer of a table

# MyBatis POJO / JPA entity queries
ke query Class --where "dataModelType=MyBatis POJO" --all
ke query Class --where "dataModelType=JPA Entity" --all
ke query Class --where "name=Loan"            # The tableName (extracted from @Table) and dbTable (the mapped table name written back by the merge) properties

# Front-end object queries
ke query Component --all                      # All components
ke query Route --all                          # Route list
ke query Store --all                          # State-management stores
ke query ApiEndpoint --where "backendMethodId" # API call sites already matched to a backend method
ke query ApiEndpoint --all --where "operationId" --field "id,operationId,path,backendMethodId"  # List of contract operations (from the OpenAPI contract in the repository)
ke query ApiEndpoint --where "operationId=listUser" --field "id,operationId,path,backendMethodId"  # Look up the path and backend method of a contract operation by operation name
ke count Module --where "fileType=dart"                                            # Modules of Dart files
ke link calledBy --src "api:GET:/user/list" --field "id,filePath"  # Which front-end functions call a contract interface (including functions that call the contract client by operation name)
```

### --where filter forms

```bash
# ① Equality: key=value (exact string match / array member containment)
ke query Class --where "name=UserController"
ke query Method --where "isTest=true"

# ② Existence: a bare key (matches whenever the field is non-empty — not null / not an empty string / not an empty array / not an empty object)
ke query Method --where "endpointInfo"        # Methods that have an API endpoint

# ③ Numeric comparison: key>N / >=N / <N / <=N (numeric fields only)
ke query Method --where "lineCount>100"
ke query Method --where "lambdaCount>0"

# ④ Containment: key~=value (substring of a string / any array member / match against the serialized JSON of a nested object)
ke query Class --where "name~=Controller"     # Classes whose name contains Controller
ke query Table --where "fkDetails~=m_client"  # Tables whose foreign keys reference m_client

# Multiple conditions ANDed: comma-separated (full-width comma, accepted for compatibility)
ke query Method --where "isTest=false，lineCount>60"

# Nested paths (dot drill-down)
ke query Method --where "endpointInfo.path=/user/list"
ke query Method --where "endpointInfo.segments~=user"
```

### --field field projection

```bash
# Return only the specified fields (id is always kept and comes first; missing fields are uniformly null; output size is greatly reduced)
ke query Class --all --where "name~=Controller" --field "id,filePath"

# When a projected field does not exist on the type there are zero hits → falls back to returning all properties
ke query Class --field "path"                 # Class has no path property → returns all fields
```

## count — Counting objects

```bash
# A zero-cost way to probe the size of a result (single-line JSON output; avoids the multi-MB context bloat of query --all)
ke count Method --snapshot "$SNAPSHOT_ID"     # → {"type": "Method", "count": 320}
ke count Class --where "name~=Controller"     # Conditional count (--where syntax is the same as query)
ke count Method --where "endpointInfo"       # Backend API identification metric: the number of methods with endpoint info (see "API endpoint detection" in the [analysis guide](analysis-guide.md))
```

## link — Traversing links

```bash
# Repository → package (⚠ always append --snapshot "$SNAPSHOT_ID" when actually executing; see the snapshot-pinning rule above)
ke link contains --src repo:my-project --snapshot "$SNAPSHOT_ID"

# Package → class
ke link contains --src pkg:com.example.controller --snapshot "$SNAPSHOT_ID"

# Method call chain (a method ID carries its parameter types: look the full ID up first with ke query Method --where "name=login")
ke link calls --src "mtd:com.example.UserService.login(:String)" --snapshot "$SNAPSHOT_ID"

# Reverse call chain (who calls the given method)
ke link calledBy --src "mtd:com.example.UserService.login(:String)" --snapshot "$SNAPSHOT_ID"

# Class inheritance (forward: class → superclass)
ke link extends --src cls:com.example.AdminUserService

# Interface inheritance (forward: interface → superinterface)
ke link extends --src intf:com.example.UserRepository

# Interfaces implemented by a class (forward: class → interface; ⚠ --src must carry the cls: prefix — passing intf: returns an empty array)
ke link implements --src cls:com.example.UserServiceImpl

# Reverse: interface → implementing classes (⚠ link implements cannot start from intf:; use a query for the reverse lookup instead)
ke query Class --where "implementsInterfaceIds=intf:com.example.UserService"

# Reverse: superclass → subclasses (who extends it)
ke query Class --where "extendsClassIds=cls:com.example.BaseController"

# Dependencies used by a package
ke link usesDependency --src pkg:com.example

# Foreign-key references between database tables (Table → Table)
ke link fkReferences --src table:m_loan

# Mapper → table / Mapper → POJO
ke link mapperMapsTable --src mapper:com.macro.mall.mapper.OmsCartItemMapper
ke link mapperMapsEntity --src mapper:com.macro.mall.mapper.OmsCartItemMapper

# Entity → table / table → entity (covers both JPA and MyBatis entities)
ke link entityTable --src cls:com.macro.mall.model.OmsCartItem
ke link entityOf --src table:oms_cart_item

# Backend APIs called by gateway methods through outbound calls / which methods reach a backend API through an outbound call (HTTP calls of the form client.get("/path/" + id) in the method body)
ke link callsOutboundApi --src "mtd:shop-gateway/com.example.gateway.customer.SavingsController.openFixedDeposit(:FixedDepositRequest:ServerWebExchange)"
ke link calledByOutboundApi --src "mtd:fineract/org.apache.fineract.portfolio.client.api.ClientsApiResource.retrieveOne(:Long:UriInfo:boolean)"

# Tables referenced by inline SQL in service methods / which methods reference a table through inline SQL (SQL in the method body is matched by table name against the table schemas in this repository)
ke link sqlReferencesTable --src "mtd:fineract/org.apache.fineract.portfolio.client.service.ClientIdentifierReadPlatformServiceImpl.retrieveClientIdentifiers(:Long)"
ke link tableReferencedBySql --src table:fineract/m_client

# Entities managed by a repository interface / the repository interface of an entity (the first generic argument of an interface that extends JpaRepository<Entity, …>, found by name among the classes in this repository)
ke link repositoryOfEntity --src "intf:fineract/org.apache.fineract.portfolio.client.domain.ClientIdentifierRepository"
ke link entityRepository --src "cls:fineract/org.apache.fineract.portfolio.client.domain.ClientIdentifier"

# Method list of a Mapper interface + the Mapper objects attached under it (⚠ the prefix is intf:; using cls: returns an empty array)
ke link contains --src intf:com.macro.mall.mapper.OmsCartItemMapper

# Front-end link traversal (--field projection reduces the output)
ke link references --src comp:UserList --field "id,name"       # Child components referenced by a component
ke link importedBy --src mod:src/api/user.ts                   # Who imports this file
ke link routesTo --src route:/user/list                        # Components rendered by a route
ke link usedByStore --src store:user                           # Which components use this store
ke link apiToBackend --src "api:GET:/user/list"                # Front-end call site → backend method
ke link backendToApi --src mtd:com.example.UserController.list # Backend method → front-end call site
```

> **Object ID formats**: `table:<table name>` (e.g. `table:oms_cart_item`), `mapper:<XML namespace>` (e.g. `mapper:com.macro.mall.mapper.OmsCartItemMapper`), `cls:<fully qualified class name>`, `mtd:<fully qualified name>.<method name>(:<parameter types>)`, and for front-end objects `mod:<file path>` / `comp:<component name>` / `fn:<file path>:<function name>` / `store:<name>` / `route:<route path>` / `api:<METHOD>:<path>` (in multi-repo aggregate mode the ID carries a repository-name prefix, e.g. `comp:shop-web-ui/UserList`). A method ID carries its parameter types, as in `mtd:com.example.UserService.login(:String)`: look the full ID up with `ke query Method --where "name=<method name>"` first, because `link` returns an empty array — not an error — for an ID without them.

## action — Running controlled actions

```bash
# Import DDL on its own (parses SQL only, does not scan Java code; outputs table/FK/index/error counts)
ke import-ddl --sql-dir ./sql --dialect mysql   # --dialect mysql|postgresql

# Mark a class as reviewed (written to the overlay layer, so it survives a snapshot rebuild; --snapshot selects the snapshot the annotation applies to)
ke action markReviewed --params '{"classId":"cls:com.example.UserService"}' --snapshot "$SNAPSHOT_ID"

# Add a note (written to the overlay layer, so it survives a snapshot rebuild)
ke action addNote --params '{"objectId":"cls:com.example.UserService","note":"核心服务类"}' --snapshot "$SNAPSHOT_ID"
```

## import — Import job management and incremental refresh

See "Import job management and incremental refresh" in [Import and snapshots](import-and-snapshots.md) (`import start/status/pause/resume`, with support for `--force`/`--base`/`--files`/`--no-ddl`/`--domain`).

## login / whoami — Enterprise-mode identity commands

```bash
ke login <API-Key> --url http://<server-host>:3011   # Log in with an API key (verified through whoami, then persisted with 0600 permissions)
ke whoami                                            # Echo the identity {tenantId, role}
```

## server — Connection management

```bash
ke server connect --url <u> --token <API-Key>   # Connect (persisted after verification)
ke server status                                # Mode / URL / masked token / connectivity re-check
ke server disconnect                             # Disconnect and return to local mode
```

## snapshot — Snapshot management

```bash
ke snapshot list                                 # List of snapshots (includes status/snapshotId; includes projectionRetain when the retention mark is set)
ke snapshot delete <snapshotId>                  # Delete a snapshot
ke snapshot retain-projection <snapshotId>       # Apply the projection-retention mark to a snapshot: projections of newer snapshots in the same group (tenant/source/domain/branch)
                                                # no longer remove its Neo4j projection (does not trigger a projection; requires an admin role)
ke snapshot retain-projection <snapshotId> --release   # Release the retention — clears the mark only; does not automatically rebuild or delete any projection
```

Purpose: when the "baseline" of a before/after data comparison and the candidate version from a later import come from the same repository (the same group),
projecting the candidate would remove the baseline's projection through supersession; applying the retention mark to the baseline first keeps it.

## project — Re-projecting Neo4j keyed projections (enterprise mode)

```bash
ke project <snapshotId...>                      # Re-projects the snapshots one by one, serially (POST /api/admin/maintenance/reproject); idempotent, safe to rerun
ke project <snapshotId...> --no-supersede       # Supersede on each run: this re-projection performs no supersession (does not remove the projections of older snapshots in the same group)
ke project <snapshotId...> --retain             # Retain per snapshot: applies the projection-retention mark to the snapshots in this batch before projecting them
```

## migrate / daemon / blueprint / analyzer — Enterprise-mode command family

See "Capabilities specific to enterprise mode" in [Enterprise mode](enterprise-mode.md).

## ui — Ontology visualization

See "Ontology visualization in personal mode (ke ui)" in [Import and snapshots](import-and-snapshots.md) (the local read-only Web UI of personal mode, http://localhost:3012 by default). ⚠ `ke serve` has been reduced to a notice-only stub (exit code 1); do not use it.
