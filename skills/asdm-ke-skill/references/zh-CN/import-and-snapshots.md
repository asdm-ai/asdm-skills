# Import and snapshots / 导入与快照

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/import-and-snapshots.md) ｜ 中文

本页讲数据目录、怎样确认本体已经构建或接入、导入任务的管理与增量刷新、个人版的本体可视化，以及前端分析与多仓聚合。构建本体与固定快照的基本做法见 `SKILL.md` 的「初始化流程」与「快照固定」。

## 个人版（本地模式）与数据目录

CLI 无需任何环境变量或参数即可工作。本体数据统一存储在**默认数据目录 `~/.asdm/aos`**（首次命令自动创建并初始化），多仓库/多快照共用同一个 SQLite 库：

```
~/.asdm/aos/
├── config.json      # ASDM KE 命令行自身的存储配置（CLI 自动生成；企业版连接态含 backend.{kind,url,token}，0600）
├── data/
│   └── aos.db       # SQLite 库（全部仓库的全部快照）
└── logs/jobs/       # 导入事件日志
```

```bash
# 直接使用默认数据目录
ke query Repository --all
```

> **位置覆盖（可选）**：`AOS_DATA_DIR` 环境变量或 `--snapshot-dir <path>` 可重定向数据目录（如测试隔离）；正常使用无需设置。

## 检查是否已构建/已接入

**在执行任何查询前，agent 应先确认数据面就绪，并读取固定快照 ID**：

```bash
SKILL_DIR="<代码库根目录>/.codebuddy/skills/asdm-ke-skill"
if [ ! -f "$SKILL_DIR/config.json" ]; then
  echo "⚠️ 尚未构建本体（Skill 目录无 config.json 快照固定配置）。请对我说「构建本体」以生成本体快照。"
  exit 1
fi

# 读取固定快照 ID
SNAPSHOT_ID=$(jq -r .snapshotId "$SKILL_DIR/config.json" 2>/dev/null || echo "")
if [ -z "$SNAPSHOT_ID" ]; then
  # config.json 存在但缺 snapshotId：从快照列表取最近 complete 并回写
  SNAPSHOT_ID=$(ke snapshot list | jq -r '[.snapshots[] | select(.status == "complete")][-1].snapshotId')
  echo "{\"snapshotId\": \"$SNAPSHOT_ID\"}" > "$SKILL_DIR/config.json"
fi
```

或直接尝试查询，CLI 会输出友好错误提示：
```
错误：无法加载本体引擎——no completed snapshot for domain softwareEng
  请先导入仓库：ke import start --repo <path>
```

**当看到此错误时，agent 应主动提示用户**：「尚未构建本体，请对我说「构建本体」以生成本体快照。」（企业版：先 `ke server status` 确认连接与登录，再确认服务器上是否已有快照——`ke snapshot list`。）

## 导入任务管理与增量刷新

`ke import` 命令族（构建本体即 `import start`，本章节为进阶用法）：

```bash
# 查看任务状态（当前步骤 + 游标 + 各步骤耗时 + 快照统计）
ke import status <jobId>

# 暂停（批边界优雅退出）/ 恢复（游标接续重放，幂等）
ke import pause <jobId>
ke import resume <jobId>

# 代码变更后强制重建（同仓库重复导入幂等跳过，不会重建）
ke import start --repo <仓库绝对路径> --force

# 增量导入（继承父快照，只重分析变更文件集；未变对象零重写）
ke import start --repo <仓库绝对路径> --base <父快照ID> --files "src/main/java/A.java,src/main/java/B.java"

# 跳过 DDL 导入（纯源码+字节码口径，不生成 Table/fkReferences）
ke import start --repo <仓库绝对路径> --no-ddl

# 按域导入（企业版——导入本租户已注册并激活的蓝图域；分析段按域经 registry 装配）
ke import start --repo <仓库绝对路径> --domain <domainId>
```

**要点**：

- **`--repo` 必须传绝对路径**：sourceId 取自路径 basename（`import start` 不解析相对路径）——传 `.` 会产生 `sourceId="."`，多个仓库互相冲突（命中同一五元组被幂等跳过，数据不导入）；同一仓库混用 `.` 与绝对路径也会产生两套快照。agent 用 `$(pwd)` 或已解析的绝对路径传入
- **幂等**：同仓库同版本重复 `import start` → `status: "skipped"`（五元组：租户/域/sourceId=仓库目录名/sourceVersion/analyzerVersion）；`--commit <v>` 可指定源版本标识
- **`--force` 重建时 overlay 保留**：`markReviewed`/`addNote` 的标注写在 overlay 层，重建快照不丢失
- **`--domain` 边界**：本地 SQLite 模式（个人版）仅支持内置 `softwareEng` 域——传其他域被拒绝（exit 1 + 企业版指引）；企业版模式下域需先注册并激活（`ke blueprint list` 查看已注册域与激活态）
- **`start` 输出**：JSON 含 `jobId`/`snapshotId`/`objectCount`/`linkCount` 与分型统计（class/interface/method/table/mapper count）
- **快照固定的更新时机**：`--force` 重建命中同五元组，snapshotId 不变，无需更新 `$SKILL_DIR/config.json`；增量导入或 `--commit <v>` 新版本导入会生成新 snapshotId——完成后应将新 ID 写回 `config.json`，后续查询切换到新快照
- **超大仓库**（fineract 量级）：建议 `NODE_OPTIONS=--max-old-space-size=8192` 执行导入
- **企业版单活跃任务**：同一 server 同时只允许一个活跃导入 job（409 `JOB_CONFLICT`）——等待其完成或暂停后再试


## 个人版的本体可视化（ke ui）

```bash
# 启动本地只读 Web 宿主（默认端口 3012——避开 aos-server 的 3011）
ke ui
# 浏览器打开 http://localhost:3012
```

**要点**：

- **构建完成后主动提示**：agent 完成本体构建后，应提示用户「可运行 `ke ui` 在浏览器查看本体图谱」
- `ke ui` 为前台进程（Ctrl+C 退出）；读取默认数据目录 `~/.asdm/aos` 的 SQLite 库（与查询命令同一数据源）；**只读浏览**——导入不在 UI 发起，用 `ke import start`
- ⚠ **server 连接态下 `ke ui` 被禁用**（防 split-brain）——企业版浏览走 Web UI
- ⚠ **`ke serve` 已废弃**（任何调用打印迁移提示并以退出码 1 终止）——本地可视化一律用 `ke ui`

## 前端本体分析与多仓聚合

### 单仓前端项目

前端项目（或含前端代码的全栈仓库）的构建入口与后端一致——`import start` 自动检测 `.vue/.js/.ts/.jsx/.tsx/.dart` 文件并纳入分析（与 DDL/MyBatis 自动检测同一机制，无前端文件零影响）：

```bash
# 全栈仓库（Java + 前端）或纯前端仓库
ke import start --repo "$REPO_ROOT"
```

前端 6 种对象（Module/Component/Function/Store/Route/ApiEndpoint）与后端对象共存于同一快照；全栈仓库内前端 API 调用点自动与后端 Controller 方法匹配（`apiToBackend` 链接）。

**OpenAPI 契约导入**：仓库里放有 OpenAPI 契约文件（`.yaml` / `.yml` / `.json`，顶层带 `openapi` 或 `swagger` 版本号与 `paths`）时，导入会读取契约，契约里声明的每个接口操作（路径模板 × HTTP 方法）进入 ApiEndpoint，并带操作名 `operationId`（契约没写操作名时为空串）。前端调用点与契约操作的方法、路径都相同时合并为一个对象；契约操作与前端调用点用同一套严格阶梯匹配找后端方法。契约随前端源码分析一并导入——仓库（多仓聚合导入时为该子仓）里没有前端源码文件时不读取契约；写法不在支持范围内的契约文件按「不是契约」跳过，导入不报错。前端按操作名调用契约生成的客户端时（写法 `client.user.listUser(query)`——接收者.分组.操作名，代码里没有路径），导入按操作名把调用点对回契约操作，记入所在函数的 `calledApiIds`（`calls` 链接，`link calledBy --src api:...` 可从接口反查调用它的函数）；识别范围是 `.ts` / `.tsx` / `.js` / `.jsx` 文件、Vue 单文件组件的 `<script>` 与 `.dart` 文件；链可跨行（断在点号前）。**落边前核对接收者的声明类型**：界面层调仓库接口的同名方法（如 `scope.state.user.listUser(…)`）不是契约调用——沿调用链查到分组成员的类型，是契约客户端类（类里同名方法的方法体写着契约路径）才落边；类型查得到但不是的不落边；类型查不到时只对有区分度的操作名放行（不在 login / list / get 这类通用动词清单里，并且是多词驼峰或长度不小于 10）。

**Dart 最小解析**：仓库里有 `.dart` 文件时，导入用轻量的词法分析认文件、导入、类、方法、调用（不引入 Dart 语法库，不做类型检查）。每个 `.dart` 文件是一个 Module（`fileType` 为 `dart`，`exportNames` 列出库外可见的顶层声明）；类的方法（含 getter、静态方法、抽象方法）与顶层函数各是一个 Function，id 写法与 JS/TS 相同——`fn:<文件路径>:<方法名>`，同一文件里同名时带类名（`_LoginPageState.build`）；`import` 建立 `imports` 链接（相对路径与自有包的 `package:` 写法）；调用关系按名字对应，只在同一种语言之内（TypeScript/JavaScript 的函数与 Dart 的函数不互连），私有名（下划线开头）只连同一个文件。不解析构造函数、setter、operator、局部函数、enum 的成员、路由与状态管理；`.dart_tool` 目录不扫描。Dart 的类方法多、生成代码里同名方法也多，调用关系边里有噪音——查的时候结合文件路径看。

**Java 出站调用识别**：Java 方法体里经 HTTP 客户端访问后端的调用，只要路径以字符串字面量开头——被调方法名是 HTTP 动词（`get` / `post` / `put` / `delete` / `patch`），第一个实参是以 `/` 开头的字符串字面量或以它开头的加号拼接（接收者与方法名可以不在同一行，Lambda 里的调用算所在方法的）——导入时就会认出来，路径归一成带 `{参数}` 的模板（`"/clients/" + clientId + "/accounts"` → `/clients/{clientId}/accounts`），再按与前端调用点相同的口径（路径逐段相等、HTTP 方法相同，可用人工路由规则对齐前缀）配到后端端点方法：配上的记在所在方法的 `outboundApiMethodIds` 上，建立 `callsOutboundApi`（方法 → 后端端点方法）与反向的 `calledByOutboundApi`。多仓聚合导入时先配本子仓的后端接口，再配其他子仓。测试方法与测试源码目录下的方法不提取；`String.format`、URI 构造器拼出来的路径不识别；不看接收者的类型，同形的 Map 调用也会被识别，配不上后端接口时不落边。

**Java 内联 SQL 表引用识别**：后端把 SQL 直接写在方法里（经 JdbcTemplate、JdbcClient 或原生查询执行）时，导入会把方法体里的 SQL 文本（字符串字面量，含加号拼接与文本块）中引用的表名认出来，在本仓库的表结构里按表名（不分大小写）找到表，记在所在方法的 `sqlTableIds` 上，建立 `sqlReferencesTable`（方法 → 表）与反向的 `tableReferencedBySql`——调用链由此可以从服务方法走到数据表。取的是完整的 SQL 语句（有查询或写入关键字且出现 `from` / `into` / `update` / `join`；写在执行调用里的直接认，先赋给局部变量的要有原生 SQL 的形态——星号、下划线命名的表或列、反引号）。同一文件里只负责拼出 SQL 的片段方法（返回类型是 String、自己不执行 SQL，如 `RowMapper.schema()`，`select` 写在调用方）给出的片段，以及方法里引用的 `static final String` 常量给出的 SQL，都归到调用方、引用方的方法上；同名的片段方法按接收者的声明类型区分，区分不出的不连。逗号分隔的多张表逐个都取；子查询、公用表表达式、系统目录不算表；JPQL 里的实体名不算表。只在同一个仓库的表结构里找，表结构里没有的表名不写。测试方法与测试源码目录下的方法不提取；上下文不明的片段里单词表名（如 `office`）不取；表名靠变量拼出来的取不到。

**Java JPA 仓库接口识别**：后端经 Spring Data 的仓库接口写数据时，接口在自己的 `extends` 清单里用泛型实参写明所管理的实体（如 `interface ClientIdentifierRepository extends JpaRepository<ClientIdentifier, Long>`）。导入时认出仓库接口族的父接口（`JpaRepository`、`JpaSpecificationExecutor`、`CrudRepository`、`ListCrudRepository`、`PagingAndSortingRepository`、`ListPagingAndSortingRepository`、`ReadOnlyRepository`——按简单名认，写在继承清单的任一位置都算），取它的第一个泛型实参作实体，在本仓库的类里按简单名找到实体（同包优先；没有同包的时，全仓只有一个同名类才认），记在接口的 `repositoryEntityId` 上，建立 `repositoryOfEntity`（接口 → 实体）与反向的 `entityRepository`——写路径的调用链由此可以从仓库接口走到实体，再经 `entityTable` 走到数据表。第一个泛型实参是接口自己声明的类型变量时不取；只按简单名认不出 Spring Data 的标记接口 `Repository`；项目自己的泛型仓库接口的子接口（仓库接口族写在父接口自己的清单里）不识别；同名类有多个又没有同包的不落边；实体类只有字节码、没有源码时不落边。

> **进度观察**：导入进度行中的 `[parse:frontend]` 即前端分析步骤（有前端文件时出现；无前端文件的项目自动跳过，零影响）。

### 多仓聚合工作区

工作区根目录下有多个独立 git 子仓（前端库 + 一个或多个后端库）时，直接以聚合根为 `--repo`——自动逐子仓隔离分析后合并为统一快照：

```bash
# 聚合工作区（如 shop-workspace/ 下有 shop-web-ui/ + shop-order-server/ + shop-shared-server/）
ke import start --repo /path/to/workspace-root
```

要点：

- **跨仓身份隔离**：合并时全部实体 ID 带仓库名前缀（`cls:shop-order-server/com...` / `mod:shop-web-ui/src/App.vue`），同包名同 ID 的 fork 仓对象共存不丢；快照内路径统一相对聚合根（`Repository.path` 即仓库名）
- **跨仓前后端匹配**：前端子仓的 ApiEndpoint（含 OpenAPI 契约里声明的操作）自动对全部后端子仓跑严格阶梯匹配；多后端同签名（fork 仓）歧义不连，独有路径跨仓命中
- **进度判断**：导入结果 JSON 的 `crossRepoApiMatch` 统计（`matched/total/crossRepoMatched/ruleMatched`）

### 人工路由规则（网关路径差异）

前端声称的 API 路径与后端 controller 路径隔着多层网关改写时，自动匹配无法命中——人工规则文件声明端到端映射（"前端路径以 X 开头时，后端最终收到的前缀是 Y"）：

```json
// 文件位置：{仓库或聚合根}/.asdm/aos/aos-gateway-routes.json（存在即自动加载；
// 也可 import start --route-rules <file> 显式指定）
{
  "pairs": [
    {
      "frontend": "shop-web-ui",
      "backends": ["shop-order-server"],
      "routes": [
        { "prefix": "/ddm", "rewriteTo": "/" },
        { "prefix": "/gw-api", "rewriteTo": "/v2/api" }
      ]
    },
    { "frontend": "litemall", "basePath": "/admin" }
  ]
}
```

- `frontend`/`backends` 为仓库名（目录名）；`backends` 声明后匹配候选限定为这些后端库（多后端库防漏连/错连）
- `basePath`（可选）：统一基础路径——前端 HTTP 客户端给所有请求加的前缀（如 axios 的 `baseURL`），一条覆盖该前端的全部接口，不必按路径首段逐条写；可用 `ke routes suggest --repo <导入根>` 探查仓库并生成规则建议
- `rewriteTo: "/"` 即剥除该前缀（与 nginx `proxy_pass` 尾斜杠语义一致）
- 规则仅在严格阶梯匹配未命中时参与重试（阶梯 5）；改写只发生在匹配过程内部，`ApiEndpoint.path` 保留前端原始路径
- 网关规则变更后需同步更新规则文件并重建快照

### 已知限制（前端）

- **pinia setup-store 写法暂不覆盖**（`defineStore` 组合式 API）；Vuex store 正常提取
- 前端框架支持 Vue2/Vue3（含 Vuex/Vue Router）与 React（含 hooks）；Angular/Svelte 暂不支持；Dart（Flutter）只做最小解析——构造函数、局部函数、路由与状态管理不解析，调用关系按名字对应（同名方法多，边里有噪音）
- 渐进式管线（`--base` 增量/服务模式分析段）下前端 API 的 backendMethodId 留空（匹配归全量 fuse 路径——`import start` 本地全量即含）

