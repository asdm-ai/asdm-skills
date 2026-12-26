---
name: asdm-ke-skill
description: "Query the code ontology of Java and front-end repositories with the ASDM KE command line (ke; ASDM Knowledge Engine): packages, classes, interfaces, methods, call chains and reverse call chains, change-impact analysis, inheritance and interface implementations, database tables, foreign keys, entity-table mapping, MyBatis mappers, JPA repository interfaces, and front-end components, routes, stores and API call sites. Use when the user asks about the structure of a project, who calls a method, what a change affects, which methods are tests, API endpoints, data models or complex methods exist, or asks to build or refresh the ontology, browse it or connect to a team server. The skill has no command line of its own: it guides the agent and needs the separately installed ke CLI 0.3.16 or later (not published on npm; install it with the command copied from the KE Personal Edition page of the ASDM Account Center at https://account.asdm.ai or from an enterprise console)."
license: Apache-2.0
compatibility: "Requires ke 0.3.16 or later (the command line of ASDM KE, not published on npm: copy its install command from the KE Personal Edition page of the ASDM Account Center at https://account.asdm.ai after signing up, or from the console of an enterprise deployment), Node.js 18 or later, and a Java (Maven or Gradle) or front-end (Vue, React, TypeScript, Dart) repository or a multi-repository workspace. The agent runs it from a shell and reads and writes config.json in the directory of the skill."
metadata:
  author: asdm-ai
  version: "0.1.20261226-2"
allowed-tools: Bash(ke:*), Bash(npm ls:*), Bash(npm uninstall:*), Read, Write
---

# ASDM KE Code Ontology Skill / ASDM KE 代码本体分析 skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

**English.** ASDM KE (ASDM Knowledge Engine) is the code ontology analysis component of [ASDM](https://asdm.ai) (AI-First System Development Methodology). Where a model of limited capacity serves an enterprise deployment (a small context window, slow generation), scanning a large code base directly makes an agent slow and less accurate. ASDM KE analyzes the code into a semantic layer up front; the agent queries that layer instead of scanning file by file and stays fast and accurate on very large projects.

**中文。** ASDM KE（ASDM Knowledge Engine，ASDM 知识引擎）是 [ASDM](https://asdm.ai)（AI-First System Development Methodology）的代码本体分析组件。企业私有化部署的环境里，大模型的能力受限（上下文窗口小、生成慢），直接扫描大型代码库会让响应很慢，分析质量也会下降。ASDM KE 预先把代码分析成语义层，agent 用查询代替逐文件扫描，在超大型代码项目里保持响应速度与分析的准确度。

## Overview / 概述

**English.** This skill lets an AI coding agent query the structured ontology of a code repository through the `ke` command line — packages, classes, methods, dependencies and call relations, and the mapping between database tables and MyBatis mappers — without scanning the whole source tree. The skill ships no program of its own: it guides the agent and relies on the separately installed `ke` command line (0.3.16 or later).

**中文。** 本 skill 让 AI coding agent 通过 `ke` 命令行查询代码仓库的结构化本体——包、类、方法、依赖、调用关系，以及数据库表与 MyBatis Mapper 的映射——不必扫描全部源码。本 skill 自身不带程序：它引导 agent 使用另行安装的 `ke` 命令行（0.3.16 或更高）。

**Two run modes / 两种运行模式**（one command line and one skill serve both; their data is not shared / 同一个命令行、同一个 skill，数据互不相通）：

| | Personal mode (local mode)<br>个人版（本地模式） | Enterprise mode (server mode)<br>企业版（server 模式） |
|---|---|---|
| Data storage<br>数据存储 | Local SQLite (`~/.asdm/aos`)<br>本地 SQLite（`~/.asdm/aos`） | Central `aos-server` (MySQL)<br>中心 `aos-server`（MySQL） |
| Writing data<br>数据写入 | `ke import start` writes to the local store directly<br>`ke import start` 直连本地库 | `ke import start` uploads in three stages (init → batch → commit, gzip batches)<br>`ke import start` 三段上传（init → batch → commit，gzip 批体） |
| Authentication<br>鉴权 | None (personal local data)<br>无（个人本地数据） | An API key on every endpoint (Bearer; four roles)<br>全部接口强制 API Key（Bearer——四档角色） |
| Visualization<br>可视化 | `ke ui` (read-only host on :3012)<br>`ke ui`（:3012 只读宿主） | The `aos-web` container (Web UI; API key login)<br>`aos-web` 容器（Web UI，API Key 登录态） |
| Special capabilities<br>特有能力 | — | Domain-scoped import (`--domain`), blueprint and analyzer management, multi-tenancy, import jobs dispatched to a daemon, snapshot migration<br>按域导入（`--domain`）、蓝图与分析器管理、多租户、daemon 派发导入、快照迁移 |
| Suited for<br>适用 | A single developer's machine<br>个人开发者本机 | A team or organization sharing one ontology<br>团队或组织共享同一份本体数据 |

**Self-contained design / 自闭环设计。**
**English.** Install the skill directory (`asdm-ke-skill/`) into the agent skills directory of any Java repository (for example `.codebuddy/skills/`) and the agent picks it up by itself. The ontology data lives in the default data directory under the user's home directory, `~/.asdm/aos`, and never in the repository; the skill directory holds only the snapshot configuration `config.json`. When the `ke` command line is missing or too old, the agent guides the user through the installation described under "Requirements" and "Readiness check" and never installs or upgrades on its own.
**中文。** 把本 skill 的目录（`asdm-ke-skill/`）装进任意 Java 代码库的 agent skills 目录（例如 `.codebuddy/skills/`），agent 即可自动识别并使用。本体数据统一存放在用户主目录下的默认数据目录 `~/.asdm/aos`，不进入代码库；skill 目录里只保存快照固定配置 `config.json`。`ke` 命令行未安装或版本过低时，agent 按下文「前提」与「就绪检查」引导用户安装，不自动安装、不自行升级。

## When to use it / 什么时候用

**English.** Use the skill on your own initiative when the user expresses one of the intents below; the user does not have to name ASDM KE.
**中文。** 用户表达出下面的意图时主动使用本 skill，不必等用户点名要用 ASDM KE。

| Intent / 用户意图 | Typical requests / 典型表述 | Command / 命令 |
|---|---|---|
| Project structure / 了解项目结构 | "Which modules does this project have?" "What is the package structure?" "How many classes are there?"<br>「这个项目有哪些模块？」「包结构是什么样的？」「有多少个类？」 | `query Package --all` + `query Class --all` |
| Class or method definition / 查找类或方法的定义 | "Where is UserService defined?" "Which class has the getUser method?"<br>「UserService 在哪里定义？」「getUser 方法在哪个类？」 | `query Class --where "name=UserService"` |
| Inheritance / 分析继承关系 | "Which classes extend BaseController?" "Which model does this DTO extend?"<br>「BaseController 被谁继承了？」「这个 DTO 继承了哪个 model？」 | Forward: `link extends --src cls:...`; reverse (who extends it): `query Class --where "extendsClassIds=cls:..."` |
| Forward call chain / 正向调用链 | "Which methods does OrderController.create call?" "What is the call chain of this method?"<br>「OrderController.create 调用了哪些方法？」「这个方法的调用链是什么？」 | `link calls` |
| Reverse call chain (change impact) / 反向调用链（变更影响） | "Who calls this method?" "Which code does changing getUser affect?" "Change-impact analysis"<br>「谁调用了这个方法？」「修改 getUser 会影响哪些代码？」「变更影响分析」 | `link calledBy` |
| Interfaces and implementations / 接口与实现 | "Which classes implement the UserService interface?" "Which methods does the DAO interface define?"<br>「UserService 接口有哪些实现类？」「DAO 接口定义了哪些方法？」 | Implementations: `query Class --where "implementsInterfaceIds=intf:..."`; interface methods: `link contains --src intf:...` |
| Package dependencies / 包间依赖 | "Which packages does the controller package depend on?" "Dependencies between modules"<br>「controller 包依赖了哪些包？」「模块间的依赖关系」 | `link dependsOn` |
| External dependencies / 外部依赖 | "Which Spring framework methods does this method call?" "Which external libraries are used?"<br>「这个方法调用了哪些 Spring 框架的方法？」「用到了哪些外部库？」 | `link calls` (`ext:` virtual objects) + `link usesDependency` |
| Build or rebuild the ontology / 构建或重建本体 | "Build the ontology" "Analyze the current project" "The code changed, analyze it again"<br>「构建本体」「分析当前项目」「代码有变动，重新分析」 | `import start --repo <absolute path>` (add `--force` after a change; importing the same repository again is skipped as idempotent) |
| Connect to the team server / 接入团队服务器 | "Connect to the server" "Use the ontology shared by the team" "Upload to the server"<br>「连接服务器」「用团队共享的本体」「上传到服务器」 | Enterprise initialization: `ke login` + `whoami` to determine the role |
| Ontology visualization / 本体可视化 | "Show the ontology graph" "View the ontology in a browser" "Start the visualization service"<br>「查看本体图谱」「在浏览器查看本体」「启动可视化服务」 | Personal mode: `ke ui` (:3012); enterprise mode: point to the Web UI (the `aos-web` entry; API key login); never use the deprecated `ke serve` |
| Code review support / 辅助代码评审 | "Review the structure of this class" "Mark this class as reviewed"<br>「帮我 review 这个类的结构」「标记这个类已审查」 | `action markReviewed` + `action addNote` (not available to the readonly-user role in enterprise mode) |
| Complexity analysis / 复杂度分析 | "Which methods have a high complexity?" "What is the cyclomatic complexity of this method?" "Find high-risk code"<br>「哪些方法复杂度高？」「这个方法的圈复杂度是多少？」「找出高风险代码」 | `query Method --where "complexity"` |
| Test methods / 测试方法识别 | "Which test methods does the project have?" "What is the test coverage?" "Which ones are unit tests?"<br>「项目有哪些测试方法？」「测试覆盖率怎样？」「哪些是单元测试？」 | `query Method --where "isTest=true"` |
| API endpoints / API 端点检测 | "Which API endpoints does the project have?" "Which HTTP methods does this interface expose?" "Spring or JAX-RS endpoints" "How many endpoints does the back end recognize?"<br>「项目有哪些 API 端点？」「这个接口暴露了哪些 HTTP 方法？」「Spring 或 JAX-RS 端点」「后端能认出多少个接口？」 | `query Method --where "endpointInfo"`; for the count alone `count Method --where "endpointInfo"` (the same measure as `endpointMethodCount` of the stats endpoint) |
| Unmatched API calls / 断链原因分析 | "Which front-end API calls do not reach the back end?" "Why not?" "Is a gateway rule missing?"<br>「前端调用的接口哪些连不上后端？」「为什么断？」「缺不缺网关规则？」 | `breakReasonCounts` of the enterprise stats endpoint (four counts: path unmatched, method mismatch, missing gateway rule, back-end endpoint unrecognized; no entry point in personal mode) |
| Data models / 数据模型识别 | "Which data models does the project have?" "Which JPA entities are there?" "Which classes are Lombok data classes?"<br>「项目有哪些数据模型？」「JPA Entity 有哪些？」「哪些类是 Lombok 数据类？」 | `query Class --where "isDataModel=true"` |
| Javadoc lookup / Javadoc 查询 | "What is the documentation of this method?" "What does this class say about itself?"<br>「这个方法的文档是什么？」「这个类的说明是什么？」 | `query Method --where "name=xxx"` and read `description` |
| Lambda analysis / Lambda 分析 | "Which methods use lambdas?" "In which methods are stream chains used?"<br>「哪些方法用了 Lambda？」「Stream 操作链在哪些方法中？」 | `query Method --where "lambdaCount>0"` |
| Table structures / 数据库表结构查询 | "Which tables are in the database?" "Which columns does this table have, and of what types?" "What are the table and column comments?"<br>「数据库有哪些表？」「这张表有哪些列、什么类型？」「表注释和列注释是什么？」 | `query Table --all` / `query Table --where "name=xxx"` |
| Foreign keys / 外键关系分析 | "Which tables does this table reference?" "Which tables are affected when this table is dropped?" "A graph of the tables"<br>「这张表引用了哪些表？」「删除这张表会影响哪些表？」「表间关系图」 | `link fkReferences --src table:xxx` + `fkDetails` |
| Entity–table mapping / 实体与表的映射 | "Which table does this entity map to?" "Which table does Loan map to?" "Which entity maps to this table?" "What are the audit columns called in the database?"<br>「这个实体类对应哪张表？」「Loan 映射的表名？」「这张表对应哪个实体类？」「审计字段在数据库里叫什么？」 | `link entityTable --src cls:<fully qualified entity class>` (entity → table) / `link entityOf --src table:<table name>` (table → entity); JPA and MyBatis entities are both covered; or `query Class --where "name=Loan"` and read `tableName` / `dbTable` |
| MyBatis POJOs / MyBatis POJO 识别 | "Is OmsCartItem a data model?" "Which MyBatis POJO classes are there?"<br>「OmsCartItem 是数据模型吗？」「MyBatis 的 POJO 类有哪些？」 | `query Class --where "dataModelType=MyBatis POJO" --all` |
| Mapper data access / Mapper 数据访问分析 | "Which table does this mapper operate on?" "Which methods does this mapper interface have?" "How much of the data access layer is covered?" "Which tables have no mapper?"<br>「这个 Mapper 操作哪张表？」「这个 Mapper 接口有哪些方法？」「表的数据访问层覆盖了多少？」「哪些表没有 Mapper？」 | `link mapperMapsTable` / `mapperMapsEntity` (start from the `mapper:` object); `link contains --src intf:<fully qualified mapper interface>` (the methods and the `mapper:` object under it); `query Mapper --where "mappedTable=<table name>"` (from the table) |
| Column–property mapping / 列名与属性名的映射 | "Which Java property does the product_sku_id column map to?" "Which XML holds the resultMap?"<br>「product_sku_id 列对应哪个 Java 属性？」「resultMap 在哪个 XML？」 | `query Mapper --where "mappedTable=xxx"` (locate by `sourceFile` + `resultMapId`) |
| Full-stack trace / 全栈链路追踪 | "The complete chain from the controller to the database table?" "Which table does this feature end up operating on?"<br>「从 Controller 到数据库表的完整链路？」「这个功能最终操作哪张表？」 | `link calls` + `mapperMapsTable` |
| Schema change impact / 数据库 schema 变更影响 | "Which code must change when a column is added to this table?" "The impact of a schema change"<br>「给这张表加列需要改哪些代码？」「schema 变更的影响面」 | `query Table` + look up the mappers and POJOs |
| Technology stack / 技术栈判定 | "Does this project use JPA or MyBatis?" "Evidence of the persistence stack"<br>「这个项目是 JPA 还是 MyBatis？」「持久化技术栈的证据」 | `query Class --where "dataModelType=..."` + `query Mapper --all` |
| Front-end components / 前端组件结构 | "Which components does the front end have?" "In which file is the UserList component?" "Which components does a component use?"<br>「前端有哪些组件？」「UserList 组件在哪个文件？」「组件引用了哪些组件？」 | `query Component --all` / `link references --src comp:...` |
| Routes / 路由清单 | "Which page routes does the project have?" "Which component does this route render?" "The route hierarchy"<br>「项目有哪些页面路由？」「这个路由渲染哪个组件？」「路由的层级结构」 | `query Route --all` / `link routesTo --src route:...` |
| State management / 状态管理分析 | "Which global stores are there?" "Which components use the user store?"<br>「有哪些全局 Store？」「哪些组件用了 user Store？」 | `query Store --all` / `link usedByStore --src store:...` |
| Front-end API call sites / 前端 API 调用点 | "Which back-end APIs does the front end call?" "Where do this page's requests go?"<br>「前端调用了哪些后端接口？」「这个页面的请求发到哪里？」 | `query ApiEndpoint --all` |
| API contracts (OpenAPI) / 接口契约（OpenAPI） | "Which path does listUser in the contract map to?" "Which back-end method handles a contract operation?" "Which front-end function calls a contract operation?"<br>「契约里的 listUser 对应哪个路径？」「契约操作由哪个后端方法处理？」「契约里的操作被哪个前端函数调用？」 | `query ApiEndpoint --where "operationId=..."` / `link apiToBackend --src api:...` / `link calledBy --src api:...` |
| Front-end-to-back-end linkage / 前后端链路 | "Which back-end method does this API correspond to?" "The complete chain from the front end to the back end"<br>「这个接口对应哪个后端方法？」「前端到后端的完整调用链」 | `link apiToBackend --src api:...` / `link backendToApi --src mtd:...` |
| Gateway outbound calls / 网关出站调用 | "Which back-end API does this gateway method call?" "Which services call this back-end API?"<br>「网关的这个方法调用了后端哪个接口？」「这个后端接口被哪些服务调用？」 | `link callsOutboundApi --src mtd:...` / `link calledByOutboundApi --src mtd:...` |
| Tables read by a service method / 服务方法读哪些表 | "Which tables does this method read?" "Which methods read this table?"<br>「这个方法读了哪几张表？」「这张表被哪些方法读？」 | `link sqlReferencesTable --src mtd:...` (method → the tables referenced by inline SQL in its body) / `link tableReferencedBySql --src table:...` (reverse) |
| Repository interface of an entity / 仓库接口管理哪个实体 | "Which table does this repository interface write to?" "Which repository interface owns this entity?"<br>「这个仓库接口写的是哪张表？」「这个实体的仓库接口是哪个？」 | `link repositoryOfEntity --src intf:...` (interface → the entity it manages) / `link entityRepository --src cls:...` (reverse); then `entityTable` to the table |
| Front-end module dependencies / 前端模块依赖 | "How do the front-end modules import each other?" "Which files import this one?"<br>「前端模块间的 import 关系？」「这个文件被谁引入？」 | `link imports` / `link importedBy --src mod:...` |
| Aggregate workspace / 多仓聚合工作区 | "This workspace has a front-end repository and several back-end repositories; analyze them together" "Call relations across repositories"<br>「这个工作区有前端库和多个后端库，一起分析」「跨仓库的调用关系」 | `ke import start --repo <aggregate root>` (every sub-repository is analyzed and merged automatically) |

**When not to use it / 不触发的场景**（use other tools / 用其他工具）：

| Intent / 用户意图 | Use / 应使用 |
|---|---|
| Writing, changing or generating code / 写、改或生成代码 | The AI agent's own ability / AI agent 自身的能力 |
| Compiling, building, running / 编译、构建、运行 | Maven or Gradle command line / Maven 或 Gradle 命令行 |
| Unit tests / 单元测试 | Maven or Gradle + JUnit |
| Static code analysis / 静态代码检查 | SonarQube, Checkstyle, SpotBugs |
| Projects that are neither Java nor front end / 非 Java 且非前端的项目 | Tools made for the language / 语言专用的工具 |

## Requirements / 前提

**English.** Before you use the skill, make sure of:

- **Node.js 18 or later.**
- **The `ke` command line 0.3.16 or later.** Everything in this skill needs this version. It is not published on npm — `npm install -g` cannot install it, so never use `npm install -g` to install or upgrade it.
- **A target repository** that is a Java project (Maven or Gradle), a front-end project (Vue2, Vue3, React, or a Flutter project with Dart), a full-stack repository with Java and a front end, or a workspace that aggregates several repositories.
- **Personal mode:** no environment variables are needed (the command line uses the local SQLite store by default; the data directory is `~/.asdm/aos`, initialized on the first command).
- **Enterprise mode:** a reachable `aos-server` base address and an API key (any of the four roles; see [Enterprise mode](references/en-US/enterprise-mode.md) for where keys come from).

**Installing the `ke` command line.** It installs with one command. Personal-mode users sign up and sign in to the ASDM Account Center (`https://account.asdm.ai`), open the "KE Personal Edition" page of the console, choose the operating system, click "Copy command" and paste the command into a terminal; users of an enterprise deployment copy the install command from the "Tools download" card on the console home page. The command carries a one-time ticket that is valid for 15 minutes; copy a fresh command when it expires. After the installation run `ke --version` to confirm, and run `ke upgrade` to update later on. The agent never holds the user's install credential: when the `ke` command line is missing or too old, **guide the user through the installation or upgrade above and wait until the user is done**; never install or upgrade on your own (see "Readiness check").

**中文。** 使用本 skill 之前具备：

- **Node.js 18 或更高。**
- **`ke` 命令行 0.3.16 或更高。** 本 skill 的全部能力都要求这个版本；它不在 npm 上发布，`npm install -g` 安装不了它，任何情况下都不要用 `npm install -g` 安装或升级。
- **目标代码库**是 Java 项目（Maven 或 Gradle）、前端项目（Vue2、Vue3、React，含 Dart 的 Flutter 工程），或者 Java 加前端的 全栈仓库、多仓聚合工作区。
- **个人版**：不需要环境变量（命令行默认使用本地 SQLite，数据目录默认是 `~/.asdm/aos`，首次执行命令时自动初始化）。
- **企业版**：可达的 `aos-server` 基址和一把 API Key（四档中的任意一档；来源见 [企业版模式](references/zh-CN/enterprise-mode.md)）。

**安装 `ke` 命令行**：它用一条命令安装。个人版用户到 asdm.ai 用户中心（`https://account.asdm.ai`）注册并登录，在控制台的「KE 个人版」页面选择系统后点「复制命令」，把命令粘贴到终端执行；企业版部署的用户在控制台首页的「工具下载」卡片复制安装命令。命令里带一张一次性票据，15 分钟内有效，过期后重新复制一条即可。安装后执行 `ke --version` 确认，以后用 `ke upgrade` 更新。agent 不持有用户的安装凭证：`ke` 命令行未安装或版本过低时，**提示用户按上面的办法安装或升级，并等待用户完成**，不自动安装、不自行升级（见「就绪检查」）。

## Initialization flow (required before the first use in a session) / 初始化流程（重要——agent 首次使用时必须执行）

**English.** Before the first `ke` command of a session the agent determines the run mode and completes the initialization:
**中文。** agent 在本会话首次执行任何 `ke` 命令之前，按下面的流程确定运行模式并完成初始化：

```
① Readiness check / 命令行就绪检查 → ② Mode detection / 模式探测 (ke server status)
   ├─ local (not connected / 未连接) → ③ Personal initialization / 个人版初始化: build the ontology locally → pin the snapshot / 本地构建本体 → 固定快照
   └─ server (connected / 已连接) → ④ Enterprise initialization / 企业版初始化: confirm the login and the role → settle the scope of operations by role / 确认登录态与角色 → 按角色确定操作范围
```

1. **Readiness check.** Run the script under "Readiness check" (`REQUIRED_VERSION` is `0.3.16`).
2. **Mode detection and first-run notice.** Follow "Run mode": run `ke server status`, tell the user which mode is active and that it can be switched, then branch on the output:
   - `模式: local（未连接 server）` → the personal path (③);
   - `模式: server（已连接）` with the URL and the masked token → the enterprise path (④);
   - the user asks to switch the mode in the session ("switch to enterprise mode", "connect to the server", "use the team ontology", "upload to the server", "switch to personal mode") → handle it under "Switching the mode" first, then take the corresponding path (after a switch the pinned snapshot has to be located again).

**中文。**

1. **命令行就绪检查**：运行「就绪检查」一节的脚本（`REQUIRED_VERSION` 为 `0.3.16`）。
2. **模式探测与首次提示**：按「运行模式的探测、提示与切换」执行 `ke server status`，向用户提示当前模式并告知可以切换，然后按结果分流：
   - 输出 `模式: local（未连接 server）` → 走个人版路径（③）；
   - 输出 `模式: server（已连接）` 以及 URL 与 token 掩码 → 走企业版路径（④）；
   - 用户在会话中要求切换模式（「切换到企业版」「连接服务器」「用团队本体」「上传到服务器」「切换到个人版」等）→ 先按该节的「切换模式」处理，再走对应的路径（切换后固定的快照要重新定位）。

### ③ Personal initialization (local mode: build the ontology and pin the snapshot) / ③ 个人版初始化（本地模式——构建本体并固定快照）

**English.** When the user says "build the ontology" (or its former name "build locally") or something similar, the agent runs:
**中文。** 用户说「构建本体」（或旧称「构建本地」）及类似表述时，agent 执行：

```bash
# 1. Repository root (usually the working directory or the git root) and the skill directory / 确定代码库根目录（通常是当前工作目录或 git 仓库根目录）与 Skill 目录
REPO_ROOT=$(pwd)
SKILL_DIR="$REPO_ROOT/.codebuddy/skills/asdm-ke-skill"   # the directory of this skill / 本 skill 所在的目录

# 2. Build the ontology: the analysis runs on this machine; the data goes to the SQLite store in the default data directory ~/.asdm/aos (initialized on first use)
#    .sql files (DDL), MyBatis mapper XML and front-end sources are detected automatically; no extra option is needed
#    构建本体（分析在本机执行，数据写入默认数据目录 ~/.asdm/aos 的 SQLite 库，首次自动初始化）
#    自动检测仓库内 .sql 文件（DDL）与 MyBatis Mapper XML、前端源码，无需额外参数
# ⚠ --repo must be an absolute path ($REPO_ROOT): sourceId is the basename of the path, and "." gives sourceId="."
#   so that different repositories hit the same five-tuple (a conflict, or an idempotent skip with nothing imported)
#   ⚠ --repo 必须传绝对路径（$REPO_ROOT）：sourceId 取自路径 basename，传 "." 会产生 sourceId="."
#     导致不同仓库命中同一五元组（冲突/幂等跳过，数据不导入）
ke import start --repo "$REPO_ROOT"

# 3. Pin the snapshot: read "snapshotId" from the result JSON (the indented JSON block at the end of stdout) and write it to config.json in the skill directory
#    (read the snapshotId from the output above and write it; extracting it in the shell works too — the first hit is the final snapshot ID:
#     grep -oE '"snapshotId": ?"[0-9a-f-]{36}"' <output> | head -1 | grep -oE '[0-9a-f-]{36}')
#    固定快照：从导入结果 JSON（stdout 末尾那段缩进的 JSON）读取 "snapshotId" 字段，写入 Skill 目录 config.json
#    （agent 直接读取上面输出的 snapshotId 写入即可；shell 自动提取亦可——首个命中即最终快照 ID）
echo '{"snapshotId": "<snapshotId from the import result>"}' > "$SKILL_DIR/config.json"

SNAPSHOT_ID=$(jq -r .snapshotId "$SKILL_DIR/config.json")   # the pinned snapshot ID, read once / 读取固定快照 ID（执行一次）

# 4. (Recommended) Verify /（推荐）验证
ke query Repository --all --snapshot "$SNAPSHOT_ID"
```

**English.** What to know:

- **The scope of personal mode:** the local SQLite mode supports only the built-in `softwareEng` blueprint domain — `import start --domain <another domain>` is refused (exit code 1, with a hint at the enterprise path). Several blueprints and domains are a capability of enterprise mode; the local query engine of personal mode is always assembled from the built-in blueprint.
- **The stdout contract:** by default `import start` prints only the step progress lines (with the time taken by each step) and the final result JSON — **the result is the indented JSON block at the end of stdout**; read the `snapshotId` from it, or extract it with the command shown in the code above. Batch-level events are not echoed (watch them with `ke job logs <jobId> --follow`; add `--verbose` for one JSON line per event).
- **Idempotency:** importing the same repository at the same version again returns `status: "skipped"` (the five-tuple is idempotent) and analyzes nothing twice. **Add `--force` to rebuild after the code changed** (see [Import and snapshots](references/en-US/import-and-snapshots.md)).
- When the build is done, tell the user on your own initiative: "The ontology is built. Run `ke ui` to browse the ontology graph at http://localhost:3012."

**中文。** 要点：

- **个人版的边界**：本地 SQLite 模式只支持内置的 `softwareEng` 蓝图域——`import start --domain <其他域>` 会被拒绝（退出码 1，并提示企业版的路径）。多蓝图、多域是企业版模式的能力；个人版的本地查询引擎固定按内置蓝图装配。
- **stdout 输出契约**：`import start` 默认只打印步骤进度行（含各步耗时）与最终结果 JSON——**结果是 stdout 末尾那段缩进的 JSON**，从中读取 `snapshotId`，或用上面代码里的命令直接提取；批级事件流不回显（观测用 `ke job logs <jobId> --follow`；需要逐事件的 JSON 行时加 `--verbose`）。
- **预期输出**（JSON）：

  ```json
  {
    "ok": true,
    "status": "completed",
    "message": "import completed",
    "jobId": "job-a1b2c...",
    "snapshotId": "3f2b9c...",
    "objectCount": 1106,
    "linkCount": 3592,
    "classCount": 60,
    "interfaceCount": 8,
    "methodCount": 320,
    "tableCount": 76,
    "mapperCount": 76
  }
  ```

- **幂等**：同一仓库的同一版本重复导入返回 `status: "skipped"`（五元组幂等），不会重复分析。**代码变更后的重建加 `--force`**（见 [导入与快照](references/zh-CN/import-and-snapshots.md)）。
- 构建完成后，agent 主动提示用户：「本体已构建完成。可以运行 `ke ui`，在浏览器（http://localhost:3012）里查看本体图谱。」

### ④ Enterprise initialization / ④ 企业版初始化

**English.** The initialization in enterprise mode — obtaining an API key, signing in and settling the scope of operations by role — is described in [Enterprise mode](references/en-US/enterprise-mode.md). The agent settles what the session may do from the role that `ke whoami` reports; a command beyond the role gets a 403 (a missing or invalid key gets a 401). Never keep trying a command that is beyond the role: tell the user that a key of a higher role is needed.
**中文。** 企业版模式下的初始化（取得 API Key、登录、按角色确定操作范围）见 [企业版模式](references/zh-CN/enterprise-mode.md)。agent 按 `ke whoami` 回显的角色确定本会话可以执行的操作范围；角色不足的命令会得到 403（key 无效或未登录是 401），不要反复尝试越权的命令，应向用户说明需要更高档位的 key。

## Readiness check / 就绪检查

**English.** **Before any `ke` command the agent must check that the command line is available and that its version meets the requirement.** Run the script below once per session, before the first `ke` command (when the agent's shell is PowerShell or cmd, use the PowerShell version in [CLI readiness check](references/en-US/cli-readiness.md)); it does not need to be repeated within a session. When the command line is missing or too old, guide the user as the message of the script says (see the installation under "Requirements") and **wait until the user is done** — the agent never installs or upgrades on its own; an upgrade is triggered by a person only, and a pipeline must not upgrade either. What to do about a leftover package of the previous npm generation is in the same reference. The messages of the script are in Chinese, the language of the `ke` output; relay them to the user in the user's language.
**中文。** **agent 在执行任何 `ke` 命令之前，必须先检查命令行是否可用、版本是否满足要求。** 每个会话的第一次 `ke` 命令之前运行一次下面的脚本（agent 的 shell 是 PowerShell 或 cmd 时，用 [命令行就绪检查](references/zh-CN/cli-readiness.md) 里的 PowerShell 版）；同一会话内不必重复检查。命令行未安装或版本过低时，按脚本输出的提示引导用户（见「前提」里的安装办法），**等待用户完成后再继续**——agent 不自动安装、不自行升级，升级只由人显式触发，流水线也不得自动升级。检测到旧版 npm 包时的处理办法见同一个参考文档。

```bash
# ke CLI readiness check (macOS / Linux / Windows Git Bash) — run once per session before the first ke command
# ke CLI 就绪检查（macOS / Linux / Windows Git Bash）——每会话首次执行 ke 命令前运行一次
# Note: write ${VAR} when a full-width punctuation mark follows a variable (the bash 3.2 of macOS merges the multibyte character that follows into the variable name)
# 注意：变量后紧跟全角标点时必须写成 ${VAR}（macOS 自带 bash 3.2 会把紧跟其后的多字节字符误并入变量名）
REQUIRED_VERSION="0.3.16"

# 1) Leftovers of the previous npm generation (command name aos; the npm-track package @asdm-ai/asdm-ke)
#    Neither package is on npm any more, and the old command aos would take the compatibility alias of ke (the installer warns and skips the alias by default)
#    npm 全局安装的旧版残留（上一代 npm 包——命令名 aos；npm 轨的 @asdm-ai/asdm-ke）。npm 上已无这些包，且旧命令 aos 会占用 ke 的兼容别名（安装器缺省告警并跳过别名）
NPM_OLD="$(npm ls -g --depth=0 2>/dev/null | grep -oE '(@[^/ ]+/)?(asdm-aos|asdm-ke)@[0-9][0-9A-Za-z.-]*' | sort -u | tr '\n' ' ')"

# 2) Is ke available? (installed from the private channel as a zip: ~/.local/bin/ke on macOS / Linux, %LOCALAPPDATA%\ke-<ver>\bin on Windows)
#    ke 是否可用（私有渠道 zip 安装：macOS / Linux 为 ~/.local/bin/ke，Windows 为 %LOCALAPPDATA%\ke-<ver>\bin）
if ! command -v ke > /dev/null 2>&1; then
  echo "ke CLI 未安装——请让用户安装：到 asdm.ai 用户中心（https://account.asdm.ai）注册并登录，在「KE 个人版」页面选择系统后点「复制命令」，把安装命令粘贴到终端执行；企业版部署的环境也可以在控制台首页的「工具下载」卡片复制安装命令。"
  for pkg in ${NPM_OLD}; do echo "本机装有上一代 npm 版 CLI（${pkg}）——它不是 ke 的别名，请先卸载：npm uninstall -g ${pkg%@*}"; done
  echo "安装完成后重新执行本命令。"
  exit 1
fi

# 3) Version / 版本
INSTALLED_VERSION=$(ke --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
if [ -z "${INSTALLED_VERSION}" ] || [ "$(printf '%s\n' "${REQUIRED_VERSION}" "${INSTALLED_VERSION}" | sort -V | head -1)" != "${REQUIRED_VERSION}" ]; then
  echo "ke CLI 版本过低（当前: ${INSTALLED_VERSION:-空}，需要: >= ${REQUIRED_VERSION}）——请让用户升级：执行 ke upgrade，或到 asdm.ai 用户中心的「KE 个人版」页面重新复制安装命令（旧版本目录保留可回退）。 agent 不得自行升级。"
  exit 1
fi

# 4) A leftover of the previous npm generation — ke works, so do not stop; tell the user as described under "Uninstalling the previous-generation npm package"
#    npm 旧版残留 — ke 可用, 不阻断; 按「卸载 npm 旧版」提示用户
for pkg in ${NPM_OLD}; do echo "提示：检测到 npm 全局安装的旧版 CLI（${pkg}）——建议卸载：npm uninstall -g ${pkg%@*}"; done

# The CLI is ready: go on with the commands that follow / CLI 就绪后继续执行后续命令
ke --version
```

## Run mode: detection, notice and switching / 运行模式的探测、提示与切换

**English.** The two skills (`asdm-ke-skill` and `asdm-ke-wiki-skill`) share one `ke` command line. **The run mode is a connection state of the whole machine** (kept in the `backend` field of `~/.asdm/aos/config.json`); the command line decides it, whichever skill is in use, and this section reads the same in both skills, word for word.
**中文。** 两个 skill（`asdm-ke-skill` 与 `asdm-ke-wiki-skill`）共用同一个 `ke` 命令行。**运行模式是机器级的连接状态**（记录在 `~/.asdm/aos/config.json` 的 `backend` 字段），由命令行决定，与当前用的是哪个 skill 无关；本节的规则在两个 skill 中逐字一致。

| | Personal mode (local mode)<br>个人版（本地模式） | Enterprise mode (server mode)<br>企业版（server 模式） |
|---|---|---|
| Detected by<br>判定 | Not connected to a server<br>未连接 server | Signed in with an API key<br>已用 API Key 登录 |
| Data<br>数据 | Local SQLite `~/.asdm/aos`<br>本地 SQLite `~/.asdm/aos` | Central `aos-server` (the command line is a thin client: REST + API key)<br>中心 `aos-server`（命令行是薄客户端：REST + API Key） |
| Import<br>导入 | `ke import start` writes to the local store directly<br>`ke import start` 直写本地库 | `ke import start` uploads in three stages<br>`ke import start` 三段上传 |
| Boundaries<br>能力边界 | Only the built-in softwareEng blueprint domain<br>仅内置的 softwareEng 蓝图域 | Domain-scoped import, snapshots shared by the team, authorization by role<br>按域导入、团队共享快照、按角色鉴权 |

### First run: detect, then tell the user / 首次执行：先探测，再提示

**English.** After the readiness check passes and **before the first business `ke` command of the session**, the agent does three things in order:

1. **Detect the mode.** Run `ke server status`.
   - `模式: local（未连接 server）` → personal mode;
   - `模式: server（已连接）` with `URL:`, the masked `token:` and `连通性:` → enterprise mode; then run `ke whoami` to get the tenant and the role (the role decides what the session may do).
2. **Tell the user which mode is active and that it can be switched** (sample wording):
   - Personal mode: "The ke CLI is in **personal local mode**; the data is in `~/.asdm/aos` on this machine. To use the ontology shared by your team, say 'switch to enterprise mode' and provide an API key and the server address."
   - Enterprise mode: "The ke CLI is in **enterprise mode**, connected to `<URL>` (tenant `<tenant>`, role `<role>`). To use the local data on this machine instead, say 'switch to personal mode'."
3. **Initialize for the current mode.** See the initialization steps above: for this skill they are ③ and ④ of the "Initialization flow"; for the Code Wiki skill (`asdm-ke-wiki-skill`) it is its snapshot check and build step.

Detect and tell once per session; after the user switches the mode, initialize again for the new mode and go on.

**中文。** 命令行就绪检查通过之后、**本会话第一条业务 `ke` 命令之前**，agent 依次做三件事：

1. **探测模式**：

   ```bash
   ke server status
   ```

   - 输出 `模式: local（未连接 server）` → 个人版；
   - 输出 `模式: server（已连接）` 以及 `URL:`、`token:` 掩码、`连通性:` → 企业版；再执行 `ke whoami` 取得租户与角色（角色决定本会话可以执行的操作范围）。

2. **提示用户当前模式，并告知可以切换**（原话示例）：

   - 个人版：「ke CLI 当前为**个人版本地模式**，数据在本机 `~/.asdm/aos`。如需使用团队共享的本体，请说『切换到企业版』并提供 API Key 与 server 地址。」
   - 企业版：「ke CLI 当前为**企业版**，已连接 `<URL>`（租户 `<租户>`，角色 `<角色>`）。如需改用本机本地数据，请说『切换到个人版』。」

3. **按当前模式初始化**：个人版与企业版的初始化步骤见上文——本 skill 是「初始化流程」的 ③ 与 ④，Code Wiki 生成 skill（`asdm-ke-wiki-skill`）是它的「快照检查与构建」。

同一会话内只探测、提示一次；用户切换模式后，按新的模式重新初始化并继续。

### Switching the mode (only when the user explicitly asks — the agent never switches on its own) / 切换模式（仅在用户明确要求时——agent 不自行切换）

| What the user asks for (examples) / 用户意图（示例） | What the agent does / agent 的动作 |
|---|---|
| Switch to enterprise mode: "switch to enterprise mode" "connect to the server" "use the team ontology" "upload to the server"<br>切换到企业版：「切换到企业版」「连接服务器」「用团队本体」「上传到服务器」 | ① **Ask the user for an API key**, and for the server base address when nothing is connected yet (of the form `http://<host>:3011`) — the agent must not make one up or take a key from another source. ② Run `ke login <key> --url <url>`: the command line checks with the server first and writes the state only after it passes; a 401 means the key is invalid or revoked, and nothing is written. (`ke server connect --url <url> --token <key>` does the same; the hint printed by `ke server status` names it.) ③ Run `ke whoami`, confirm the tenant and the role, and tell the user. ④ Initialize for enterprise mode (the roles of keys, where they come from, and the permission matrix are in [Enterprise mode](references/en-US/enterprise-mode.md)).<br>① **向用户索取 API Key**；当前未连接时还要索取 server 基址（形如 `http://<host>:3011`）——agent 不得编造，也不得挪用其他来源的 key。② 执行 `ke login <key> --url <url>`：命令行先向 server 校验，通过后才落盘；401 表示 key 无效或已吊销，登录不会写入。（`ke server connect --url <url> --token <key>` 的作用相同，`ke server status` 的提示里写的就是它。）③ `ke whoami` 确认租户与角色并告知用户。④ 按企业版初始化（key 的档位与来源、角色权限矩阵见 [企业版模式](references/zh-CN/enterprise-mode.md)） |
| Switch to personal mode: "switch to personal mode" "use the local data"<br>切换到个人版：「切换到个人版」「用本地数据」 | Run `ke server disconnect` (clears the connection and returns to local mode) → tell the user that the local data is separate and that the ontology has to be built locally first when there is none yet → initialize for personal mode.<br>执行 `ke server disconnect`（清除连接态，回到本地模式）→ 告知用户本地数据独立、本机尚无本体时需要先本地构建 → 按个人版初始化 |

**Constraints / 约束**

- The snapshots of the two data planes are not shared: after a switch the `snapshotId` pinned in `config.json` of the skill directory belongs to the previous data plane. Locate a snapshot again for the new mode (`ke snapshot list` in enterprise mode) or rebuild (personal mode, "build the ontology"), and pin it again.
- While connected to a server, `--mode local` and `ke ui` are refused (so that the local store and the enterprise store are never mixed) — run `ke server disconnect` first to return to local mode.
- `ke server disconnect` also clears the server address and the API key; they have to be provided again to go back to enterprise mode.
- When `ke server status` reports `不可达` or `凭证: 无效`, tell the user as it is (the server is unreachable, or the key is no longer valid and the user has to sign in again); do not fall back to personal mode and read the local data instead.
- An API key passed as a command-line argument stays in the shell history and in the session record. A user who cares about that can run `ke login <key> --url <url>` in a terminal on their own and then have the agent re-check with `ke server status` / `ke whoami`.
- A switch takes effect for the whole machine: other sessions and the other skill change with it; tell the user before switching.

**中文。**

- 两个数据面的快照互不相通：切换后 skill 目录 `config.json` 里固定的 `snapshotId` 属于切换前的数据面，必须按新的模式重新定位（企业版 `ke snapshot list`）或重建（个人版「构建本体」），并重新固定；
- 企业版连接态下 `--mode local` 与 `ke ui` 被拒绝（防止本地库与企业库两个数据面混用）——要回到本地必须先 `ke server disconnect`；
- `ke server disconnect` 会连同 server 地址与 API Key 一并清除，之后切回企业版需要重新提供；
- `ke server status` 显示 `不可达` 或 `凭证: 无效` 时如实告知用户（server 不可达，或 key 已失效、需要重新登录），不要改走个人版去读本地数据；
- API Key 以命令行参数传入，会留在 shell 历史与会话记录里；在意这一点的用户可以自己在终端执行 `ke login <key> --url <url>`，再让 agent 用 `ke server status` / `ke whoami` 复检；
- 切换对整台机器生效：其他会话与另一个 skill 也会跟着变，切换前向用户说明。

## Pinning the snapshot / 快照固定

**English.** A query goes to the most recent complete snapshot by default (`latest`, **not filtered by source** — it drifts to the newest snapshot as soon as one is imported). This skill pins the snapshot through `config.json` in the skill directory (**in both modes**):
**中文。** 查询默认指向最近一个 complete 的快照（`latest`，**不按来源过滤**——新快照导入后会自动漂移到最新）。本 skill 约定通过 skill 目录里的 `config.json` 固定快照（**两种模式通用**）：

1. After the build (personal mode) or after locating the target snapshot (`snapshot list` in enterprise mode), write the `snapshotId` into **`config.json` at the root of the skill directory** (`$SKILL_DIR/config.json`; not `~/.asdm/aos/config.json`, which is the store configuration of the ASDM KE command line itself).
2. Add `--snapshot "$SNAPSHOT_ID"` to every `query`, `link` and `action` command from then on, so that they keep pointing at that snapshot (imports of other repositories do not interfere).

**中文。**

1. 构建完成之后（个人版），或定位到目标快照之后（企业版 `snapshot list`），把 `snapshotId` 写进 **skill 目录根下的 `config.json`**（`$SKILL_DIR/config.json`；注意不是 `~/.asdm/aos/config.json`——那是 ASDM KE 命令行自身的存储配置）；
2. 之后所有 `query`、`link`、`action` 命令都附加 `--snapshot "$SNAPSHOT_ID"`，确保固定指向这个快照（跨仓库导入也不受影响）。

```bash
# Read the pinned snapshot ID once at the start of the session / 会话开始时读取固定快照 ID（执行一次）
SNAPSHOT_ID=$(jq -r .snapshotId "$SKILL_DIR/config.json")

# Every later query names the snapshot explicitly (the same in both modes) / 后续查询均显式指定快照（个人版、企业版同一形态）
ke query Package --all --snapshot "$SNAPSHOT_ID"
# A method ID carries its parameter types; look the full ID up first with: ke query Method --where "name=login" --field "id" --snapshot "$SNAPSHOT_ID"
# Without the types a traversal returns an empty array and no error / 方法 ID 带参数类型，先用 query Method 取完整 ID；不带时遍历返回空数组而不报错
ke link calls --src "mtd:com.example.UserService.login(:String)" --snapshot "$SNAPSHOT_ID"
```

**English.** Exceptions: `import start/status/pause/resume` (they work by job ID), `ui` (the snapshot is switched in the page) and the identity commands `login` and `whoami` do not take `--snapshot`. Before a query, make sure that the ontology has been built or connected; see [Import and snapshots](references/en-US/import-and-snapshots.md).
**中文。** 例外：`import start/status/pause/resume`（按 jobId 操作）、`ui`（在页面里切换快照）、`login` 与 `whoami`（身份命令）不需要 `--snapshot`。查询之前先确认本体已经构建或接入，办法见 [导入与快照](references/zh-CN/import-and-snapshots.md)。

## Rules the agent must follow / agent 必须遵守的规则

**English.** The table lists what the agent does in each situation; the details are in the reference documents.
**中文。** 下表按场景列出 agent 的做法；细目见各个参考文档。

| Situation / 场景 | What the agent does / agent 的行为 |
|---|---|
| Any `ke` command (the first of a session) / 任意 `ke` 命令（会话里的第一次） | Run the script under "Readiness check" (`REQUIRED_VERSION` is `0.3.16`). When it is not installed, tell the user to sign up and sign in to the ASDM Account Center at https://account.asdm.ai and to copy the install command on the "KE Personal Edition" page and run it; when it is too old, tell the user to run `ke upgrade` or to copy the install command again. The agent never installs or upgrades on its own.<br>运行「就绪检查」的脚本（`REQUIRED_VERSION` 为 `0.3.16`）；未安装则提示用户到 asdm.ai 用户中心注册并登录，在「KE 个人版」页面复制安装命令后执行；版本过低则提示用户执行 `ke upgrade` 或重新复制安装命令。agent 不自行安装、不自行升级 |
| The check reports an old npm package / 检查脚本提示有 npm 旧版 | Handle it as described under "Uninstalling the previous-generation npm package" in [CLI readiness check](references/en-US/cli-readiness.md): explain why, give `npm uninstall -g <package>`, and run it only after the user confirms; after the uninstall have the user run the install command again to register the `aos` alias.<br>按 [命令行就绪检查](references/zh-CN/cli-readiness.md) 的「卸载 npm 旧版」处理：说明原因并给出 `npm uninstall -g <包名>`，经用户确认后执行；卸载后让用户重新执行安装命令，注册 `aos` 别名 |
| First use of ASDM KE in a session / 会话里第一次使用 ASDM KE | Follow the "Initialization flow": check the command line → detect the mode under "Run mode" and **tell the user which mode is active and how to switch** → build locally in personal mode; sign in and determine the role in enterprise mode.<br>按「初始化流程」执行：命令行检查 → 按「运行模式的探测、提示与切换」探测模式并**提示用户当前模式与切换方式** → 个人版本地构建，企业版登录并判定角色 |
| "Build the ontology" or "analyze the current project" (personal mode) / 「构建本体」「分析当前项目」（个人版） | Make sure the command line is installed → run `ke import start --repo <absolute path of the repository root>` (never `.`: a relative path makes the sourceId ambiguous and causes conflicts between repositories); the data goes to the default directory `~/.asdm/aos` (DDL, MyBatis and the front end are included automatically; importing the same repository again is skipped as idempotent) → **write the `snapshotId` of the result into `$SKILL_DIR/config.json` (pin the snapshot)** → tell the user that `ke ui` shows the ontology.<br>确认命令行已安装 → 执行 `ke import start --repo <仓库根目录的绝对路径>`（不要用 `.`，相对路径会产生 sourceId 歧义、导致跨仓库冲突），数据落在默认目录 `~/.asdm/aos`（自动包含 DDL、MyBatis 与前端分析；同仓库重复导入幂等跳过）→ **把结果里的 snapshotId 写入 `$SKILL_DIR/config.json`（固定快照）** → 提示用户可以运行 `ke ui` 查看本体可视化 |
| "Switch to enterprise mode" "connect to the server" "use the team ontology" "upload to the server" / 「切换到企业版」「连接服务器」「用团队本体」「上传到服务器」 | Handle it under "Switching the mode": **ask the user for an API key** (and for the server base address when nothing is connected) → `ke login <key> --url <u>` → `ke whoami` to confirm the identity and the role → **settle what the session may do from the permission matrix and tell the user** → locate a snapshot with `snapshot list` and pin it again (import when the store is empty and the role is member or higher; explain the read-only limit to a readonly user).<br>按「切换模式」处理：**向用户索取 API Key**（未连接时另需 server 基址）→ `ke login <key> --url <u>` → `ke whoami` 确认身份与角色 → **按角色权限矩阵确定本会话的操作范围并向用户说明** → `snapshot list` 定位快照并重新固定（库是空的、且角色是 member 或更高时执行导入；readonly-user 时说明只读的边界） |
| "Switch to personal mode" "use the local data" / 「切换到个人版」「用本地数据」 | Handle it under "Switching the mode": `ke server disconnect` → tell the user that the local data is separate → initialize for personal mode ("build the ontology" when this machine has no ontology yet).<br>按「切换模式」处理：`ke server disconnect` → 告知用户本地数据独立 → 个人版初始化（本机尚无本体时「构建本体」） |
| A query or a traversal / 查询或遍历类的请求 | Make sure the command line is installed → check that the data is ready (`config.json` in personal mode, the signed-in state in enterprise mode) → when it is not, guide the user through the initialization flow → **read the `snapshotId` from `$SKILL_DIR/config.json` and add `--snapshot` to every query, link and action (the pinned snapshot, never the drifting latest)** A method ID carries its parameter types (`mtd:<fully qualified class>.<method>(:<types>)`): look the full ID up with `query Method --where "name=…"` first — without the types a traversal returns an empty array and no error.<br>确认命令行已安装 → 检查数据是否就绪（个人版看 `config.json`，企业版看登录态）→ 未就绪则按初始化流程引导 → **读取 `$SKILL_DIR/config.json` 里的 snapshotId，所有 query、link、action 附加 `--snapshot`（固定快照，不随 latest 漂移）**。方法 ID 带参数类型（`mtd:<全限定类名>.<方法名>(:<参数类型>)`）：先用 `query Method --where "name=…"` 取完整 ID——不带参数类型时遍历返回空数组，不报错。 |
| Implementations of an interface, subclasses of a class ("who implements X" "which classes extend X") / 接口的实现类、子类的查询（「谁实现了 X」「X 被谁继承」） | First get the full ID with `query Interface/Class --where "name=X"` → then query in reverse with `query Class --where "implementsInterfaceIds=<intfId>"` or `"extendsClassIds=<clsId>"`. Never start `link implements` or `link extends` from an interface or a parent class (they are one-way links and return an empty array).<br>先用 `query Interface/Class --where "name=X"` 取完整 ID → 再用 `query Class --where "implementsInterfaceIds=<intfId>"` 或 `"extendsClassIds=<clsId>"` 反查。不要从接口或父类出发用 `link implements` 或 `link extends`（它们是单向链接，返回空数组） |
| Table structures, foreign keys, relations between tables / 数据库表结构、外键、表间关系的问题 | `query Table` (with `columns` and `fkDetails`) → `link fkReferences`; when there are no Table objects, tell the user: "The project has no .sql files, or the snapshot is from an old version; build the ontology again."<br>`query Table`（含 `columns`、`fkDetails`）→ `link fkReferences`；没有 Table 对象时提示「项目里没有 .sql 文件，或快照是旧版的，请重新构建本体」 |
| Mappings between entities, tables, mappers and columns / 实体与表、Mapper、列名的映射问题 | Entities and tables: `link entityTable --src cls:<fully qualified entity class>` (entity → table) / `link entityOf --src table:<table name>` (table → entity); JPA and MyBatis are both covered; or `query Class --where "name=X"` and read `tableName` / `dbTable`. Data access: `query Mapper --where "mappedTable=Y"`, or `link contains --src intf:<fully qualified mapper interface>` (the methods and the `mapper:` object) → `link mapperMapsTable` / `link mapperMapsEntity`; for column names read `resultMapId` / `sourceFile` of the mapper.<br>实体与表：`link entityTable --src cls:<实体类全名>`（实体 → 表）/ `link entityOf --src table:<表名>`（表 → 实体），JPA 与 MyBatis 都覆盖；或 `query Class --where "name=X"` 查看 `tableName` / `dbTable`。数据访问：`query Mapper --where "mappedTable=Y"`，或 `link contains --src intf:<Mapper 接口全名>`（方法清单与 `mapper:` 对象）→ `link mapperMapsTable` / `link mapperMapsEntity`；列名的对照看 Mapper 的 `resultMapId` / `sourceFile` |
| After the code changed / 代码变更之后 | Rebuild with `ke import start --repo <absolute path of the repository> --force` (importing the same repository again without it is skipped as idempotent and does not rebuild).<br>执行 `ke import start --repo <仓库绝对路径> --force` 重建（同仓库重复导入会幂等跳过，不会重建） |
| After the database schema changed / 数据库 schema 变更之后 | The same: rebuild with `import start --force` (the DDL is parsed again from the .sql files).<br>同上：`import start --force` 重建（DDL 从 .sql 重新解析） |
| Front-end structure, routes, stores, front-end-to-back-end chains / 前端结构、路由、Store、前后端链路的问题 | `query Component` / `Route` / `Store` / `ApiEndpoint` → traverse with `link references` / `routesTo` / `usedByStore` / `apiToBackend` (see [Import and snapshots](references/en-US/import-and-snapshots.md)).<br>`query Component` / `Route` / `Store` / `ApiEndpoint` → `link references` / `routesTo` / `usedByStore` / `apiToBackend` 遍历（见 [导入与快照](references/zh-CN/import-and-snapshots.md)） |
| Outbound calls of a gateway or a service / 网关或服务的出站调用问题 | `link callsOutboundApi --src mtd:<method id>` (method → the back-end API it calls) / `link calledByOutboundApi --src mtd:<back-end endpoint method id>` (reverse); when nothing is found, make sure the call path starts with a string literal and matches the path segments and the HTTP method of the back-end API (align differing prefixes with manual route rules).<br>`link callsOutboundApi --src mtd:<方法 id>`（方法 → 出站调用的后端接口）/ `link calledByOutboundApi --src mtd:<后端端点方法 id>`（反向）；查不到时确认调用路径以字符串字面量开头，并且与后端接口的路径段、HTTP 方法一致（前缀不一致时用人工路由规则对齐） |
| Tables read by a service method / 服务方法读哪些表 | `link sqlReferencesTable --src mtd:<method id>` (method → the tables referenced by inline SQL in its body) / `link tableReferencedBySql --src table:<table id>` (reverse); when nothing is found, make sure the SQL is written in the method body (or in a helper method of the same file that only assembles SQL, or in a constant), that the table name equals a name in the table structure, and that the repository was imported with its DDL or table structure (so that Table objects exist).<br>`link sqlReferencesTable --src mtd:<方法 id>`（方法 → 方法体里内联 SQL 引用的表）/ `link tableReferencedBySql --src table:<表 id>`（反向）；查不到时确认 SQL 写在方法体里（或同一文件里只负责拼出 SQL 的片段方法、常量里），表名与表结构里的表名一致，并且仓库导入时带了建表脚本或表结构（有 Table 对象） |
| The repository interface of an entity / 仓库接口管理哪个实体 | `link repositoryOfEntity --src intf:<interface id>` (interface → the entity it manages) / `link entityRepository --src cls:<class id>` (reverse); when nothing is found, make sure the interface names a parent of the repository family in its own `extends` list (such as `JpaRepository<Entity, …>`), that the first type argument is a concrete entity class, and that the source of the entity is in the same repository; sub-interfaces of the project's own generic repository interfaces are not recognized.<br>`link repositoryOfEntity --src intf:<接口 id>`（接口 → 它管理的实体类）/ `link entityRepository --src cls:<类 id>`（反向）；查不到时确认接口在自己的 `extends` 清单里写了仓库接口族的父接口（如 `JpaRepository<实体, …>`），第一个泛型实参是具体的实体类名，实体类的源码在同一个仓库里；项目自己的泛型仓库接口的子接口不识别 |
| A workspace of several repositories (a front-end repository and several back-end repositories) / 多仓工作区（前端库加多个后端库） | `ke import start --repo <absolute path of the aggregate root>` — every sub-repository is analyzed and merged automatically; when gateway paths do not match, check or add manual route rules in `.asdm/aos/aos-gateway-routes.json` and rebuild.<br>`ke import start --repo <聚合根目录的绝对路径>`——自动逐个子仓分析并合并；网关路径不匹配时检查或补充 `.asdm/aos/aos-gateway-routes.json` 人工路由规则后重建 |
| A request for a domain-scoped import (`--domain`) / 按域导入的请求（`--domain`） | Enterprise mode: make sure the role is member or higher and that the domain is registered and active (`ke blueprint list`), then run it. Personal mode: explain that locally only the softwareEng domain is supported, that several domains are a capability of enterprise mode, and how to connect.<br>企业版：确认角色是 member 或更高、域已注册并激活（`ke blueprint list`）之后执行；个人版：说明本地只支持 softwareEng 域，多域是企业版的能力并给出连接的指引 |
| "Show the ontology" "open the ontology graph" / 「查看本体可视化」「打开本体图谱」 | Personal mode: start `ke ui` (http://localhost:3012 by default, read-only browsing) and tell the user to open it in a browser; it runs in the foreground and ends with Ctrl+C. Enterprise mode: point the user's browser to the `aos-web` entry (API key login). Never use `ke serve` (deprecated; exit code 1).<br>个人版：启动 `ke ui`（默认 http://localhost:3012，只读浏览）并提示用户用浏览器访问；它是前台进程，Ctrl+C 退出。企业版：引导用户用浏览器访问 `aos-web` 入口（API Key 登录）。不要用 `ke serve`（已废弃，退出码 1） |
| A `ke` command returns 401 / `ke` 命令报 401 | The key is missing, invalid or revoked — run `ke login <key> --url <u>` again; see [Enterprise mode](references/en-US/enterprise-mode.md) for where keys come from.<br>key 缺失、无效或已吊销——重新 `ke login <key> --url <u>`；key 的来源见 [企业版模式](references/zh-CN/enterprise-mode.md) |
| A `ke` command returns 403 / `ke` 命令报 403 | The key is valid but the role is not enough — **do not retry the same command**; tell the user which role the operation needs (see the permission matrix) and suggest asking for a key of that role.<br>key 有效但角色不足——**不要重试同一条命令**，向用户说明这个操作需要的档位（对照角色权限矩阵），建议申请对应档位的 key |
| A query for the resources of another tenant returns 404 / 查询或拉取其他租户的资源时返回 404 | This is expected — tenant isolation: the snapshots, blueprints and analyzers of other tenants are answered as "not found" (404, which prevents enumeration). Use the API key of that tenant.<br>预期的行为——多租户隔离：其他租户的快照、蓝图、分析器一律以「不存在」应答（404，防止枚举）。用对应租户的 API Key 访问 |
| An upload in enterprise mode returns 409 JOB_CONFLICT / 企业版上传返回 409 JOB_CONFLICT | The server already has an active import job — wait until it finishes or is paused, then try again.<br>server 上已有活跃的导入任务——等它完成或暂停之后再试 |
| Resuming in a later session / 跨会话恢复 | Make sure the command line is installed → check the mode and that the data is ready → restore the context with `query` → go on.<br>确认命令行已安装 → 检查模式与数据是否就绪 → 用 `query` 恢复上下文 → 继续工作 |
| The installation failed, or `aos` still points to the old version / 命令行安装失败，或 `aos` 仍指向旧版 | Tell the user to run `ke upgrade` or to copy the install command again (the directory of the old version is kept, so the user can go back). A conflict warning about `aos` usually comes from the previous npm generation (command `aos`): handle it under "Uninstalling the previous-generation npm package", then have the user run the install command again.<br>提示用户执行 `ke upgrade`，或重新复制安装命令（旧版本的目录保留，可以回退）。`aos` 冲突的告警多是因为装着上一代 npm 包（命令 `aos`）：按「卸载 npm 旧版」处理后重新执行安装命令 |
| A `ke` command reports `no such table: aos_tenants` (or any `no such table`) / `ke` 命令报 `no such table: aos_tenants`（或任何 `no such table`） | Treat it as a broken version (an early package that did not ship the SQLite migrations) → upgrade as described under "Readiness check" → **the data directory does not have to be deleted: the migrations are applied automatically the first time the store is opened after the upgrade** → run the original command again; when it still fails, rebuild with `ke import start --repo <absolute path of the repository> --force`.<br>判定为坏版本（早期包没有随包分发 SQLite 的迁移 SQL）→ 按就绪检查的办法升级 → **数据目录不需要删除，升级后首次打开库时自动补齐全部迁移** → 重试原来的命令；仍然异常时 `ke import start --repo <仓库绝对路径> --force` 重建 |

## Output format / 输出格式

- **JSON by default.** stdout is a JSON array, which the agent parses easily — **the agent always uses the default JSON output.**
  **默认输出 JSON**：stdout 输出 JSON 数组，便于 agent 解析——**agent 一律使用默认的 JSON 输出**。
- **`--pretty`** prints a table that people read easily; it is for the user's own debugging in a terminal, and the agent does not use it.
  **`--pretty`**：人类可读的表格，只在用户自己于终端里调试时使用；agent 执行命令时不使用。
- **Exit codes:** `0` success, `1` failure.
  **退出码**：`0` 成功，`1` 失败。

## Command quick reference / 常用命令速查

**English.** Query commands take `--snapshot "$SNAPSHOT_ID"` (see "Pinning the snapshot"). Every command, option and example is in the [command reference](references/en-US/commands.md).
**中文。** 查询类的命令都附加 `--snapshot "$SNAPSHOT_ID"`（见「快照固定」）。完整的命令、参数与示例见 [命令参考](references/zh-CN/commands.md)。

| Purpose / 目的 | Command / 命令 |
|---|---|
| Query objects (all, by condition, only some fields) / 查询对象（全部、按条件、只取指定字段） | `ke query <type> --all`, `ke query <type> --where "<condition>"`, `--field "id,name"` |
| Count objects / 统计数量 | `ke count <type> [--where "<condition>"]` |
| Traverse links / 遍历链接 | `ke link <link> --src <object ID>` |
| Run a controlled action / 执行受控动作 | `ke action markReviewed` / `ke action addNote --params '{…}'` |
| Build or rebuild the ontology / 构建、重建本体 | `ke import start --repo <absolute path> [--force]` |
| Watch and control an import job / 导入任务的观测与控制 | `ke import status` / `pause` / `resume <jobId>` |
| Connection and identity / 连接与身份 | `ke login <key> --url <u>`, `ke whoami`, `ke server status` / `connect` / `disconnect` |
| Snapshots / 快照 | `ke snapshot list` |
| Ontology visualization (personal mode) / 本体可视化（个人版） | `ke ui` |

## References / 参考文档

**English.** The details are in the reference documents below, one set per language.
**中文。** 细节按主题分在下面的参考文档里（每种语言一套）。

| Topic / 主题 | English | 中文 |
|---|---|---|
| CLI readiness check: the PowerShell script and uninstalling the old npm package / 命令行就绪检查（PowerShell 版脚本、卸载旧版 npm 包） | [CLI readiness check](references/en-US/cli-readiness.md) | [命令行就绪检查](references/zh-CN/cli-readiness.md) |
| Enterprise mode: initialization, the permission matrix, snapshot migration, the daemon, blueprints and analyzers, multi-tenancy, the Web UI / 企业版模式（初始化、角色权限矩阵、快照迁移、daemon、蓝图与分析器、多租户、Web 界面） | [Enterprise mode](references/en-US/enterprise-mode.md) | [企业版模式](references/zh-CN/enterprise-mode.md) |
| Import and snapshots: the data directory, checking whether the ontology is built, import jobs, ontology visualization, front-end analysis and aggregate workspaces / 导入与快照（数据目录、检查是否已构建、导入任务、本体可视化、前端分析与多仓聚合） | [Import and snapshots](references/en-US/import-and-snapshots.md) | [导入与快照](references/zh-CN/import-and-snapshots.md) |
| Ontology model: object types, links, actions / 本体模型（对象类型、链接、动作） | [Ontology model](references/en-US/ontology-model.md) | [本体模型](references/zh-CN/ontology-model.md) |
| Command reference / 命令参考 | [Command reference](references/en-US/commands.md) | [命令参考](references/zh-CN/commands.md) |
| Analysis guide and technical limits / 分析指南与技术限制 | [Analysis guide](references/en-US/analysis-guide.md) | [分析指南](references/zh-CN/analysis-guide.md) |
