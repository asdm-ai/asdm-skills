# Ontology model / 本体模型

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/ontology-model.md)

This page lists the object types, links and actions in the ontology, together with their attributes and ID prefixes.

## Object types

| Type | Description | Typical attributes | ID prefix |
|------|------|---------|---------|
| Repository | Code repository | name, path, language, commitHash, branch, fileCount, **analysisErrors** | `repo:` |
| Package | Java package | name, fullPath, visibility, classCount | `pkg:` |
| Class | Class/enum | name, type(class/enum), visibility, modifiers, lineCount, **description**, **isDataModel**, **dataModelType**, **tableName**, **dbTable** | `cls:` |
| Interface | Interface | name, visibility, modifiers, methodSignatures, extendsInterfaceIds, lineCount, **description** | `intf:` |
| Method | Method | name, returnType, visibility, parameters, lineCount, **complexity**, **description**, **isTest**, **testType**, **isTestSetup**, **endpointInfo**, **lambdaCount** | `mtd:` |
| Dependency | External dependency | name, version, scope(compile/test/runtime), source(maven/gradle) | `dep:` |
| **Table** | Database table | name, schema, comment, engine, charset, primaryKey, columns(nested ColumnInfo[]), sourceFile, matchedEntityClass, **fkDetails** | `table:` |
| **Mapper** | MyBatis Mapper interface | name, namespace, mappedTable, mappedEntityClass, resultMapId, sourceFile | `mapper:` |

> **The following attributes** (marked in bold in the table):
> - **Repository.analysisErrors**: analysis error records (file path + error message + timestamp)
> - **Class.description**: Javadoc comment of the class
> - **Class.isDataModel / dataModelType**: data model marker (JPA Entity / MongoDB Document / Record / Lombok Data / Immutable / **MyBatis POJO**)
> - **Interface.description**: Javadoc comment of the interface
> - **Method.complexity**: complexity metrics (cyclomatic complexity / branch count / loop count / maximum nesting depth / exception handler count / early-return count / logical operator count)
> - **Method.description**: Javadoc comment of the method
> - **Method.isTest / testType / isTestSetup**: test method marker (@Test / @ParameterizedTest / @BeforeEach, etc.)
> - **Method.endpointInfo**: API endpoint info (HTTP method / path / framework Spring|JAX-RS)
> - **Method.lambdaCount**: number of lambda expressions

> **Front-end object types** (six front-end object types — analysis of `.vue/.js/.ts/.jsx/.tsx` source; `.dart` files also produce Module and Function):
> - **Module**: front-end module (file level) — id shaped like `mod:src/App.vue`; `filePath`, `importedModuleIds` (import dependency)
> - **Component**: component (Vue SFC / React function component) — id shaped like `comp:UserList`; `moduleId`, `referencedComponentIds` (component references), `usedStoreIds` (stores used)
> - **Function**: front-end function — id shaped like `fn:src/api/user.ts:fetchUser`; `calledFunctionIds` (function-to-function calls), `calledApiIds` (API calls made)
> - **Store**: state management (Vuex store / Vue2 options API) — id shaped like `store:user`; `moduleId`, `moduleFilePath`
> - **Route**: route (Vue Router) — id shaped like `route:/user/list`; `componentId` (rendered component), `parentId` (nested route)
> - **ApiEndpoint**: backend API endpoint (a front-end API call site: literal paths written with axios/fetch and the like, plus the methods and paths reached by calling the contract client by operation name and mapped back through the contract; also the operations declared in an OpenAPI contract) — id shaped like `api:GET:/user/list`; `method`/`path`/`url`, `operationId` (the operation name in the contract, present only for endpoints from an OpenAPI contract), `sourceFile`, `backendMethodId` (the matched backend method); `segments` (segmented signature, used for cross-repo matching)
> - **Multi-repo aggregate mode**: entity IDs and paths carry a repository-name prefix (e.g. `mod:shop-web-ui/src/App.vue`, `mtd:shop-order-server/com...`) — cross-repo identity isolation; paths within a snapshot are uniformly relative to the aggregate root
> - **Known limitations**: the pinia setup-store style is not covered yet; front-end frameworks other than Vue/React (Angular/Svelte) are not supported yet; OpenAPI contract import reads only the operations under the contract `paths`, and YAML supports only the common ways of writing a contract document — a contract file written outside the supported range is skipped as "not a contract" (no error is raised), and the contract is not read when the repository (a sub-repo under aggregate import) contains no front-end source files; for call sites that invoke the contract client by operation name (TypeScript / JavaScript, Vue `<script>`, Dart; the chain may span lines), the receiver's declared type is checked before the edge is written, and when the type cannot be resolved only operation names that are distinguishing are allowed through; Dart gets minimal parsing only (constructors, local functions, routing and state management are not parsed; call relationships are matched by name)

> **Attributes of Table and Mapper**:
> - **Table**: database table parsed from DDL
>   - `primaryKey`: primary key columns (comma-separated string; a composite key such as "menu_id,role_id")
>   - `columns`: array of column definitions (name / sqlType / isNullable / isPrimaryKey / isUnique / isForeignKey / isAutoIncrement / defaultValue / comment)
>   - `comment`: table comment
>   - `fkDetails`: foreign-key details (columnName / refTable / refColumn / name constraint name)
>   - `matchedEntityClass`: entity class name from the fusion match (JPA @Table or MyBatis resultMap; "" when there is no match, i.e. an "orphan table")
> - **Mapper**: MyBatis Mapper XML interface
>   - `namespace`: XML namespace (i.e. the Mapper ID)
>   - `mappedTable` / `mappedEntityClass`: the associated table and POJO
>   - `resultMapId`: primary resultMap (e.g. BaseResultMap)
>   - `sourceFile`: XML file path (locates the resultMap column mapping)
>   - The Mapper object hangs under its Java interface object: `link contains --src intf:<fully qualified interface name>` returns all methods of that interface plus the `mapper:` object (the two have the same fully qualified name and differ only in prefix). After walking from a service method via `calls` to a Mapper interface method, you can go from there to the Mapper object and then to the table
> - **Class.tableName**: extracted from the JPA `@Table(name=...)` argument (empty for MyBatis POJOs)
> - **Class.dbTable**: the mapped table name written back at import time by DDL / MyBatis fusion (JPA entities are overwritten with the DDL fusion result; MyBatis POJOs are filled in by resultMap reverse lookup when no value exists yet). **The `entityTable` / `entityOf` links are created on an exact match between `tableName` or `dbTable` and the table name**, covering both JPA and MyBatis entities
> - **Class.dataModelType = "MyBatis POJO"**: a POJO without the @Entity annotation, identified by reverse lookup through resultMap.type

## Links

| Link | Semantics | Direction |
|------|------|------|
| contains | containment | Repository→Package→Class/Interface→Method; Interface→Mapper (the MyBatis Mapper object hangs under its interface) |
| dependsOn | package dependency | Package→Package (import relationship) |
| calls | method call | Method→Method (including `ext:` external-library virtual objects) |
| calledBy | called-by (reverse) | Method→Method (who called the given method) |
| extends | inheritance | Class→Class / Interface→Interface |
| implements | a class implements an interface | Class→Interface |
| usesDependency | dependency usage | Package→Dependency |
| **fkReferences** | foreign-key reference | Table→Table (DDL FOREIGN KEY; impact analysis of dropping a table) |
| **mapperMapsTable** | maps a table | Mapper→Table (MyBatis data access layer association) |
| **mapperMapsEntity** | maps an entity | Mapper→Class (the POJO from resultMap.type) |
| **entityTable** / **entityOf** | entity-to-table (forward / reverse) | Class→Table / Table→Class (the entity class's `tableName` or `dbTable` exactly equals a table name in the same repository; covers both JPA and MyBatis entities) |
| **callsOutboundApi** / **calledByOutboundApi** | outbound call (forward / reverse) | Method→Method (an HTTP call in the method body shaped like `X.get("/path/" + id)`, matched to a backend endpoint method by path segment and HTTP method; manual route rules can be used to align prefixes) |
| **sqlReferencesTable** / **tableReferencedBySql** | inline-SQL table reference (forward / reverse) | Method→Table / Table→Method (tables referenced by inline SQL in the method body; created only when a table name in the SQL is identical to a table name in this repository's table structure; fragment methods that merely assemble the SQL, and SQL supplied by constants, are attributed to the calling, referencing method) |
| **repositoryOfEntity** / **entityRepository** | repository interface to entity (forward / reverse) | Interface→Class / Class→Interface (the entity pointed to by the first generic argument of the repository-interface family parent in the interface's `extends` list, created only when it is found by simple name among the classes of this repository; the same package takes priority, and when there is none in the same package it is recognized only if exactly one class with that name exists in the whole repository) |
| **defines** | module definition | Module→Component/Function (defined within the file) |
| **imports / importedBy** | module import (forward / reverse) | Module→Module (import dependency / who imports it) |
| **references / referencedBy** | component reference (forward / reverse) | Component→Component (template reference / who references it) |
| **routesTo / routedBy** | route rendering (forward / reverse) | Route→Component (the component a route maps to / which routes render a component) |
| **usesStore / usedByStore** | store usage (forward / reverse) | Component→Store (which stores a component uses / who uses a store) |
| **apiToBackend / backendToApi** | front-end-to-back-end linkage (forward / reverse) | ApiEndpoint→Method (the backend method for an endpoint / which front-end call sites use a backend method) |

> **⚠ Link direction (important)**: `extends` and `implements` are **one-way links** and can only be traversed from a subclass/implementing class to the parent class/interface (forward). Calling `link implements --src intf:...` / `link extends --src cls:<parent class>` from an interface or parent class returns an **empty array** (interface and parent-class objects carry no reverse link field, unlike the paired design of `calls`/`calledBy`). **Reverse queries (interface → implementing class, parent class → subclass) must use `query Class --where` with a filter on the array field**; see "Interface implementations and inheritance queries" in the [analysis guide](analysis-guide.md):
>
> ```bash
> # Interface → implementing class (reverse lookup)
> ke query Class --where "implementsInterfaceIds=intf:com.example.UserService"
> # Parent class → subclass (who extends it)
> ke query Class --where "extendsClassIds=cls:com.example.BaseController"
> ```

## Actions

| Action | Purpose | Guard |
|------|------|------|
| markReviewed | Marks a class as reviewed (written to the overlay layer; survives a rebuild) | classId must exist |
| addNote | Adds a note to an object (written to the overlay layer; survives a rebuild) | objectId must exist; note must be non-empty |

> Building or rebuilding a repository snapshot no longer goes through `action`; use `ke import start` for that (see [Import and snapshots](import-and-snapshots.md)).
