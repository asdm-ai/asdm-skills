# Command reference / 命令参考

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/commands.md) ｜ 中文

本页逐个说明 `ke` 的查询、遍历与动作命令。执行之前先完成 `SKILL.md` 里的就绪检查与初始化。

> 以下命令中的 `$SKILL_DIR` 需替换为 Skill 目录的实际绝对路径（仅用于读取 `config.json` 快照固定配置）；个人版数据在默认数据目录 `~/.asdm/aos`，企业版数据在中心 server——均无需在命令中指定数据目录。
>
> **前置**：执行以下命令前，确保 CLI 已安装（见 `SKILL.md` 的「就绪检查」）且已完成初始化（见 `SKILL.md` 的「初始化流程」）。
>
> **⚠ 快照固定（重要）**：执行任何 query/link/action 前，先读取固定快照 ID 并附加 `--snapshot`（查询默认指向最近 complete 快照，多快照共存时会漂移到最新导入）：
>
> ```bash
> SNAPSHOT_ID=$(jq -r .snapshotId "$SKILL_DIR/config.json")
> ke query Package --all --snapshot "$SNAPSHOT_ID"
> ```
>
> 为简洁起见，下文部分示例省略 `--snapshot "$SNAPSHOT_ID"`——**agent 执行时应始终附加**。`import start/status/pause/resume`（按 jobId）、`ui`、`login/whoami` 不需要 `--snapshot`。

## query — 查询对象

```bash
# 查询所有包（⚠ 实际执行时始终附加 --snapshot "$SNAPSHOT_ID"，见上方快照固定规则）
ke query Package --all --snapshot "$SNAPSHOT_ID"

# 按条件过滤
ke query Class --where "visibility=public" --snapshot "$SNAPSHOT_ID"

# 人类可读格式
ke query Method --where "name=getUser" --snapshot "$SNAPSHOT_ID"

# 数据库表查询
ke query Table --all                          # 全部表（含列/主键/注释）
ke query Table --where "name=oms_cart_item"   # 单表结构（columns 嵌套数组）

# Mapper 查询
ke query Mapper --all                         # 全部 Mapper
ke query Mapper --where "name=OmsCartItemMapper"
ke query Mapper --where "mappedTable=oms_order"  # 反查表的数据访问层

# MyBatis POJO / JPA 实体查询
ke query Class --where "dataModelType=MyBatis POJO" --all
ke query Class --where "dataModelType=JPA Entity" --all
ke query Class --where "name=Loan"            # tableName（@Table 提取）与 dbTable（融合写回的映射表名）属性

# 前端对象查询
ke query Component --all                      # 全部组件
ke query Route --all                          # 路由清单
ke query Store --all                          # 状态管理 Store
ke query ApiEndpoint --where "backendMethodId" # 已匹配到后端的 API 调用点
ke query ApiEndpoint --all --where "operationId" --field "id,operationId,path,backendMethodId"  # 契约操作清单（来自仓库里的 OpenAPI 契约）
ke query ApiEndpoint --where "operationId=listUser" --field "id,operationId,path,backendMethodId"  # 按操作名查契约操作对应的路径与后端方法
ke count Module --where "fileType=dart"                                            # Dart 文件的模块
ke link calledBy --src "api:GET:/user/list" --field "id,filePath"  # 契约接口被哪个前端函数调用（按操作名调用契约客户端的函数也在其中）
```

### --where 过滤形态

```bash
# ① 等值：key=value（字符串严格相等 / 数组成员包含）
ke query Class --where "name=UserController"
ke query Method --where "isTest=true"

# ② 存在性：裸 key（字段非空即匹配——非 null/非空串/非空数组/非空对象）
ke query Method --where "endpointInfo"        # 有 API 端点的方法

# ③ 数字比较：key>N / >=N / <N / <=N（仅数字字段生效）
ke query Method --where "lineCount>100"
ke query Method --where "lambdaCount>0"

# ④ 包含：key~=value（字符串子串 / 数组任一成员 / 嵌套对象 JSON 序列化匹配）
ke query Class --where "name~=Controller"     # 名字含 Controller 的类
ke query Table --where "fkDetails~=m_client"  # 外键引用 m_client 的表

# 多条件 AND：逗号分隔（全角逗号，兼容）
ke query Method --where "isTest=false，lineCount>60"

# 嵌套路径（点号下钻）
ke query Method --where "endpointInfo.path=/user/list"
ke query Method --where "endpointInfo.segments~=user"
```

### --field 字段投影

```bash
# 只返回指定字段（id 强制保留且在首位；缺失字段统一 null；输出体积大幅缩减）
ke query Class --all --where "name~=Controller" --field "id,filePath"

# 投影字段在该类型上不存在时零命中 → 兜底返回全部属性
ke query Class --field "path"                 # Class 无 path 属性 → 返回全字段
```

## count — 统计对象数量

```bash
# 探测结果规模的零成本手段（单行 JSON 输出，避免 query --all 数 MB 膨胀上下文）
ke count Method --snapshot "$SNAPSHOT_ID"     # → {"type": "Method", "count": 320}
ke count Class --where "name~=Controller"     # 条件计数（--where 语法同 query）
ke count Method --where "endpointInfo"       # 后端接口识别度量：带接口信息的方法数（见[分析指南](analysis-guide.md)的「API 端点检测」）
```

## link — 遍历链接关系

```bash
# 仓库 → 包（⚠ 实际执行时始终附加 --snapshot "$SNAPSHOT_ID"，见上方快照固定规则）
ke link contains --src repo:my-project --snapshot "$SNAPSHOT_ID"

# 包 → 类
ke link contains --src pkg:com.example.controller --snapshot "$SNAPSHOT_ID"

# 方法调用链（方法 ID 带参数类型：先用 ke query Method --where "name=login" 取完整 ID）
ke link calls --src "mtd:com.example.UserService.login(:String)" --snapshot "$SNAPSHOT_ID"

# 反向调用链（谁调用了指定方法）
ke link calledBy --src "mtd:com.example.UserService.login(:String)" --snapshot "$SNAPSHOT_ID"

# 类继承（正向：类 → 父类）
ke link extends --src cls:com.example.AdminUserService

# 接口继承（正向：接口 → 父接口）
ke link extends --src intf:com.example.UserRepository

# 类实现的接口（正向：类 → 接口；⚠ --src 必须是 cls: 前缀，传 intf: 会返回空数组）
ke link implements --src cls:com.example.UserServiceImpl

# 反向：接口 → 实现类（⚠ 不能用 link implements 从 intf: 出发，必须用 query 反查）
ke query Class --where "implementsInterfaceIds=intf:com.example.UserService"

# 反向：父类 → 子类（被谁继承）
ke query Class --where "extendsClassIds=cls:com.example.BaseController"

# 包使用的依赖
ke link usesDependency --src pkg:com.example

# 数据库表外键引用（Table → Table）
ke link fkReferences --src table:m_loan

# Mapper → 表 / Mapper → POJO
ke link mapperMapsTable --src mapper:com.macro.mall.mapper.OmsCartItemMapper
ke link mapperMapsEntity --src mapper:com.macro.mall.mapper.OmsCartItemMapper

# 实体 → 表 / 表 → 实体（JPA 与 MyBatis 实体都覆盖）
ke link entityTable --src cls:com.macro.mall.model.OmsCartItem
ke link entityOf --src table:oms_cart_item

# 网关方法出站调用的后端接口 / 后端接口被哪些方法经出站调用访问（方法体里 client.get("/路径/" + id) 形态的 HTTP 调用）
ke link callsOutboundApi --src "mtd:shop-gateway/com.example.gateway.customer.SavingsController.openFixedDeposit(:FixedDepositRequest:ServerWebExchange)"
ke link calledByOutboundApi --src "mtd:fineract/org.apache.fineract.portfolio.client.api.ClientsApiResource.retrieveOne(:Long:UriInfo:boolean)"

# 服务方法里内联 SQL 引用的表 / 某张表被哪些方法的内联 SQL 引用（方法体里的 SQL 按表名对到本仓库表结构里的表）
ke link sqlReferencesTable --src "mtd:fineract/org.apache.fineract.portfolio.client.service.ClientIdentifierReadPlatformServiceImpl.retrieveClientIdentifiers(:Long)"
ke link tableReferencedBySql --src table:fineract/m_client

# 仓库接口管理的实体 / 某个实体的仓库接口（接口 extends JpaRepository<实体, …> 的第一个泛型实参，在本仓库的类里按名字找到）
ke link repositoryOfEntity --src "intf:fineract/org.apache.fineract.portfolio.client.domain.ClientIdentifierRepository"
ke link entityRepository --src "cls:fineract/org.apache.fineract.portfolio.client.domain.ClientIdentifier"

# Mapper 接口的方法清单 + 挂在它下面的 Mapper 对象（⚠ 前缀是 intf:，写成 cls: 会返回空数组）
ke link contains --src intf:com.macro.mall.mapper.OmsCartItemMapper

# 前端链接遍历（--field 投影缩减输出）
ke link references --src comp:UserList --field "id,name"       # 组件引用的子组件
ke link importedBy --src mod:src/api/user.ts                   # 谁引入了这个文件
ke link routesTo --src route:/user/list                        # 路由渲染的组件
ke link usedByStore --src store:user                           # 哪些组件用了该 Store
ke link apiToBackend --src "api:GET:/user/list"                # 前端调用点 → 后端方法
ke link backendToApi --src mtd:com.example.UserController.list # 后端方法 → 前端调用点
```

> **对象 ID 格式**：`table:<表名>`（如 `table:oms_cart_item`）、`mapper:<XML namespace>`（如 `mapper:com.macro.mall.mapper.OmsCartItemMapper`）、`cls:<全限定类名>`、`mtd:<全限定名>.<方法名>(:<参数类型>)`、前端对象 `mod:<文件路径>` / `comp:<组件名>` / `fn:<文件路径>:<函数名>` / `store:<名称>` / `route:<路由路径>` / `api:<METHOD>:<路径>`（多仓聚合模式下 ID 带仓库名前缀，如 `comp:shop-web-ui/UserList`）。方法 ID 带参数类型，如 `mtd:com.example.UserService.login(:String)`：先用 `ke query Method --where "name=<方法名>"` 取完整 ID，因为不带参数类型时 `link` 返回的是空数组而不是报错。

## action — 执行受控动作

```bash
# 单独导入 DDL（只解析 SQL，不扫描 Java 代码；输出表/FK/索引/错误统计）
ke import-ddl --sql-dir ./sql --dialect mysql   # --dialect mysql|postgresql

# 标记类已审查（写 overlay 层，重建快照不丢；--snapshot 指定标注作用的快照）
ke action markReviewed --params '{"classId":"cls:com.example.UserService"}' --snapshot "$SNAPSHOT_ID"

# 添加注释（写 overlay 层，重建快照不丢）
ke action addNote --params '{"objectId":"cls:com.example.UserService","note":"核心服务类"}' --snapshot "$SNAPSHOT_ID"
```

## import — 导入任务管理与增量刷新

见[导入与快照](import-and-snapshots.md)的「导入任务管理与增量刷新」（`import start/status/pause/resume`，支持 `--force`/`--base`/`--files`/`--no-ddl`/`--domain`）。

## login / whoami — 企业版身份命令

```bash
ke login <API-Key> --url http://<server-host>:3011   # API Key 登录（whoami 校验后落盘 0600）
ke whoami                                            # 身份回显 {tenantId, role}
```

## server — 连接管理

```bash
ke server connect --url <u> --token <API-Key>   # 连接（校验后落盘）
ke server status                                # 模式/URL/token 掩码/连通性复检
ke server disconnect                             # 断开回到本地模式
```

## snapshot — 快照管理

```bash
ke snapshot list                                 # 快照列表（含 status/snapshotId；带保留标记时含 projectionRetain）
ke snapshot delete <snapshotId>                  # 删除快照
ke snapshot retain-projection <snapshotId>       # 给快照打「投影保留」标记：之后同组（租户/源/域/分支）新快照的
                                                # 投影不再摘除它的 Neo4j 投影（不触发投影；需管理角色）
ke snapshot retain-projection <snapshotId> --release   # 取消保留——只清标记，不自动重建或删除任何投影
```

用途：数据前后对比的「基线」与后续导入的候选版本来自同一个仓（同组）时，候选一投影，
基线的投影就会被新旧替换摘掉；先给基线打保留标记即可保住它。

## project — Neo4j 键控投影补投（企业版）

```bash
ke project <snapshotId...>                      # 逐快照串行重投（POST /api/admin/maintenance/reproject），幂等可重跑
ke project <snapshotId...> --no-supersede       # 逐次覆盖：本次补投不做新旧替换（不摘同组更旧快照的投影）
ke project <snapshotId...> --retain             # 按快照保留：投影前先给本批快照打投影保留标记
```

## migrate / daemon / blueprint / analyzer — 企业版命令族

见[企业版模式](enterprise-mode.md)的「企业版专属能力」。

## ui — 本体可视化

见[导入与快照](import-and-snapshots.md)的「本体可视化」（个人版本地只读 Web UI，默认 http://localhost:3012）。⚠ `ke serve` 已迁移为提示桩（退出码 1），勿用。
