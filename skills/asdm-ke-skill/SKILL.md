---
name: asdm-ke-skill
description: "Query the code ontology of Java and front-end repositories with the ASDM KE command line (ke; ASDM Knowledge Engine): packages, classes, interfaces, methods, call chains and reverse call chains, change-impact analysis, inheritance and interface implementations, database tables, foreign keys, entity-table mapping, MyBatis mappers, JPA repository interfaces, and front-end components, routes, stores and API call sites. Use when the user asks about the structure of a project, who calls a method, what a change affects, which methods are tests, API endpoints, data models or complex methods exist, or asks to build or refresh the ontology, browse it or connect to a team server. The skill has no command line of its own: it guides the agent and needs the separately installed ke CLI 0.3.16 or later (not published on npm; install it with the command copied from the KE Personal Edition page of the ASDM Account Center at https://account.asdm.ai or from an enterprise console)."
license: Apache-2.0
compatibility: "Requires ke 0.3.16 or later (the command line of ASDM KE, not published on npm: copy its install command from the KE Personal Edition page of the ASDM Account Center at https://account.asdm.ai after signing up, or from the console of an enterprise deployment), Node.js 18 or later, and a Java (Maven or Gradle) or front-end (Vue, React, TypeScript, Dart) repository or a multi-repository workspace. The agent runs it from a shell and reads and writes config.json in the directory of the skill."
metadata:
  author: asdm-ai
  version: "0.1.0-dev"
allowed-tools: Bash(ke:*), Bash(npm ls:*), Bash(npm uninstall:*), Read, Write
---

# ASDM KE 代码本体分析 skill

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

**中文。** ASDM KE（ASDM Knowledge Engine，ASDM 知识引擎）是 [ASDM](https://asdm.ai)（AI-First System Development Methodology）的代码本体分析组件。企业私有化部署的环境里，大模型的能力受限（上下文窗口小、生成慢），直接扫描大型代码库会让响应很慢，分析质量也会下降。ASDM KE 预先把代码分析成语义层，agent 用查询代替逐文件扫描，在超大型代码项目里保持响应速度与分析的准确度。

## 概述

**中文。** 本 skill 让 AI coding agent 通过 `ke` 命令行查询代码仓库的结构化本体——包、类、方法、依赖、调用关系，以及数据库表与 MyBatis Mapper 的映射——不必扫描全部源码。本 skill 自身不带程序：它引导 agent 使用另行安装的 `ke` 命令行（0.3.16 或更高）。

**两种运行模式**（同一个命令行、同一个 skill，数据互不相通）：

| | 个人版（本地模式） | 企业版（server 模式） |
|---|---|---|
| 数据存储 | 本地 SQLite（`~/.asdm/aos`） | 中心 `aos-server`（MySQL） |
| 数据写入 | `ke import start` 直连本地库 | `ke import start` 三段上传（init → batch → commit，gzip 批体） |
| 鉴权 | 无（个人本地数据） | 全部接口强制 API Key（Bearer——四档角色） |
| 可视化 | `ke ui`（:3012 只读宿主） | `aos-web` 容器（Web UI，API Key 登录态） |
| 特有能力 | — | 按域导入（`--domain`）、蓝图与分析器管理、多租户、daemon 派发导入、快照迁移 |
| 适用 | 个人开发者本机 | 团队或组织共享同一份本体数据 |

**自闭环设计**：把本 skill 的目录（`asdm-ke-skill/`）装进任意 Java 代码库的 agent skills 目录（例如 `.codebuddy/skills/`），agent 即可自动识别并使用。本体数据统一存放在用户主目录下的默认数据目录 `~/.asdm/aos`，不进入代码库；skill 目录里只保存快照固定配置 `config.json`。`ke` 命令行未安装或版本过低时，agent 按下文「前提」与「就绪检查」引导用户安装，不自动安装、不自行升级。

## 什么时候用

**中文。** 用户表达出下面的意图时主动使用本 skill，不必等用户点名要用 ASDM KE。

| 用户意图 | 典型表述 | 命令 |
|---|---|---|
| 了解项目结构 | 「这个项目有哪些模块？」「包结构是什么样的？」「有多少个类？」 | `query Package --all` + `query Class --all` |
| 查找类或方法的定义 | 「UserService 在哪里定义？」「getUser 方法在哪个类？」 | `query Class --where "name=UserService"` |
| 分析继承关系 | 「BaseController 被谁继承了？」「这个 DTO 继承了哪个 model？」 | 正向：`link extends --src cls:...`；反向（被谁继承）：`query Class --where "extendsClassIds=cls:..."` |
| 正向调用链 | 「OrderController.create 调用了哪些方法？」「这个方法的调用链是什么？」 | `link calls` |
| 反向调用链（变更影响） | 「谁调用了这个方法？」「修改 getUser 会影响哪些代码？」「变更影响分析」 | `link calledBy` |
| 接口与实现 | 「UserService 接口有哪些实现类？」「DAO 接口定义了哪些方法？」 | 反查实现类：`query Class --where "implementsInterfaceIds=intf:..."`；接口方法：`link contains --src intf:...` |
| 包间依赖 | 「controller 包依赖了哪些包？」「模块间的依赖关系」 | `link dependsOn` |
| 外部依赖 | 「这个方法调用了哪些 Spring 框架的方法？」「用到了哪些外部库？」 | `link calls`（`ext:` 虚拟对象）+ `link usesDependency` |
| 构建或重建本体 | 「构建本体」「分析当前项目」「代码有变动，重新分析」 | `import start --repo <绝对路径>`（变更后加 `--force`；同仓库重复导入幂等跳过） |
| 接入团队服务器 | 「连接服务器」「用团队共享的本体」「上传到服务器」 | 企业版初始化：`ke login` + `whoami` 确定角色 |
| 本体可视化 | 「查看本体图谱」「在浏览器查看本体」「启动可视化服务」 | 个人版 `ke ui`（:3012）；企业版引导 Web UI（`aos-web` 入口，API Key 登录）；不要用已废弃的 `ke serve` |
| 辅助代码评审 | 「帮我 review 这个类的结构」「标记这个类已审查」 | `action markReviewed` + `action addNote`（企业版的 readonly-user 档不可用） |
| 复杂度分析 | 「哪些方法复杂度高？」「这个方法的圈复杂度是多少？」「找出高风险代码」 | `query Method --where "complexity"` |
| 测试方法识别 | 「项目有哪些测试方法？」「测试覆盖率怎样？」「哪些是单元测试？」 | `query Method --where "isTest=true"` |
| API 端点检测 | 「项目有哪些 API 端点？」「这个接口暴露了哪些 HTTP 方法？」「Spring 或 JAX-RS 端点」「后端能认出多少个接口？」 | `query Method --where "endpointInfo"`；只要数量时用 `count Method --where "endpointInfo"`（与统计端点 `endpointMethodCount` 同口径） |
| 断链原因分析 | 「前端调用的接口哪些连不上后端？」「为什么断？」「缺不缺网关规则？」 | 企业版统计端点的 `breakReasonCounts`（路径未匹配、方法不一致、缺少网关规则、后端接口未识别四类计数；个人版没有入口） |
| 数据模型识别 | 「项目有哪些数据模型？」「JPA Entity 有哪些？」「哪些类是 Lombok 数据类？」 | `query Class --where "isDataModel=true"` |
| Javadoc 查询 | 「这个方法的文档是什么？」「这个类的说明是什么？」 | `query Method --where "name=xxx"` 查看 `description` |
| Lambda 分析 | 「哪些方法用了 Lambda？」「Stream 操作链在哪些方法中？」 | `query Method --where "lambdaCount>0"` |
| 数据库表结构查询 | 「数据库有哪些表？」「这张表有哪些列、什么类型？」「表注释和列注释是什么？」 | `query Table --all` / `query Table --where "name=xxx"` |
| 外键关系分析 | 「这张表引用了哪些表？」「删除这张表会影响哪些表？」「表间关系图」 | `link fkReferences --src table:xxx` + `fkDetails` |
| 实体与表的映射 | 「这个实体类对应哪张表？」「Loan 映射的表名？」「这张表对应哪个实体类？」「审计字段在数据库里叫什么？」 | `link entityTable --src cls:<实体类全名>`（实体 → 表）/ `link entityOf --src table:<表名>`（表 → 实体），JPA 与 MyBatis 实体都覆盖；或 `query Class --where "name=Loan"` 查看 `tableName` / `dbTable` |
| MyBatis POJO 识别 | 「OmsCartItem 是数据模型吗？」「MyBatis 的 POJO 类有哪些？」 | `query Class --where "dataModelType=MyBatis POJO" --all` |
| Mapper 数据访问分析 | 「这个 Mapper 操作哪张表？」「这个 Mapper 接口有哪些方法？」「表的数据访问层覆盖了多少？」「哪些表没有 Mapper？」 | `link mapperMapsTable` / `mapperMapsEntity`（从 `mapper:` 对象出发）；`link contains --src intf:<Mapper 接口全名>`（方法清单与挂在它下面的 `mapper:` 对象）；`query Mapper --where "mappedTable=<表名>"`（由表反查） |
| 列名与属性名的映射 | 「product_sku_id 列对应哪个 Java 属性？」「resultMap 在哪个 XML？」 | `query Mapper --where "mappedTable=xxx"`（`sourceFile` + `resultMapId` 定位） |
| 全栈链路追踪 | 「从 Controller 到数据库表的完整链路？」「这个功能最终操作哪张表？」 | `link calls` + `mapperMapsTable` 组合 |
| 数据库 schema 变更影响 | 「给这张表加列需要改哪些代码？」「schema 变更的影响面」 | `query Table` + 反查 Mapper 与 POJO |
| 技术栈判定 | 「这个项目是 JPA 还是 MyBatis？」「持久化技术栈的证据」 | `query Class --where "dataModelType=..."` + `query Mapper --all` |
| 前端组件结构 | 「前端有哪些组件？」「UserList 组件在哪个文件？」「组件引用了哪些组件？」 | `query Component --all` / `link references --src comp:...` |
| 路由清单 | 「项目有哪些页面路由？」「这个路由渲染哪个组件？」「路由的层级结构」 | `query Route --all` / `link routesTo --src route:...` |
| 状态管理分析 | 「有哪些全局 Store？」「哪些组件用了 user Store？」 | `query Store --all` / `link usedByStore --src store:...` |
| 前端 API 调用点 | 「前端调用了哪些后端接口？」「这个页面的请求发到哪里？」 | `query ApiEndpoint --all` |
| 接口契约（OpenAPI） | 「契约里的 listUser 对应哪个路径？」「契约操作由哪个后端方法处理？」「契约里的操作被哪个前端函数调用？」 | `query ApiEndpoint --where "operationId=..."` / `link apiToBackend --src api:...` / `link calledBy --src api:...` |
| 前后端链路 | 「这个接口对应哪个后端方法？」「前端到后端的完整调用链」 | `link apiToBackend --src api:...` / `link backendToApi --src mtd:...` |
| 网关出站调用 | 「网关的这个方法调用了后端哪个接口？」「这个后端接口被哪些服务调用？」 | `link callsOutboundApi --src mtd:...` / `link calledByOutboundApi --src mtd:...` |
| 服务方法读哪些表 | 「这个方法读了哪几张表？」「这张表被哪些方法读？」 | `link sqlReferencesTable --src mtd:...`（方法 → 方法体里内联 SQL 引用的表）/ `link tableReferencedBySql --src table:...`（反向） |
| 仓库接口管理哪个实体 | 「这个仓库接口写的是哪张表？」「这个实体的仓库接口是哪个？」 | `link repositoryOfEntity --src intf:...`（接口 → 它管理的实体类）/ `link entityRepository --src cls:...`（反向）；再经 `entityTable` 到数据表 |
| 前端模块依赖 | 「前端模块间的 import 关系？」「这个文件被谁引入？」 | `link imports` / `link importedBy --src mod:...` |
| 多仓聚合工作区 | 「这个工作区有前端库和多个后端库，一起分析」「跨仓库的调用关系」 | `ke import start --repo <聚合根目录>`（自动逐个子仓分析并合并） |

**不触发的场景**（用其他工具）：

| 用户意图 | 应使用 |
|---|---|
| 写、改或生成代码 | AI agent 自身的能力 |
| 编译、构建、运行 | Maven 或 Gradle 命令行 |
| 单元测试 | Maven 或 Gradle + JUnit |
| 静态代码检查 | SonarQube、Checkstyle、SpotBugs |
| 非 Java 且非前端的项目 | 语言专用的工具 |

## 前提

**中文。** 使用本 skill 之前具备：

- **Node.js 18 或更高。**
- **`ke` 命令行 0.3.16 或更高。** 本 skill 的全部能力都要求这个版本；它不在 npm 上发布，`npm install -g` 安装不了它，任何情况下都不要用 `npm install -g` 安装或升级。
- **目标代码库**是 Java 项目（Maven 或 Gradle）、前端项目（Vue2、Vue3、React，含 Dart 的 Flutter 工程），或者 Java 加前端的 全栈仓库、多仓聚合工作区。
- **个人版**：不需要环境变量（命令行默认使用本地 SQLite，数据目录默认是 `~/.asdm/aos`，首次执行命令时自动初始化）。
- **企业版**：可达的 `aos-server` 基址和一把 API Key（四档中的任意一档；来源见 [企业版模式](references/zh-CN/enterprise-mode.md)）。

**安装 `ke` 命令行**：它用一条命令安装。个人版用户到 asdm.ai 用户中心（`https://account.asdm.ai`）注册并登录，在控制台的「KE 个人版」页面选择系统后点「复制命令」，把命令粘贴到终端执行；企业版部署的用户在控制台首页的「工具下载」卡片复制安装命令。命令里带一张一次性票据，15 分钟内有效，过期后重新复制一条即可。安装后执行 `ke --version` 确认，以后用 `ke upgrade` 更新。agent 不持有用户的安装凭证：`ke` 命令行未安装或版本过低时，**提示用户按上面的办法安装或升级，并等待用户完成**，不自动安装、不自行升级（见「就绪检查」）。

## 初始化流程（重要——agent 首次使用时必须执行）

**中文。** agent 在本会话首次执行任何 `ke` 命令之前，按下面的流程确定运行模式并完成初始化：

```
① 命令行就绪检查 → ② 模式探测（ke server status）
   ├─ local（未连接）→ ③ 个人版初始化：本地构建本体 → 固定快照
   └─ server（已连接）→ ④ 企业版初始化：确认登录态与角色 → 按角色确定操作范围
```

1. **命令行就绪检查**：运行「就绪检查」一节的脚本（`REQUIRED_VERSION` 为 `0.3.16`）。
2. **模式探测与首次提示**：按「运行模式的探测、提示与切换」执行 `ke server status`，向用户提示当前模式并告知可以切换，然后按结果分流：
   - 输出 `模式: local（未连接 server）` → 走个人版路径（③）；
   - 输出 `模式: server（已连接）` 以及 URL 与 token 掩码 → 走企业版路径（④）；
   - 用户在会话中要求切换模式（「切换到企业版」「连接服务器」「用团队本体」「上传到服务器」「切换到个人版」等）→ 先按该节的「切换模式」处理，再走对应的路径（切换后固定的快照要重新定位）。

### ③ 个人版初始化（本地模式——构建本体并固定快照）

**中文。** 用户说「构建本体」（或旧称「构建本地」）及类似表述时，agent 执行：

```bash
# 1. 确定代码库根目录（通常是当前工作目录或 git 仓库根目录）与 Skill 目录
REPO_ROOT=$(pwd)
SKILL_DIR="$REPO_ROOT/.codebuddy/skills/asdm-ke-skill"   # 本 skill 所在的目录

# 2. 构建本体（分析在本机执行，数据写入默认数据目录 ~/.asdm/aos 的 SQLite 库，首次自动初始化）
# 自动检测仓库内 .sql 文件（DDL）与 MyBatis Mapper XML、前端源码，无需额外参数
# ⚠ --repo 必须传绝对路径（$REPO_ROOT）：sourceId 取自路径 basename，传 "." 会产生 sourceId="."
#   导致不同仓库命中同一五元组（冲突/幂等跳过，数据不导入）
ke import start --repo "$REPO_ROOT"

# 3. 固定快照：从导入结果 JSON（stdout 末行）读取 "snapshotId" 字段，写入 Skill 目录 config.json
#    （agent 直接读取上面输出的 snapshotId 写入即可；shell 自动提取亦可——首个命中即最终快照 ID：
#      grep -oE '"snapshotId": ?"[0-9a-f-]{36}"' <输出> | head -1 | grep -oE '[0-9a-f-]{36}'）
echo '{"snapshotId": "<导入结果中的 snapshotId>"}' > "$SKILL_DIR/config.json"

# 4.（推荐）验证
ke query Repository --all --snapshot "$SNAPSHOT_ID"
```

**中文。** 要点：

- **个人版的边界**：本地 SQLite 模式只支持内置的 `softwareEng` 蓝图域——`import start --domain <其他域>` 会被拒绝（退出码 1，并提示企业版的路径）。多蓝图、多域是企业版模式的能力；个人版的本地查询引擎固定按内置蓝图装配。
- **stdout 输出契约**：`import start` 默认只打印步骤进度行（含各步耗时）与最终结果 JSON——**stdout 的末行就是结果**，agent 直接读取末行 JSON 取 `snapshotId`；批级事件流不回显（观测用 `ke job logs <jobId> --follow`；需要逐事件的 JSON 行时加 `--verbose`）。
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

构建完成后，agent 主动提示用户：「本体已构建完成。可以运行 `ke ui`，在浏览器（http://localhost:3012）里查看本体图谱。」

### ④ 企业版初始化

**中文。** 企业版模式下的初始化（取得 API Key、登录、按角色确定操作范围）见 [企业版模式](references/zh-CN/enterprise-mode.md)。agent 按 `ke whoami` 回显的角色确定本会话可以执行的操作范围；角色不足的命令会得到 403（key 无效或未登录是 401），不要反复尝试越权的命令，应向用户说明需要更高档位的 key。

## 就绪检查

**中文。** **agent 在执行任何 `ke` 命令之前，必须先检查命令行是否可用、版本是否满足要求。** 每个会话的第一次 `ke` 命令之前运行一次下面的脚本（agent 的 shell 是 PowerShell 或 cmd 时，用 [命令行就绪检查](references/zh-CN/cli-readiness.md) 里的 PowerShell 版）；同一会话内不必重复检查。命令行未安装或版本过低时，按脚本输出的提示引导用户（见「前提」里的安装办法），**等待用户完成后再继续**——agent 不自动安装、不自行升级，升级只由人显式触发，流水线也不得自动升级。检测到旧版 npm 包时的处理办法见同一个参考文档。

```bash
# ke CLI 就绪检查（macOS / Linux / Windows Git Bash）——每会话首次执行 ke 命令前运行一次
# 注意：变量后紧跟全角标点时必须写成 ${VAR}（macOS 自带 bash 3.2 会把紧跟其后的多字节字符误并入变量名）
REQUIRED_VERSION="0.3.16"

# 1) npm 全局安装的旧版残留（上一代 npm 包——命令名 aos；npm 轨的 @asdm-ai/asdm-ke）。
#    npm 上已无这些包，且旧命令 aos 会占用 ke 的兼容别名（安装器缺省告警并跳过别名）
NPM_OLD="$(npm ls -g --depth=0 2>/dev/null | grep -oE '(@[^/ ]+/)?(asdm-aos|asdm-ke)@[0-9][0-9A-Za-z.-]*' | sort -u | tr '\n' ' ')"

# 2) ke 是否可用（私有渠道 zip 安装：macOS / Linux 为 ~/.local/bin/ke，Windows 为 %LOCALAPPDATA%\ke-<ver>\bin）
if ! command -v ke > /dev/null 2>&1; then
  echo "ke CLI 未安装——请让用户安装：到 asdm.ai 用户中心（https://account.asdm.ai）注册并登录，在「KE 个人版」页面选择系统后点「复制命令」，把安装命令粘贴到终端执行；企业版部署的环境也可以在控制台首页的「工具下载」卡片复制安装命令。"
  for pkg in ${NPM_OLD}; do echo "本机装有上一代 npm 版 CLI（${pkg}）——它不是 ke 的别名，请先卸载：npm uninstall -g ${pkg%@*}"; done
  echo "安装完成后重新执行本命令。"
  exit 1
fi

# 3) 版本
INSTALLED_VERSION=$(ke --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
if [ -z "${INSTALLED_VERSION}" ] || [ "$(printf '%s\n' "${REQUIRED_VERSION}" "${INSTALLED_VERSION}" | sort -V | head -1)" != "${REQUIRED_VERSION}" ]; then
  echo "ke CLI 版本过低（当前: ${INSTALLED_VERSION:-空}，需要: >= ${REQUIRED_VERSION}）——请让用户升级：执行 ke upgrade，或到 asdm.ai 用户中心的「KE 个人版」页面重新复制安装命令（旧版本目录保留可回退）。 agent 不得自行升级。"
  exit 1
fi

# 4) npm 旧版残留 — ke 可用, 不阻断; 按「卸载 npm 旧版」提示用户
for pkg in ${NPM_OLD}; do echo "提示：检测到 npm 全局安装的旧版 CLI（${pkg}）——建议卸载：npm uninstall -g ${pkg%@*}"; done

# CLI 就绪后继续执行后续命令
ke --version
```

## 运行模式的探测、提示与切换

**中文。** 两个 skill（`asdm-ke-skill` 与 `asdm-ke-wiki-skill`）共用同一个 `ke` 命令行。**运行模式是机器级的连接状态**（记录在 `~/.asdm/aos/config.json` 的 `backend` 字段），由命令行决定，与当前用的是哪个 skill 无关；本节的规则在两个 skill 中逐字一致。

| | 个人版（本地模式） | 企业版（server 模式） |
|---|---|---|
| 判定 | 未连接 server | 已用 API Key 登录 |
| 数据 | 本地 SQLite `~/.asdm/aos` | 中心 `aos-server`（命令行是薄客户端：REST + API Key） |
| 导入 | `ke import start` 直写本地库 | `ke import start` 三段上传 |
| 能力边界 | 仅内置的 softwareEng 蓝图域 | 按域导入、团队共享快照、按角色鉴权 |

### 首次执行：先探测，再提示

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

### 切换模式（仅在用户明确要求时——agent 不自行切换）

| 用户意图（示例） | agent 的动作 |
|---|---|
| 切换到企业版：「切换到企业版」「连接服务器」「用团队本体」「上传到服务器」 | ① **向用户索取 API Key**；当前未连接时还要索取 server 基址（形如 `http://<host>:3011`）——agent 不得编造，也不得挪用其他来源的 key。② 执行 `ke login <key> --url <url>`：命令行先向 server 校验，通过后才落盘；401 表示 key 无效或已吊销，登录不会写入。③ `ke whoami` 确认租户与角色并告知用户。④ 按企业版初始化（key 的档位与来源、角色权限矩阵见 [企业版模式](references/zh-CN/enterprise-mode.md)） |
| 切换到个人版：「切换到个人版」「用本地数据」 | 执行 `ke server disconnect`（清除连接态，回到本地模式）→ 告知用户本地数据独立、本机尚无本体时需要先本地构建 → 按个人版初始化 |

**约束**：

- 两个数据面的快照互不相通：切换后 skill 目录 `config.json` 里固定的 `snapshotId` 属于切换前的数据面，必须按新的模式重新定位（企业版 `ke snapshot list`）或重建（个人版「构建本体」），并重新固定；
- 企业版连接态下 `--mode local` 与 `ke ui` 被拒绝（防止本地库与企业库两个数据面混用）——要回到本地必须先 `ke server disconnect`；
- `ke server disconnect` 会连同 server 地址与 API Key 一并清除，之后切回企业版需要重新提供；
- `ke server status` 显示 `不可达` 或 `凭证: 无效` 时如实告知用户（server 不可达，或 key 已失效、需要重新登录），不要改走个人版去读本地数据；
- API Key 以命令行参数传入，会留在 shell 历史与会话记录里；在意这一点的用户可以自己在终端执行 `ke login <key> --url <url>`，再让 agent 用 `ke server status` / `ke whoami` 复检；
- 切换对整台机器生效：其他会话与另一个 skill 也会跟着变，切换前向用户说明。

## 快照固定

**中文。** 查询默认指向最近一个 complete 的快照（`latest`，**不按来源过滤**——新快照导入后会自动漂移到最新）。本 skill 约定通过 skill 目录里的 `config.json` 固定快照（**两种模式通用**）：

1. 构建完成之后（个人版），或定位到目标快照之后（企业版 `snapshot list`），把 `snapshotId` 写进 **skill 目录根下的 `config.json`**（`$SKILL_DIR/config.json`；注意不是 `~/.asdm/aos/config.json`——那是 ASDM KE 命令行自身的存储配置）；
2. 之后所有 `query`、`link`、`action` 命令都附加 `--snapshot "$SNAPSHOT_ID"`，确保固定指向这个快照（跨仓库导入也不受影响）。

```bash
# 会话开始时读取固定快照 ID（执行一次）
SNAPSHOT_ID=$(jq -r .snapshotId "$SKILL_DIR/config.json")

# 后续查询均显式指定快照（个人版、企业版同一形态）
ke query Package --all --snapshot "$SNAPSHOT_ID"
ke link calls --src mtd:com.example.UserService.login --snapshot "$SNAPSHOT_ID"
```

例外：`import start/status/pause/resume`（按 jobId 操作）、`ui`（在页面里切换快照）、`login` 与 `whoami`（身份命令）不需要 `--snapshot`。查询之前先确认本体已经构建或接入，办法见 [导入与快照](references/zh-CN/import-and-snapshots.md)。

## agent 必须遵守的规则

**中文。** 下表按场景列出 agent 的做法；细目见各个参考文档。

| 用户意图或场景 | agent 的行为 |
|---|---|
| 任意 `ke` 命令（会话里的第一次） | 运行「就绪检查」的脚本（`REQUIRED_VERSION` 为 `0.3.16`）；未安装则提示用户到 asdm.ai 用户中心注册并登录，在「KE 个人版」页面复制安装命令后执行；版本过低则提示用户执行 `ke upgrade` 或重新复制安装命令。agent 不自行安装、不自行升级 |
| 检查脚本提示有 npm 旧版 | 按 [命令行就绪检查](references/zh-CN/cli-readiness.md) 的「卸载 npm 旧版」处理：说明原因并给出 `npm uninstall -g <包名>`，经用户确认后执行；卸载后让用户重新执行安装命令，注册 `aos` 别名 |
| 会话里第一次使用 ASDM KE | 按「初始化流程」执行：命令行检查 → 按「运行模式的探测、提示与切换」探测模式并**提示用户当前模式与切换方式** → 个人版本地构建，企业版登录并判定角色 |
| 「构建本体」「分析当前项目」（个人版） | 确认命令行已安装 → 执行 `ke import start --repo <仓库根目录的绝对路径>`（不要用 `.`，相对路径会产生 sourceId 歧义、导致跨仓库冲突），数据落在默认目录 `~/.asdm/aos`（自动包含 DDL、MyBatis 与前端分析；同仓库重复导入幂等跳过）→ **把结果里的 snapshotId 写入 `$SKILL_DIR/config.json`（固定快照）** → 提示用户可以运行 `ke ui` 查看本体可视化 |
| 「切换到企业版」「连接服务器」「用团队本体」「上传到服务器」 | 按「切换模式」处理：**向用户索取 API Key**（未连接时另需 server 基址）→ `ke login <key> --url <u>` → `ke whoami` 确认身份与角色 → **按角色权限矩阵确定本会话的操作范围并向用户说明** → `snapshot list` 定位快照并重新固定（库是空的、且角色是 member 或更高时执行导入；readonly-user 时说明只读的边界） |
| 「切换到个人版」「用本地数据」 | 按「切换模式」处理：`ke server disconnect` → 告知用户本地数据独立 → 个人版初始化（本机尚无本体时「构建本体」） |
| 查询或遍历类的请求 | 确认命令行已安装 → 检查数据是否就绪（个人版看 `config.json`，企业版看登录态）→ 未就绪则按初始化流程引导 → **读取 `$SKILL_DIR/config.json` 里的 snapshotId，所有 query、link、action 附加 `--snapshot`（固定快照，不随 latest 漂移）** |
| 接口的实现类、子类的查询（「谁实现了 X」「X 被谁继承」） | 先用 `query Interface/Class --where "name=X"` 取完整 ID → 再用 `query Class --where "implementsInterfaceIds=<intfId>"` 或 `"extendsClassIds=<clsId>"` 反查。不要从接口或父类出发用 `link implements` 或 `link extends`（它们是单向链接，返回空数组） |
| 数据库表结构、外键、表间关系的问题 | `query Table`（含 `columns`、`fkDetails`）→ `link fkReferences`；没有 Table 对象时提示「项目里没有 .sql 文件，或快照是旧版的，请重新构建本体」 |
| 实体与表、Mapper、列名的映射问题 | 实体与表：`link entityTable --src cls:<实体类全名>`（实体 → 表）/ `link entityOf --src table:<表名>`（表 → 实体），JPA 与 MyBatis 都覆盖；或 `query Class --where "name=X"` 查看 `tableName` / `dbTable`。数据访问：`query Mapper --where "mappedTable=Y"`，或 `link contains --src intf:<Mapper 接口全名>`（方法清单与 `mapper:` 对象）→ `link mapperMapsTable` / `link mapperMapsEntity`；列名的对照看 Mapper 的 `resultMapId` / `sourceFile` |
| 代码变更之后 | 执行 `ke import start --repo <仓库绝对路径> --force` 重建（同仓库重复导入会幂等跳过，不会重建） |
| 数据库 schema 变更之后 | 同上：`import start --force` 重建（DDL 从 .sql 重新解析） |
| 前端结构、路由、Store、前后端链路的问题 | `query Component` / `Route` / `Store` / `ApiEndpoint` → `link references` / `routesTo` / `usedByStore` / `apiToBackend` 遍历（见 [导入与快照](references/zh-CN/import-and-snapshots.md)） |
| 网关或服务的出站调用问题 | `link callsOutboundApi --src mtd:<方法 id>`（方法 → 出站调用的后端接口）/ `link calledByOutboundApi --src mtd:<后端端点方法 id>`（反向）；查不到时确认调用路径以字符串字面量开头，并且与后端接口的路径段、HTTP 方法一致（前缀不一致时用人工路由规则对齐） |
| 服务方法读哪些表 | `link sqlReferencesTable --src mtd:<方法 id>`（方法 → 方法体里内联 SQL 引用的表）/ `link tableReferencedBySql --src table:<表 id>`（反向）；查不到时确认 SQL 写在方法体里（或同一文件里只负责拼出 SQL 的片段方法、常量里），表名与表结构里的表名一致，并且仓库导入时带了建表脚本或表结构（有 Table 对象） |
| 仓库接口管理哪个实体 | `link repositoryOfEntity --src intf:<接口 id>`（接口 → 它管理的实体类）/ `link entityRepository --src cls:<类 id>`（反向）；查不到时确认接口在自己的 `extends` 清单里写了仓库接口族的父接口（如 `JpaRepository<实体, …>`），第一个泛型实参是具体的实体类名，实体类的源码在同一个仓库里；项目自己的泛型仓库接口的子接口不识别 |
| 多仓工作区（前端库加多个后端库） | `ke import start --repo <聚合根目录的绝对路径>`——自动逐个子仓分析并合并；网关路径不匹配时检查或补充 `.asdm/aos/aos-gateway-routes.json` 人工路由规则后重建 |
| 按域导入的请求（`--domain`） | 企业版：确认角色是 member 或更高、域已注册并激活（`ke blueprint list`）之后执行；个人版：说明本地只支持 softwareEng 域，多域是企业版的能力并给出连接的指引 |
| 「查看本体可视化」「打开本体图谱」 | 个人版：启动 `ke ui`（默认 http://localhost:3012，只读浏览）并提示用户用浏览器访问；它是前台进程，Ctrl+C 退出。企业版：引导用户用浏览器访问 `aos-web` 入口（API Key 登录）。不要用 `ke serve`（已废弃，退出码 1） |
| `ke` 命令报 401 | key 缺失、无效或已吊销——重新 `ke login <key> --url <u>`；key 的来源见 [企业版模式](references/zh-CN/enterprise-mode.md) |
| `ke` 命令报 403 | key 有效但角色不足——**不要重试同一条命令**，向用户说明这个操作需要的档位（对照角色权限矩阵），建议申请对应档位的 key |
| 查询或拉取其他租户的资源时返回 404 | 预期的行为——多租户隔离：其他租户的快照、蓝图、分析器一律以「不存在」应答（404，防止枚举）。用对应租户的 API Key 访问 |
| 企业版上传返回 409 JOB_CONFLICT | server 上已有活跃的导入任务——等它完成或暂停之后再试 |
| 跨会话恢复 | 确认命令行已安装 → 检查模式与数据是否就绪 → 用 `query` 恢复上下文 → 继续工作 |
| 命令行安装失败，或 `aos` 仍指向旧版 | 提示用户执行 `ke upgrade`，或重新复制安装命令（旧版本的目录保留，可以回退）。`aos` 冲突的告警多是因为装着上一代 npm 包（命令 `aos`）：按「卸载 npm 旧版」处理后重新执行安装命令 |
| `ke` 命令报 `no such table: aos_tenants`（或任何 `no such table`） | 判定为坏版本（早期包没有随包分发 SQLite 的迁移 SQL）→ 按就绪检查的办法升级 → **数据目录不需要删除，升级后首次打开库时自动补齐全部迁移** → 重试原来的命令；仍然异常时 `ke import start --repo <仓库绝对路径> --force` 重建 |

## 输出格式

**中文。**

- **默认输出 JSON**：stdout 输出 JSON 数组，便于 agent 解析——**agent 一律使用默认的 JSON 输出**。
- **`--pretty`**：人类可读的表格，只在用户自己于终端里调试时使用；agent 执行命令时不使用。
- **退出码**：`0` 成功，`1` 失败。

## 常用命令速查

**中文。** 查询类的命令都附加 `--snapshot "$SNAPSHOT_ID"`（见「快照固定」）。完整的命令、参数与示例见 [命令参考](references/zh-CN/commands.md)。

| 目的 | 命令 |
|---|---|
| 查询对象（全部、按条件、只取指定字段） | `ke query <类型> --all`、`ke query <类型> --where "<条件>"`、`--field "id,name"` |
| 统计数量 | `ke count <类型> [--where "<条件>"]` |
| 遍历链接 | `ke link <链接> --src <对象 ID>` |
| 执行受控动作 | `ke action markReviewed` / `ke action addNote --params '{…}'` |
| 构建、重建本体 | `ke import start --repo <绝对路径> [--force]` |
| 导入任务的观测与控制 | `ke import status` / `pause` / `resume <jobId>` |
| 连接与身份 | `ke login <key> --url <u>`、`ke whoami`、`ke server status` / `connect` / `disconnect` |
| 快照 | `ke snapshot list` |
| 本体可视化（个人版） | `ke ui` |

## 参考文档

**中文。** 细节按主题分在下面的参考文档里（每种语言一套）。

| 主题 | 中文 | English |
|---|---|---|
| 命令行就绪检查（PowerShell 版脚本、卸载旧版 npm 包） | [命令行就绪检查](references/zh-CN/cli-readiness.md) | [CLI readiness check](references/en-US/cli-readiness.md) |
| 企业版模式（初始化、角色权限矩阵、快照迁移、daemon、蓝图与分析器、多租户、Web 界面） | [企业版模式](references/zh-CN/enterprise-mode.md) | [Enterprise mode](references/en-US/enterprise-mode.md) |
| 导入与快照（数据目录、检查是否已构建、导入任务、本体可视化、前端分析与多仓聚合） | [导入与快照](references/zh-CN/import-and-snapshots.md) | [Import and snapshots](references/en-US/import-and-snapshots.md) |
| 本体模型（对象类型、链接、动作） | [本体模型](references/zh-CN/ontology-model.md) | [Ontology model](references/en-US/ontology-model.md) |
| 命令参考 | [命令参考](references/zh-CN/commands.md) | [Command reference](references/en-US/commands.md) |
| 分析指南与技术限制 | [分析指南](references/zh-CN/analysis-guide.md) | [Analysis guide](references/en-US/analysis-guide.md) |
