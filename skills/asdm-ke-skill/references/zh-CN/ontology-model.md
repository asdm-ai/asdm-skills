# Ontology model / 本体模型

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/ontology-model.md) ｜ 中文

本页列出本体里的对象类型、链接与动作，以及它们的属性与 ID 前缀。

## 对象类型

| 类型 | 说明 | 典型属性 | ID 前缀 |
|------|------|---------|---------|
| Repository | 代码仓库 | name, path, language, commitHash, branch, fileCount, **analysisErrors** | `repo:` |
| Package | Java 包 | name, fullPath, visibility, classCount | `pkg:` |
| Class | 类/枚举 | name, type(class/enum), visibility, modifiers, lineCount, **description**, **isDataModel**, **dataModelType**, **tableName**, **dbTable** | `cls:` |
| Interface | 接口 | name, visibility, modifiers, methodSignatures, extendsInterfaceIds, lineCount, **description** | `intf:` |
| Method | 方法 | name, returnType, visibility, parameters, lineCount, **complexity**, **description**, **isTest**, **testType**, **isTestSetup**, **endpointInfo**, **lambdaCount** | `mtd:` |
| Dependency | 外部依赖 | name, version, scope(compile/test/runtime), source(maven/gradle) | `dep:` |
| **Table** | 数据库表 | name, schema, comment, engine, charset, primaryKey, columns(嵌套 ColumnInfo[]), sourceFile, matchedEntityClass, **fkDetails** | `table:` |
| **Mapper** | MyBatis Mapper 接口 | name, namespace, mappedTable, mappedEntityClass, resultMapId, sourceFile | `mapper:` |

> **以下属性**（表中以粗体标出）：
> - **Repository.analysisErrors**：分析错误记录（文件路径 + 错误信息 + 时间戳）
> - **Class.description**：类的 Javadoc 注释
> - **Class.isDataModel / dataModelType**：数据模型标识（JPA Entity / MongoDB Document / Record / Lombok Data / Immutable / **MyBatis POJO**）
> - **Interface.description**：接口的 Javadoc 注释
> - **Method.complexity**：复杂度指标（圈复杂度 / 分支数 / 循环数 / 最大嵌套深度 / 异常处理数 / 提前返回数 / 逻辑运算符数）
> - **Method.description**：方法的 Javadoc 注释
> - **Method.isTest / testType / isTestSetup**：测试方法标识（@Test / @ParameterizedTest / @BeforeEach 等）
> - **Method.endpointInfo**：API 端点信息（HTTP 方法 / 路径 / 框架 Spring|JAX-RS）
> - **Method.lambdaCount**：Lambda 表达式数量

> **前端对象类型**（前端 6 种对象类型——`.vue/.js/.ts/.jsx/.tsx` 源码分析；`.dart` 文件也产出 Module 与 Function）：
> - **Module**：前端模块（文件级）——id 形如 `mod:src/App.vue`；`filePath`、`importedModuleIds`（import 依赖）
> - **Component**：组件（Vue SFC / React 函数组件）——id 形如 `comp:UserList`；`moduleId`、`referencedComponentIds`（组件引用）、`usedStoreIds`（使用的 Store）
> - **Function**：前端函数——id 形如 `fn:src/api/user.ts:fetchUser`；`calledFunctionIds`（函数间调用）、`calledApiIds`（发起的 API 调用）
> - **Store**：状态管理（Vuex store / Vue2 选项式）——id 形如 `store:user`；`moduleId`、`moduleFilePath`
> - **Route**：路由（Vue Router）——id 形如 `route:/user/list`；`componentId`（渲染组件）、`parentId`（嵌套路由）
> - **ApiEndpoint**：后端 API 接口（前端 API 调用点，axios/fetch 等写的字面量路径，以及按操作名调用契约客户端、经契约翻回的方法与路径；还有 OpenAPI 契约里声明的操作）——id 形如 `api:GET:/user/list`；`method`/`path`/`url`、`operationId`（契约里的操作名，来自 OpenAPI 契约的接口才有）、`sourceFile`、`backendMethodId`（匹配到的后端方法）；`segments`（段化签名，跨仓匹配用）
> - **多仓聚合模式**：实体 ID 与路径带仓库名前缀（如 `mod:shop-web-ui/src/App.vue`、`mtd:shop-order-server/com...`）——跨仓身份隔离；快照内路径统一相对聚合根
> - **已知限制**：pinia setup-store 写法暂不覆盖；非 Vue/React 前端框架（Angular/Svelte）暂不支持；OpenAPI 契约导入只读契约 `paths` 下的操作、YAML 只支持契约文档的常用写法，写法不在支持范围的契约文件按「不是契约」跳过（不报错），仓库（聚合导入时为子仓）里没有前端源码文件时不读取契约；按操作名调用契约客户端的调用点（TypeScript / JavaScript、Vue 的 `<script>`、Dart；链可跨行）落边前核对接收者的声明类型，类型查不到时只对有区分度的操作名放行；Dart 只做最小解析（构造函数、局部函数、路由与状态管理不解析，调用关系按名字对应）

> **Table 与 Mapper 的属性**：
> - **Table**：DDL 解析的数据库表
>   - `primaryKey`：主键列（逗号分隔字符串，复合主键如 "menu_id,role_id"）
>   - `columns`：列定义数组（name / sqlType / isNullable / isPrimaryKey / isUnique / isForeignKey / isAutoIncrement / defaultValue / comment）
>   - `comment`：表注释
>   - `fkDetails`：外键明细（columnName / refTable / refColumn / name 约束名）
>   - `matchedEntityClass`：融合匹配的实体类名（JPA @Table 或 MyBatis resultMap；无匹配为 ""，即"孤儿表"）
> - **Mapper**：MyBatis Mapper XML 接口
>   - `namespace`：XML namespace（即 Mapper ID）
>   - `mappedTable` / `mappedEntityClass`：关联表与 POJO
>   - `resultMapId`：主 resultMap（如 BaseResultMap）
>   - `sourceFile`：XML 文件路径（定位 resultMap 列映射）
>   - Mapper 对象挂在它的 Java 接口对象之下：`link contains --src intf:<接口全限定名>` 返回该接口的全部方法与 `mapper:` 对象（两者全限定名相同，仅前缀不同）。从服务方法经 `calls` 走到 Mapper 接口的方法后，由此可到 Mapper 对象，再到表
> - **Class.tableName**：JPA `@Table(name=...)` 参数提取（MyBatis POJO 此属性为空）
> - **Class.dbTable**：导入时由 DDL / MyBatis 融合写回的映射表名（JPA 实体按 DDL 融合结果覆盖写；MyBatis POJO 在尚无值时由 resultMap 反查补上）。**`entityTable` / `entityOf` 链接按 `tableName` 或 `dbTable` 与表名全等建立**，JPA 与 MyBatis 实体都覆盖
> - **Class.dataModelType = "MyBatis POJO"**：无 @Entity 注解的 POJO 经 resultMap.type 反查识别

## 链接

| 链接 | 语义 | 方向 |
|------|------|------|
| contains | 层次包含 | Repository→Package→Class/Interface→Method；Interface→Mapper（MyBatis Mapper 对象挂在它的接口之下） |
| dependsOn | 包间依赖 | Package→Package（import 关系） |
| calls | 方法调用 | Method→Method（含 `ext:` 外部库虚拟对象） |
| calledBy | 被调用（反向） | Method→Method（谁调用了指定方法） |
| extends | 继承 | Class→Class / Interface→Interface |
| implements | 类实现接口 | Class→Interface |
| usesDependency | 使用依赖 | Package→Dependency |
| **fkReferences** | 外键引用 | Table→Table（DDL FOREIGN KEY；删除表的影响分析） |
| **mapperMapsTable** | Mapper 映射表 | Mapper→Table（MyBatis 数据访问层关联） |
| **mapperMapsEntity** | Mapper 映射实体 | Mapper→Class（resultMap.type 的 POJO） |
| **entityTable** / **entityOf** | 实体到表（正/反向） | Class→Table / Table→Class（实体类的 `tableName` 或 `dbTable` 与同一仓库内的表名全等；JPA 与 MyBatis 实体都覆盖） |
| **callsOutboundApi** / **calledByOutboundApi** | 出站调用（正/反向） | Method→Method（方法体里 `X.get("/路径/" + id)` 形态的 HTTP 调用，按路径段与 HTTP 方法配到后端端点方法；可用人工路由规则对齐前缀） |
| **sqlReferencesTable** / **tableReferencedBySql** | 内联 SQL 引用表（正/反向） | Method→Table / Table→Method（方法体里的内联 SQL 引用的表，SQL 里的表名与本仓库表结构里的表名相同才建立；只负责拼出 SQL 的片段方法与常量给出的 SQL 算到调用方、引用方的方法上） |
| **repositoryOfEntity** / **entityRepository** | 仓库接口对应实体（正/反向） | Interface→Class / Class→Interface（接口 `extends` 清单里仓库接口族父接口的第一个泛型实参所指的实体，在本仓库的类里按简单名找到才建立；同包优先，没有同包的时全仓只有一个同名类才认） |
| **defines** | 模块定义 | Module→Component/Function（文件内定义） |
| **imports / importedBy** | 模块导入（正/反向） | Module→Module（import 依赖 / 被谁引入） |
| **references / referencedBy** | 组件引用（正/反向） | Component→Component（模板引用 / 被谁引用） |
| **routesTo / routedBy** | 路由渲染（正/反向） | Route→Component（路由对应组件 / 组件被哪些路由渲染） |
| **usesStore / usedByStore** | Store 使用（正/反向） | Component→Store（组件使用哪些 Store / Store 被谁使用） |
| **apiToBackend / backendToApi** | 前后端链路（正/反向） | ApiEndpoint→Method（接口对应的后端方法 / 后端方法被哪些前端调用点使用） |

> **⚠ 链接方向说明（重要）**：`extends` 与 `implements` 是**单向链接**，只能从子类/实现类出发遍历到父类/接口（正向）。从接口或父类出发调用 `link implements --src intf:...` / `link extends --src cls:<父类>` 会返回**空数组**（接口与父类对象上没有反向链接字段，这与 `calls`/`calledBy` 的成对设计不同）。**反向查询（接口→实现类、父类→子类）必须用 `query Class --where` 按数组字段过滤**，详见[分析指南](analysis-guide.md)的「接口实现与继承关系查询」：
>
> ```bash
> # 接口 → 实现类（反查）
> ke query Class --where "implementsInterfaceIds=intf:com.example.UserService"
> # 父类 → 子类（被谁继承）
> ke query Class --where "extendsClassIds=cls:com.example.BaseController"
> ```

## 动作

| 动作 | 用途 | 守卫 |
|------|------|------|
| markReviewed | 标记类已 review（写 overlay 层，重建不丢） | classId 必须存在 |
| addNote | 给对象加注释（写 overlay 层，重建不丢） | objectId 必须存在；note 非空 |

> 构建/重建仓库快照不再走 `action`，统一用 `ke import start`（见[导入与快照](import-and-snapshots.md)）。
