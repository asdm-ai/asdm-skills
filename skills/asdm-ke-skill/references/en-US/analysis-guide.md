# Analysis guide / 分析指南

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/analysis-guide.md)

This page lists common workflows and analysis methods by scenario, with the technical limits at the end.

## General workflow

1. **Make sure the CLI is installed**: check that `ke` is available; if it is not installed, it is installed automatically
2. **Initialize**: follow the "Initialization flow" section of `SKILL.md` to determine the mode (`ke server status`) — in personal mode check `$SKILL_DIR/config.json` (pinned snapshot configuration) and, if it does not exist, prompt to "build the ontology"; in enterprise mode confirm the login state (`ke whoami`) and the role, and confirm the server snapshot
3. **Read the snapshot ID**: read `snapshotId` from `$SKILL_DIR/config.json` as `$SNAPSHOT_ID`
4. **Get an overview of the repository**: `ke query Repository --all --snapshot "$SNAPSHOT_ID"` + `ke query Package --all --snapshot "$SNAPSHOT_ID"`
5. **Drill down layer by layer**: `link contains` from Repository → Package → Class → Method
6. **Analyze relationships**: use `link calls/calledBy/extends/implements/dependsOn/usesDependency` (⚠ `extends`/`implements` are forward-only; to find implementing classes/subclasses in reverse, use `query Class --where`, see "Interface implementations and inheritance queries")
7. **Analyze the database** (if DDL is available): `query Table` for table structures → `link fkReferences` for foreign keys → `link entityTable` / `link entityOf` for entity ↔ table → `query Mapper` for the data access layer (Mapper objects can be retrieved with `link contains --src intf:<fully qualified Mapper interface name>`) → `link mapperMapsTable/mapperMapsEntity` for ORM mappings
8. **Write conclusions back**: `action markReviewed` + `action addNote` (persisted across sessions; not available to the `readonly-user` role in enterprise mode)

## Strategy for large repositories (> 500 files)

1. **Avoid full output**: `query --all` can produce very large output in repositories with tens of thousands of objects; prefer `--where` filters and jq aggregation
2. **Narrow the scope with query**: first run `query Package --all` to understand the modules, then `query Class --where "packageId=pkg:..."` to locate classes
3. **Drill down layer by layer with link**: fetch only the data for the level currently in focus
4. **Filter with --where**: by default only the first 50 results are returned
5. **Build large repositories with the stepped import pipeline**: `import start` supports pause/resume and progress observation (`import status <jobId>`); for fineract-scale repositories, `NODE_OPTIONS=--max-old-space-size=8192` is recommended

## Change-impact analysis

After modifying a method, use `calledBy` to trace all upstream callers in reverse:

```bash
# See who calls this method
ke link calledBy --src "mtd:com.example.UserService.login(:String)"

# Then recursively look at the callers of the callers
ke link calledBy --src "mtd:com.example.AuthController.authenticate(:String)"
```

Among the results returned by the `calls` link, objects with `isExternal: true` represent external library method calls (such as Spring/Hutool), and the `externalClassName` field holds the fully qualified class name in the external library.

## Interface implementations and inheritance queries

Answer **reverse queries** such as "which classes implement this interface" / "which classes extend this class". `implements`/`extends` are one-way links (they can only be traversed forward from the implementing class/subclass), so a reverse query must filter on the array fields of Class with `query Class --where`:

| Query intent | Command |
|---------|------|
| Interface → implementing classes ("who implements this interface?") | `query Class --where "implementsInterfaceIds=intf:<fully qualified interface name>"` |
| Class → implemented interfaces (forward) | `link implements --src cls:<fully qualified class name>` |
| Parent class → subclasses ("who extends it?") | `query Class --where "extendsClassIds=cls:<fully qualified parent class name>"` |
| Class → parent class (forward) | `link extends --src cls:<fully qualified class name>` |
| Interface → parent interface (forward) | `link extends --src intf:<fully qualified interface name>` |
| Interface → method list ("which methods does this DAO interface define?") | `link contains --src intf:<fully qualified interface name>` |

**Standard two-step procedure** (the user usually knows only the simple name of the interface/parent class, so the full ID must be fetched first):

```bash
# ① Look up the interface by simple name and take the full ID (with package name)
ke query Interface --where "name=OmsCartItemService"
# → id: "intf:com.macro.mall.portal.service.OmsCartItemService"

# ② Use the full ID to find the implementing classes in reverse
ke query Class --where "implementsInterfaceIds=intf:com.macro.mall.portal.service.OmsCartItemService"
# → cls:com.macro.mall.portal.service.impl.OmsCartItemServiceImpl

# The same applies to reverse lookup of subclasses
ke query Class --where "extendsClassIds=cls:com.macro.mall.model.PmsProduct"
```

**Mechanism and notes**:

- `Class.implementsInterfaceIds` / `Class.extendsClassIds` are ID arrays, and `--where` performs an **exact member match** on array fields (strict equality, not substring matching), so interfaces with the same name prefix are not matched by mistake
- Queries with `--where` return **all matching results** (not subject to the default 50-result truncation)
- ⚠ `link implements --src intf:...` and `link extends --src cls:<parent class>` returning an empty array is **by design** (Interface/parent class objects have no reverse link fields); it does not mean "there are no implementing classes". Rule of thumb: always use `query Class --where` for reverse queries
- If the interface ID is uncertain, first run `query Interface --where "name=<simple name>"`; likewise for subclass queries, first run `query Class --where "name=<simple name>"` to get the full ID of the parent class

## Code complexity analysis

Identify high-complexity methods and prioritize them for code review and refactoring:

```bash
# Query all methods and sort by cyclomatic complexity (requires jq)
ke query Method --all | jq '[.[] | select(.complexity != null) | {name, cc: .complexity.cyclomaticComplexity, depth: .complexity.maxNestingDepth}] | sort_by(-.cc) | .[0:20]'

# View the complexity details of a specific method
ke query Method --where "name=processOrder"
# The complexity field in the returned result contains: cyclomaticComplexity, branchCount, loopCount, maxNestingDepth, exceptionHandlerCount, earlyReturnCount, logicalOperatorCount
```

## Test method identification

Identify the test methods and test lifecycle methods in a project:

```bash
# Query all @Test methods
ke query Method --all | jq '[.[] | select(.isTest == true)]'

# Query test setup methods (@BeforeEach/@AfterEach, etc.)
ke query Method --all | jq '[.[] | select(.isTestSetup == true)]'

# Group by test type (UnitTest / IntegrationTest)
ke query Method --all | jq '[.[] | select(.isTest == true) | .testType] | group_by(.) | map({type: .[0], count: length})'
```

## API endpoint detection

Identify all API endpoints in a project (Spring MVC + JAX-RS):

```bash
# Query all API endpoint methods
ke query Method --all | jq '[.[] | select(.endpointInfo != null) | {name, method: .endpointInfo.httpMethod, path: .endpointInfo.path, framework: .endpointInfo.framework}]'

# Group by HTTP method
ke query Method --all | jq '[.[] | select(.endpointInfo != null) | .endpointInfo.httpMethod] | group_by(.) | map({method: .[0], count: length})'

# View only JAX-RS endpoints
ke query Method --all | jq '[.[] | select(.endpointInfo.framework == "JAX-RS")]'
```

**Back-end API identification metric** — "how many APIs can the back end recognize" is a number that can be queried at any time: the count of method objects that carry API endpoint information (`endpointInfo` — HTTP method, path, framework, covering Spring MVC and JAX-RS). Ordinary methods and bytecode-only supplementary methods have no API endpoint information and are not counted. Use this single number for reports, pre-sales Q&A, and before/after comparisons across version upgrades; the `endpointMethodCount` field of the stats endpoint uses the same basis of calculation.

```bash
# Fetch only this number (does not pull object details; available in both personal mode and enterprise mode)
ke count Method --where "endpointInfo" --snapshot "$SNAPSHOT_ID"
# → {"type": "Method", "count": 246}

# In enterprise mode the same number can also be fetched from the stats endpoint (counted directly on the server, no object details are transferred)
curl -s -H "Authorization: Bearer $AOS_SERVER_TOKEN" \
  "$AOS_SERVER_URL/api/ontology/stats?snapshotId=$SNAPSHOT_ID" | jq '.endpointMethodCount'
```

**Break reason classification** — "when an API called by the front end cannot be connected to the back end, which link is broken": API objects that are not connected to a back-end method (`backendMethodId` is empty) are counted under four reasons, and the four counts add up to the number of broken-chain APIs, with each API falling into exactly one category. `pathUnmatched`: path not matched (broken chains other than the remaining three categories, including those that match multiple back-end methods but are not connected); `methodMismatch`: method mismatch (the path matches, but the request methods all differ); `missingGatewayRule`: missing gateway rule (the API differs from a back-end API only by having a few extra or missing leading segments — adding one manual route rule makes it match); `backendUnrecognized`: back-end API not recognized (the snapshot has no recognized back-end API with path segments at all). The comparison is against all recognized back-end APIs in the snapshot, without re-matching or changing any edges; unmatched Java outbound calls are not persisted and are not included in the count. This number is provided only by the stats endpoint of the enterprise-mode server — personal mode has no corresponding command-line entry point.

```bash
# Enterprise mode: how many APIs fall under each of the four break reasons
curl -s -H "Authorization: Bearer $AOS_SERVER_TOKEN" \
  "$AOS_SERVER_URL/api/ontology/stats?snapshotId=$SNAPSHOT_ID" | jq '.breakReasonCounts'
# → {"pathUnmatched":2,"methodMismatch":0,"missingGatewayRule":121,"backendUnrecognized":0}
```

## Data model identification

Identify the data model classes in a project (JPA Entity / Record / Lombok, etc.):

```bash
# Query all data model classes
ke query Class --all | jq '[.[] | select(.isDataModel == true) | {name, type: .dataModelType}]'

# Group by data model type
ke query Class --all | jq '[.[] | select(.isDataModel == true) | .dataModelType] | group_by(.) | map({type: .[0], count: length})'

# View only JPA Entity classes
ke query Class --all | jq '[.[] | select(.dataModelType == "JPA Entity")]'
```

## Database table structure queries

Query database tables, columns, primary keys, comments, and composite primary keys:

```bash
# All tables (count and list)
ke query Table --all | jq '[.[].name] | length'
ke query Table --all | jq '[.[].name] | sort'

# Structure of a single table (columns/types/comments/primary key)
ke query Table --where "name=oms_cart_item"

# Column-level details (expand columns with jq)
ke query Table --where "name=oms_cart_item" | jq '.[0].columns | map({name, sqlType, comment, isPrimaryKey, isNullable})'

# Tables with composite primary keys (primaryKey is a comma-separated string, e.g. "menu_id,role_id")
ke query Table --all | jq '[.[] | select((.primaryKey | split(",") | length) > 1) | {name, primaryKey}]'

# Orphan tables (tables with no entity mapping, such as pure lookup tables / scheduler framework tables)
ke query Table --all | jq '[.[] | select(.matchedEntityClass == "") | .name]'
# Verify a single table: look up the entity class in reverse via the link; an empty array means there is no entity mapping
ke link entityOf --src table:xxx
```

## Foreign key relationships and cross-table impact analysis

Trace foreign key references between tables and analyze the impact of dropping or altering a table:

```bash
# Forward: which tables does this table reference
ke link fkReferences --src table:m_loan

# Foreign key details (column name / referenced table / referenced column / constraint name)
ke query Table --where "name=m_loan" | jq '.[0].fkDetails'

# Reverse: who references this table (drop-table impact analysis; for all tables, filter by fkDetails.refTable)
ke query Table --all | jq '[.[] | select(.fkDetails[]?.refTable == "m_client") | {name, refs: [.fkDetails[] | select(.refTable == "m_client") | .columnName]}]'
```

## Entity ↔ table mapping and column completion

Query the mapping between entity classes and database tables (covers both JPA and MyBatis entities, including audit field completion):

```bash
# Table for an entity / entity for a table (links)
ke link entityTable --src cls:org.apache.fineract.portfolio.loanaccount.domain.Loan   # → table:m_loan
ke link entityOf --src table:m_loan                                                     # → cls:org.apache.fineract.portfolio.loanaccount.domain.Loan

# Table-name fields of an entity mapping: the tableName extracted from @Table(name=...), or dbTable written back by DDL / MyBatis fusion at import time
ke query Class --where "name=Loan" | jq '.[0] | {tableName, dbTable}'   # → {"tableName":"m_loan","dbTable":"m_loan"}

# All entities with a mapped table name (⚠ for non-entity classes tableName is an empty string rather than missing, so != null must not be used as the test)
ke query Class --all | jq '[.[] | select((.tableName // "") != "" or (.dbTable // "") != "") | {name, tableName, dbTable}]'

# Audit field comparison (Java base class fields vs DDL-completed columns)
ke query Class --where "name=AbstractAuditable"
ke query Table --where "name=m_loan" | jq '.[0].columns | map(select(.name | test("created|modified")) | .name)'
```

## MyBatis POJO / Mapper data access layer analysis

Query the data model and data access layer of a MyBatis project:

```bash
# MyBatis POJOs (classes without the @Entity annotation but referenced by a resultMap)
ke query Class --where "dataModelType=MyBatis POJO" --all | jq '[.[].name] | length'

# Mapper overview (namespace / mapped table / POJO / resultMap / XML path)
ke query Mapper --all | jq '[.[] | {name, mappedTable, mappedEntityClass, resultMapId}]'

# Reverse lookup: the data access layer for a table (table → Mapper → POJO)
ke query Mapper --where "mappedTable=oms_order"

# Another route: query via links — table → entity, entity → table
ke link entityOf --src table:oms_cart_item                      # → cls:com.macro.mall.model.OmsCartItem
ke link entityTable --src cls:com.macro.mall.model.OmsCartItem  # → table:oms_cart_item

# Method list of a Mapper interface + the Mapper objects attached to it (⚠ the prefix is intf:; using cls: returns an empty array)
ke link contains --src intf:com.macro.mall.mapper.OmsCartItemMapper

# Mapper → table / Mapper → POJO link traversal
ke link mapperMapsTable --src mapper:com.macro.mall.mapper.OmsCartItemMapper
ke link mapperMapsEntity --src mapper:com.macro.mall.mapper.OmsCartItemMapper

# Data access layer coverage (tables with a mapping / all tables)
ke query Mapper --all | jq '[.[] | select(.mappedTable != "")] | length'
ke query Table --all | jq 'length'
```

## Full-stack trace

Trace from the HTTP entry point all the way through to the database table (Controller → Service → Mapper → Table):

```bash
# ① Locate the Controller method (the Method ID includes the parameter signature)
ke query Method --where "name=add" --all | jq '[.[] | select(.id | test("OmsCartItemController")) | .id]'

# ② Controller → Service call
ke link calls --src "mtd:com.macro.mall.portal.controller.OmsCartItemController.add(:OmsCartItem)"

# ③ Service interface → implementing class (exact reverse lookup by implementsInterfaceIds, no need to guess the implementing class name)
ke query Interface --where "name=OmsCartItemService" | jq '.[0].id'   # → "intf:com.macro.mall.portal.service.OmsCartItemService"
ke query Class --where "implementsInterfaceIds=intf:com.macro.mall.portal.service.OmsCartItemService"

# ④ Implementing class → Mapper (the calls of the implementing class's methods include Mapper methods)
ke link calls --src "mtd:com.macro.mall.portal.service.impl.OmsCartItemServiceImpl.add(:OmsCartItem)"

# ⑤ Mapper → table
ke link mapperMapsTable --src mapper:com.macro.mall.mapper.OmsCartItemMapper

# ⑥ Table structure (key columns)
ke query Table --where "name=oms_cart_item"
```

## Database schema change-impact analysis

Assess the impact before a DDL change (an extension of change-impact analysis to the database side):

```bash
# 1. Current columns and constraints
ke query Table --where "name=oms_order"

# 2. Code affected by the change (table → Mapper → POJO)
ke query Mapper --where "mappedTable=oms_order"   # sourceFile locates the XML
ke query Mapper --where "mappedTable=oms_order" | jq '.[0] | {mappedEntityClass, resultMapId, sourceFile}'

# 3. Related entity classes (Java classes that must be changed in sync)
ke query Class --where "name=OmsOrder"
```

## Javadoc / method description queries

Get the documentation comments of methods and classes:

```bash
# View the Javadoc of a method
ke query Method --where "name=getUser"
# The description field in the returned result contains the Javadoc content

# View the Javadoc of a class
ke query Class --where "name=UserService"
# The description field in the returned result contains the class-level Javadoc

# Query all methods that have Javadoc
ke query Method --all | jq '[.[] | select(.description != "") | {name, description}]'
```

## Technical limits

- Queries are full-table filters over an in-memory view (O(n)) with no indexes; for very large repositories (fineract scale), `NODE_OPTIONS=--max-old-space-size=8192` is recommended for import
- Concurrent imports are subject to the single-active-job mutual exclusion (a conflict returns `conflict`); `markReviewed`/`addNote` write to the overlay layer and survive a rebuild
- In personal mode the CLI talks directly to the local SQLite database (default `~/.asdm/aos`) and does not depend on a back-end process being online; in enterprise mode the thin client accesses the server only through REST (zero local database dependency)
- **The MySQL storage track (`--storage mysql`) is an enterprise-mode server capability** hosted by the central aos-server — clients do not need to (and should not) configure MySQL
- **Local mode of the Personal Edition supports only the built-in softwareEng blueprint domain**; multiple blueprints/domains is an Enterprise Edition capability (`--domain`)
- For `.class only` methods (bytecode only, no source), attributes such as `complexity`/`description`/`isTest`/`endpointInfo`/`lambdaCount` are `null` or default values
- Incremental import requires `--base` + `--files` to explicitly specify the parent snapshot and the set of changed files; the default is full parsing
- **DDL dialect**: the DDL step of one-command import (`import start`) and of the server-side upload pipeline **detects the dialect automatically per file** — `.sql` files that match pg_dump or PostgreSQL characteristics are parsed as postgresql, and the rest as mysql; `import-ddl --dialect mysql|postgresql` can specify it explicitly. The PostgreSQL dialect has been verified against the pg_dump export form (CREATE TABLE / ALTER TABLE / CREATE INDEX, default values, table and column comments via `COMMENT ON`, identity columns); sequences, stored procedures, functions, triggers, and views are not parsed (MySQL DELIMITER stored procedure blocks are skipped automatically); Oracle/SQLServer dialects are future improvements
- **MyBatis: only XML mapping files are parsed** (resultMap / dynamic SQL table name references / nested association-collection); MyBatis-Plus annotation SQL (@TableName/@TableId) is not in XML and is not covered yet
- **Liquibase changelog XML** (changelog-style DDL) is outside the snapshot parsing scope (reserved for a later version)
- Fusion conflict records (type conflicts / FK conflicts) are build-time diagnostic data and are not part of snapshot objects; on a type conflict the DDL wins, and on an FK conflict the JPA @ManyToOne wins
- **Enterprise-mode authentication**: API keys are issued once (the server stores only the sha256 hash); revoking takes effect immediately with 401 across all APIs; if a key leaks, revoke and re-issue rather than changing the server

