# Analysis guide / 分析指南

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/analysis-guide.md) ｜ 中文

本页按场景给出常用的工作流与分析办法，末尾列出技术限制。

## 通用工作流

1. **确保 CLI 安装**：检查 `ke` 可用，未安装则自动安装
2. **初始化**：按「初始化流程」确定模式（`ke server status`）——个人版检查 `$SKILL_DIR/config.json`（快照固定配置），不存在则提示「构建本体」；企业版确认登录态（`ke whoami`）与角色，并确认服务器快照
3. **读取快照 ID**：从 `$SKILL_DIR/config.json` 读取 `snapshotId` 作为 `$SNAPSHOT_ID`
4. **概览仓库**：`ke query Repository --all --snapshot "$SNAPSHOT_ID"` + `ke query Package --all --snapshot "$SNAPSHOT_ID"`
5. **逐层下钻**：`link contains` 从 Repository → Package → Class → Method
6. **分析关系**：用 `link calls/calledBy/extends/implements/dependsOn/usesDependency`（⚠ `extends`/`implements` 仅正向；反向查实现类/子类用 `query Class --where`，见「接口实现与继承关系查询」）
7. **分析数据库**（如有 DDL）：`query Table` 表结构 → `link fkReferences` 外键 → `link entityTable` / `link entityOf` 实体 ↔ 表 → `query Mapper` 数据访问层（Mapper 对象可由 `link contains --src intf:<Mapper 接口全名>` 取到）→ `link mapperMapsTable/mapperMapsEntity` ORM 映射
8. **回写结论**：`action markReviewed` + `action addNote`（跨会话保留；企业版 readonly-user 档不可用）

## 大型仓库策略（> 500 文件）

1. **避免全量输出**：`query --all` 在万级对象仓库输出可能很大，优先用 `--where` 过滤与 jq 聚合
2. **用 query 缩小范围**：先 `query Package --all` 了解模块，再 `query Class --where "packageId=pkg:..."` 定位
3. **用 link 逐层下钻**：只获取当前关注层级的数据
4. **用 --where 过滤**：默认仅返回前 50 条
5. **构建大仓库用步进导入管线**：`import start` 支持暂停/恢复与进度观测（`import status <jobId>`）；fineract 量级仓库建议 `NODE_OPTIONS=--max-old-space-size=8192`

## 变更影响分析

修改某个方法后，用 `calledBy` 反向追踪所有上游调用者：

```bash
# 查看谁调用了该方法
ke link calledBy --src "mtd:com.example.UserService.login(:String)"

# 再递归查看上游的上游
ke link calledBy --src "mtd:com.example.AuthController.authenticate(:String)"
```

`calls` 链接返回的结果中，`isExternal: true` 的对象表示外部库方法调用（如 Spring/Hutool），`externalClassName` 字段为外部库全限定类名。

## 接口实现与继承关系查询

回答"某接口有哪些实现类"/"某类被谁继承"这类**反向查询**。`implements`/`extends` 是单向链接（只能从实现类/子类正向遍历），反向查询必须用 `query Class --where` 按 Class 的数组字段过滤：

| 查询意图 | 命令 |
|---------|------|
| 接口 → 实现类（"谁实现了这个接口？"） | `query Class --where "implementsInterfaceIds=intf:<接口全限定名>"` |
| 类 → 实现的接口（正向） | `link implements --src cls:<类全限定名>` |
| 父类 → 子类（"被谁继承？"） | `query Class --where "extendsClassIds=cls:<父类全限定名>"` |
| 类 → 父类（正向） | `link extends --src cls:<类全限定名>` |
| 接口 → 父接口（正向） | `link extends --src intf:<接口全限定名>` |
| 接口 → 方法清单（"DAO 接口定义了哪些方法？"） | `link contains --src intf:<接口全限定名>` |

**标准两步流程**（用户通常只知道接口/父类的简名，需先取完整 ID）：

```bash
# ① 按简名查接口，取完整 ID（含包名）
ke query Interface --where "name=OmsCartItemService"
# → id: "intf:com.macro.mall.portal.service.OmsCartItemService"

# ② 用完整 ID 反查实现类
ke query Class --where "implementsInterfaceIds=intf:com.macro.mall.portal.service.OmsCartItemService"
# → cls:com.macro.mall.portal.service.impl.OmsCartItemServiceImpl

# 父类反查同理
ke query Class --where "extendsClassIds=cls:com.macro.mall.model.PmsProduct"
```

**机制与注意事项**：

- `Class.implementsInterfaceIds` / `Class.extendsClassIds` 是 ID 数组，`--where` 对数组字段做**成员精确匹配**（全等，非子串），不会误匹配同名前缀的接口
- 带 `--where` 的查询返回**全部匹配结果**（不受默认 50 条截断限制）
- ⚠ `link implements --src intf:...` 与 `link extends --src cls:<父类>` 返回空数组是**设计行为**（Interface/父类对象上无反向链接字段），不是"没有实现类"。判断依据：反向一律走 `query Class --where`
- 接口 ID 若不确定，先 `query Interface --where "name=<简名>"`；子类查询同理先 `query Class --where "name=<简名>"` 取父类完整 ID

## 代码复杂度分析

识别高复杂度方法，优先进行 code review 和重构：

```bash
# 查询所有方法并按圈复杂度排序（需配合 jq）
ke query Method --all | jq '[.[] | select(.complexity != null) | {name, cc: .complexity.cyclomaticComplexity, depth: .complexity.maxNestingDepth}] | sort_by(-.cc) | .[0:20]'

# 查看特定方法的复杂度详情
ke query Method --where "name=processOrder"
# 返回结果中 complexity 字段包含：cyclomaticComplexity, branchCount, loopCount, maxNestingDepth, exceptionHandlerCount, earlyReturnCount, logicalOperatorCount
```

## 测试方法识别

识别项目中的测试方法和测试生命周期方法：

```bash
# 查询所有 @Test 方法
ke query Method --all | jq '[.[] | select(.isTest == true)]'

# 查询测试 setup 方法（@BeforeEach/@AfterEach 等）
ke query Method --all | jq '[.[] | select(.isTestSetup == true)]'

# 按测试类型分类（UnitTest / IntegrationTest）
ke query Method --all | jq '[.[] | select(.isTest == true) | .testType] | group_by(.) | map({type: .[0], count: length})'
```

## API 端点检测

识别项目中的所有 API 端点（Spring MVC + JAX-RS）：

```bash
# 查询所有 API 端点方法
ke query Method --all | jq '[.[] | select(.endpointInfo != null) | {name, method: .endpointInfo.httpMethod, path: .endpointInfo.path, framework: .endpointInfo.framework}]'

# 按 HTTP 方法分类
ke query Method --all | jq '[.[] | select(.endpointInfo != null) | .endpointInfo.httpMethod] | group_by(.) | map({method: .[0], count: length})'

# 仅查看 JAX-RS 端点
ke query Method --all | jq '[.[] | select(.endpointInfo.framework == "JAX-RS")]'
```

**后端接口识别度量**——"后端能认出多少个接口"是一个随时能查的数：带接口信息（`endpointInfo`——HTTP 方法、路径、框架，覆盖 Spring MVC 与 JAX-RS）的方法对象数。普通方法和只有字节码的补充方法没有接口信息，不计入。报告、售前答疑、版本升级前后的对比都用这一个数；统计端点的 `endpointMethodCount` 字段与它同口径。

```bash
# 只取这一个数（不拉取对象明细；个人版、企业版都可用）
ke count Method --where "endpointInfo" --snapshot "$SNAPSHOT_ID"
# → {"type": "Method", "count": 246}

# 企业版也可从统计端点取同一个数（服务端直接计数，不传输对象明细）
curl -s -H "Authorization: Bearer $AOS_SERVER_TOKEN" \
  "$AOS_SERVER_URL/api/ontology/stats?snapshotId=$SNAPSHOT_ID" | jq '.endpointMethodCount'
```

**断链原因分类**——"前端调用的接口连不上后端时，断在哪一环"：没连上后端方法（`backendMethodId` 为空）的接口对象按四类原因计数，四类之和就是断链接口数，每个接口恰好归入一类。`pathUnmatched` 路径未匹配（其余三类之外的断链，含对上多个后端方法而未连的）；`methodMismatch` 方法不一致（路径对得上，请求方法都不同）；`missingGatewayRule` 缺少网关规则（与某个后端接口只在开头多出或缺少若干段——补一条人工路由规则就能配上）；`backendUnrecognized` 后端接口未识别（快照里一个带路径段的后端接口都没有）。对照的是快照里全部已识别的后端接口，不重新匹配、不改变任何边；Java 出站调用里没配上的部分不落库，不在统计内。这个数只有企业版服务端的统计端点提供——个人版没有对应的命令行入口。

```bash
# 企业版：四类断链原因各多少个
curl -s -H "Authorization: Bearer $AOS_SERVER_TOKEN" \
  "$AOS_SERVER_URL/api/ontology/stats?snapshotId=$SNAPSHOT_ID" | jq '.breakReasonCounts'
# → {"pathUnmatched":2,"methodMismatch":0,"missingGatewayRule":121,"backendUnrecognized":0}
```

## 数据模型识别

识别项目中的数据模型类（JPA Entity / Record / Lombok 等）：

```bash
# 查询所有数据模型类
ke query Class --all | jq '[.[] | select(.isDataModel == true) | {name, type: .dataModelType}]'

# 按数据模型类型分类
ke query Class --all | jq '[.[] | select(.isDataModel == true) | .dataModelType] | group_by(.) | map({type: .[0], count: length})'

# 仅查看 JPA Entity
ke query Class --all | jq '[.[] | select(.dataModelType == "JPA Entity")]'
```

## 数据库表结构查询

查询数据库表、列、主键、注释与复合主键：

```bash
# 全部表（数量与清单）
ke query Table --all | jq '[.[].name] | length'
ke query Table --all | jq '[.[].name] | sort'

# 单表结构（列/类型/注释/主键）
ke query Table --where "name=oms_cart_item"

# 列级明细（jq 展开 columns）
ke query Table --where "name=oms_cart_item" | jq '.[0].columns | map({name, sqlType, comment, isPrimaryKey, isNullable})'

# 复合主键表（primaryKey 为逗号分隔字符串，如 "menu_id,role_id"）
ke query Table --all | jq '[.[] | select((.primaryKey | split(",") | length) > 1) | {name, primaryKey}]'

# 孤儿表（无任何实体映射的表，如纯查找表/调度框架表）
ke query Table --all | jq '[.[] | select(.matchedEntityClass == "") | .name]'
# 核对单表：按链接反查实体类，返回空数组即无实体映射
ke link entityOf --src table:xxx
```

## 外键关系与跨表影响分析

追踪表间外键引用，分析删表/改表的影响面：

```bash
# 正向：这张表引用了哪些表
ke link fkReferences --src table:m_loan

# 外键明细（列名/引用表/引用列/约束名）
ke query Table --where "name=m_loan" | jq '.[0].fkDetails'

# 反向：谁引用了这张表（删表影响分析；全量表按 fkDetails.refTable 过滤）
ke query Table --all | jq '[.[] | select(.fkDetails[]?.refTable == "m_client") | {name, refs: [.fkDetails[] | select(.refTable == "m_client") | .columnName]}]'
```

## 实体 ↔ 表映射与列补全

实体类与数据库表的映射查询（JPA 与 MyBatis 实体都覆盖；含审计字段补全）：

```bash
# 实体对应的表 / 表对应的实体（链接）
ke link entityTable --src cls:org.apache.fineract.portfolio.loanaccount.domain.Loan   # → table:m_loan
ke link entityOf --src table:m_loan                                                     # → cls:org.apache.fineract.portfolio.loanaccount.domain.Loan

# 实体映射的表名字段：@Table(name=...) 提取的 tableName，或导入时由 DDL / MyBatis 融合写回的 dbTable
ke query Class --where "name=Loan" | jq '.[0] | {tableName, dbTable}'   # → {"tableName":"m_loan","dbTable":"m_loan"}

# 有映射表名的全部实体（⚠ 非实体类的 tableName 是空字符串而不是缺失，不能用 != null 判断）
ke query Class --all | jq '[.[] | select((.tableName // "") != "" or (.dbTable // "") != "") | {name, tableName, dbTable}]'

# 审计字段对照（Java 基类字段 vs DDL 补全列）
ke query Class --where "name=AbstractAuditable"
ke query Table --where "name=m_loan" | jq '.[0].columns | map(select(.name | test("created|modified")) | .name)'
```

## MyBatis POJO / Mapper 数据访问层分析

MyBatis 项目的数据模型与数据访问层查询：

```bash
# MyBatis POJO（无 @Entity 注解但被 resultMap 引用的类）
ke query Class --where "dataModelType=MyBatis POJO" --all | jq '[.[].name] | length'

# Mapper 全景（namespace/关联表/POJO/resultMap/XML 路径）
ke query Mapper --all | jq '[.[] | {name, mappedTable, mappedEntityClass, resultMapId}]'

# 反查：某张表的数据访问层（表 → Mapper → POJO）
ke query Mapper --where "mappedTable=oms_order"

# 另一种走法：按链接查——表 → 实体，实体 → 表
ke link entityOf --src table:oms_cart_item                      # → cls:com.macro.mall.model.OmsCartItem
ke link entityTable --src cls:com.macro.mall.model.OmsCartItem  # → table:oms_cart_item

# Mapper 接口的方法清单 + 挂在它下面的 Mapper 对象（⚠ 前缀是 intf:，写成 cls: 会返回空数组）
ke link contains --src intf:com.macro.mall.mapper.OmsCartItemMapper

# Mapper → 表 / Mapper → POJO 链接遍历
ke link mapperMapsTable --src mapper:com.macro.mall.mapper.OmsCartItemMapper
ke link mapperMapsEntity --src mapper:com.macro.mall.mapper.OmsCartItemMapper

# 数据访问层覆盖率（有映射的表 / 全部表）
ke query Mapper --all | jq '[.[] | select(.mappedTable != "")] | length'
ke query Table --all | jq 'length'
```

## 全栈链路追踪

从 HTTP 入口贯穿到数据库表（Controller → Service → Mapper → Table）：

```bash
# ① 定位 Controller 方法（Method ID 含参数签名）
ke query Method --where "name=add" --all | jq '[.[] | select(.id | test("OmsCartItemController")) | .id]'

# ② Controller → Service 调用
ke link calls --src "mtd:com.macro.mall.portal.controller.OmsCartItemController.add(:OmsCartItem)"

# ③ Service 接口 → 实现类（按 implementsInterfaceIds 精确反查，无需猜测实现类名）
ke query Interface --where "name=OmsCartItemService" | jq '.[0].id'   # → "intf:com.macro.mall.portal.service.OmsCartItemService"
ke query Class --where "implementsInterfaceIds=intf:com.macro.mall.portal.service.OmsCartItemService"

# ④ 实现类 → Mapper（实现类方法的 calls 含 Mapper 方法）
ke link calls --src "mtd:com.macro.mall.portal.service.impl.OmsCartItemServiceImpl.add(:OmsCartItem)"

# ⑤ Mapper → 表
ke link mapperMapsTable --src mapper:com.macro.mall.mapper.OmsCartItemMapper

# ⑥ 表结构（关键列）
ke query Table --where "name=oms_cart_item"
```

## 数据库 schema 变更影响分析

DDL 变更前的影响面评估（变更影响分析在数据库一侧的延伸）：

```bash
# 1. 当前列与约束
ke query Table --where "name=oms_order"

# 2. 变更影响代码面（表 → Mapper → POJO）
ke query Mapper --where "mappedTable=oms_order"   # sourceFile 定位 XML
ke query Mapper --where "mappedTable=oms_order" | jq '.[0] | {mappedEntityClass, resultMapId, sourceFile}'

# 3. 关联实体类（需同步修改的 Java 类）
ke query Class --where "name=OmsOrder"
```

## Javadoc / 方法说明查询

获取方法和类的文档注释：

```bash
# 查看方法的 Javadoc
ke query Method --where "name=getUser"
# 返回结果中的 description 字段包含 Javadoc 内容

# 查看类的 Javadoc
ke query Class --where "name=UserService"
# 返回结果中的 description 字段包含类级 Javadoc

# 查询所有有 Javadoc 的方法
ke query Method --all | jq '[.[] | select(.description != "") | {name, description}]'
```

## 技术限制

- 查询为内存视图全表过滤（O(n)），无索引；超大仓库（fineract 量级）导入建议 `NODE_OPTIONS=--max-old-space-size=8192`
- 并发导入受单活跃 job 互斥约束（冲突返回 `conflict`）；`markReviewed`/`addNote` 写 overlay 层，重建不丢
- 个人版 CLI 直连本地 SQLite 库（默认 `~/.asdm/aos`），不依赖后端进程在线；企业版薄客户端仅经 REST 访问 server（零本地数据库依赖）
- **MySQL 存储轨（`--storage mysql`）为企业版服务端能力**，由中心 aos-server 承载——客户端不需要（也不应）配置 MySQL
- **个人版本地模式仅支持内置 softwareEng 蓝图域**；多蓝图/多域为企业版模式能力（`--domain`）
- `.class only` 方法（仅有字节码、无源码）的 `complexity`/`description`/`isTest`/`endpointInfo`/`lambdaCount` 等属性为 `null` 或默认值
- 增量导入需 `--base` + `--files` 显式指定父快照与变更文件集；缺省为全量解析
- **DDL 方言**：一键导入（`import start`）与服务端上传管线的 DDL 步骤**按文件自动识别方言**——命中 pg_dump 或 PostgreSQL 特征的 `.sql` 文件按 postgresql 解析，其余按 mysql；`import-ddl --dialect mysql|postgresql` 可显式指定。PostgreSQL 方言已按 pg_dump 导出形态验证（CREATE TABLE / ALTER TABLE / CREATE INDEX、默认值、表与列注释 `COMMENT ON`、标识列）；序列、存储过程、函数、触发器、视图不解析（MySQL 的 DELIMITER 存储过程块自动跳过）；Oracle/SQLServer 方言为后续改进项
- **MyBatis 仅解析 XML 映射文件**（resultMap / 动态 SQL 表名引用 / 嵌套 association-collection）；MyBatis-Plus 注解 SQL（@TableName/@TableId）不在 XML 中，暂不覆盖
- **Liquibase changelog XML**（变更日志型 DDL）不在快照解析范围（后续版本预留）
- 融合冲突记录（类型冲突/FK 冲突）为构建期诊断数据，不在快照对象中；类型冲突以 DDL 为准，FK 冲突以 JPA @ManyToOne 为准
- **企业版鉴权**：API Key 一次性签发（服务端只存 sha256 哈希）；吊销即刻全 API 401；key 泄露风险下优先吊销重签而非改 server

