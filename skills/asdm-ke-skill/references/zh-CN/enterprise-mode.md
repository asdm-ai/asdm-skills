# Enterprise mode / 企业版模式

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/enterprise-mode.md) ｜ 中文

企业版（server 模式）下，本体数据在中心 `aos-server` 上，`ke` 命令行是薄客户端（REST + Bearer API Key）。本页讲企业版的初始化、角色权限矩阵与专属能力。

## 企业版（server 模式）

数据在中心服务器上，CLI 为薄客户端（REST + Bearer API Key，零本地数据库依赖）：

- 连接态由 `ke login` / `ke server connect --token` 写入 `~/.asdm/aos/config.json` 的 `backend.{kind,url,token}`（0600）——此后所有命令零参数自动走 server 模式
- 未登录的临时形态：`AOS_SERVER_URL` + `AOS_SERVER_TOKEN` 环境变量 + `--mode server`（或单次 `--token`）
- 模式的探测、会话首次提示与切换规则见 `SKILL.md` 的「运行模式的探测、提示与切换」（`ke server status` / `ke whoami` / `ke login` / `ke server disconnect`）
- **模式互斥**：连接态下 `--mode local` 与 `ke ui` 被拒绝（防 split-brain）——企业版浏览走 Web UI

## 企业版初始化（server 模式——获取 API Key、登录、按角色定操作范围）

企业版模式下，本体数据在中心 aos-server 上（团队共享），CLI 为薄客户端（REST + Bearer API Key）。

### 4a. 确认服务端与 API Key 来源

用户需提供两样东西：**server 基址**（如 `http://aos.example.com:3011`）与 **API Key**。API Key 的来源（agent 可向用户解释）：

| key 档位 | 来源 |
|---|---|
| platform-admin | 全新栈首启 server 自动生成 superadmin key，**一次性输出到 server 启动日志**（`grep "bootstrap platform-admin key"`；仅此一次显示）——或既有 platform-admin 签发 |
| tenant-admin | 仅 platform-admin 可签发：创建租户（`POST /api/tenants`——响应一次性含该租户 tenant-admin key）或补签 |
| member / readonly-user | tenant-admin / platform-admin 经 Web「配置 → 用户管理」页或 API 派生 |

> key 签发一次性回显（服务端只存 sha256 哈希，之后不可取回）。**给 agent 用的查询凭证建议用最小权限档**（纯查询场景 readonly-user，需要导入的场景 member）。

### 4b. 连接与登录（一步完成校验与落盘）

```bash
# 方式 A（推荐——login 一步完成 whoami 校验 + config 落盘 0600，日常命令零参数走 server 模式）：
ke login <API-Key> --url http://<server-host>:3011
# 输出：已登录 http://…（租户 <tenantId>，角色 <role>）——API Key 已写入 config.json，权限 0600

# 方式 B（connect 携 key 一步完成；⚠ 不带 --token 的 connect 会被 401 拒绝——全部接口强制 API Key 鉴权）：
ke server connect --url http://<server-host>:3011 --token <API-Key>

# 验证身份（回显 {tenantId, role}）：
ke whoami

#（可选）临时形态（不落盘的单次会话）：环境变量 + 显式 --mode
export AOS_SERVER_URL='http://<server-host>:3011'
export AOS_SERVER_TOKEN='<API-Key>'
ke --mode server query Package --all
```

凭证解析链：`--token` 显式参数 > config 落盘值（`login` 成功即落盘，后续命令零参数）> `AOS_SERVER_TOKEN` 环境变量。

### 4c. 角色判定与操作范围（agent 必须按 whoami 回显的角色执行）

`ke whoami` 回显角色后，**agent 按下表确定本会话可执行的操作范围**——角色不足的命令会得到 403（key 无效/未登录为 401），不要反复尝试越权命令，应向用户说明需要更高档位 key：

## 角色与权限矩阵（四档——企业版模式）

身份即密钥：每把 API Key 绑定 `(租户, 角色)`。

| 能力面 | 具体指令 / 动作 | platform-admin | tenant-admin | member | readonly-user |
|---|---|---|---|---|---|
| **身份** | `ke whoami` 身份回显 | ✅ | ✅ | ✅ | ✅ |
| **查询浏览** | `query` / `link` / `count` / `snapshot list` / 快照切换（`POST /api/snapshots/select`） | ✅（**全域**） | ✅（本租户） | ✅（本租户） | ✅（本租户） |
| **只读元数据** | `blueprint/analyzer list·install·update·remove`（列表与分发件下载）、域详情、兼容矩阵 | ✅ | ✅ | ✅ | ✅ |
| **任务观测** | `import status` / `job logs` / 任务列表与详情 | ✅ | ✅ | ✅ | ✅ |
| **overlay 标注** | `action markReviewed` / `action addNote` | ✅ | ✅ | ✅ | ❌（只读档——设计上不应执行写入类动作） |
| **导入数据** | `ke import start --repo <path>`（三段上传 init/batch/commit） | ✅ | ✅ | ✅ | ❌ 403 |
| **任务执行** | `ke daemon start/stop/status/logs/restart`（领取/回报派发任务） | ✅ | ✅ | ✅ | ❌ 403 |
| **蓝图注册** | 蓝图/分析器 zip 上传注册、激活、下架（HTTP API 或 Web 管理页） | ✅ | ✅ | ❌ 403 | ❌ 403 |
| **runtime 管理** | PATCH 名称 / 仓库白名单 | ✅ | ✅ | ❌ 403 | ❌ 403 |
| **密钥管理** | key 元数据查看 / 吊销（即刻 401） | ✅（任意租户） | ✅（本租户） | ❌ 403 | ❌ 403 |
| **签发 key** | member / readonly-user 档 | ✅（任意租户） | ✅（本租户） | ❌ 403 | ❌ 403 |
| | tenant-admin 档（防越权提权——仅平台管理员可签） | ✅ | ❌ | ❌ | ❌ |
| **租户管理** | 创建租户（响应含一次性租户管理员 key）/ 禁用租户（`POST /api/tenants` 等） | ✅ | ❌ | ❌ | ❌ |

**通用鉴权语义**（所有档一致）：

- **401 vs 403**：key 缺失/无效/已吊销 → `401 UNAUTHORIZED`（需重新 `ke login`）；key 有效但角色不足 → `403 FORBIDDEN`（换更高档位 key）
- **跨租户不可见**：他租户的快照、蓝图、分析器、任务、密钥一律以「不存在」应答（**404 防枚举**——不区分"无权限"与"不存在"）；platform-admin 例外（可管理任意租户）
- **单活跃导入任务**：同一 server 同时只允许一个活跃导入 job，冲突返回 409 `JOB_CONFLICT`

### 4d. 企业版快照定位

企业版无需本地构建——服务器上可能已有团队共享快照：

```bash
# 列出服务器上的源与快照（本租户可见范围）
ke --mode server snapshot list

# 查询默认指向该 server 当前引擎已加载的快照；如需固定，同样写入 $SKILL_DIR/config.json
#（与个人版同一机制——见 `SKILL.md` 的「快照固定」）
```

若服务器无快照且当前角色允许导入（member 及以上）：执行 `ke import start --repo <绝对路径>`（分析在本机跑，结果三段上传）——命令形态与个人版完全一致（连接态下自动走 server 后端）。**readonly-user 遇到空库**：提示用户「当前 key 为只读档，请让团队成员（member 及以上）执行导入，或向管理员申请更高档位 key」。

若用户想**把已有的个人版本地快照搬到服务器**（无需重新分析）：

```bash
ke migrate --to http://<server-host>:3011
# 个人 SQLite 快照 → 经三段上传直迁 server（输出双端计数对账 countsMatch）
```

## 企业版专属能力

### 快照迁移（个人版 → 服务器）

```bash
# 本地 SQLite 快照经三段上传直迁 server（无需重新分析；输出双端计数对账 countsMatch）
ke migrate --to http://<server-host>:3011
# 凭证走 login 落盘值或 AOS_SERVER_TOKEN（member 及以上角色）

# 离线运维通道（server 不在线/批量搬迁——直连 MySQL 拷库）
ke migrate --direct 'mysql://user:pass@host:3306/db'
```

### daemon（企业版导入执行端）

注册本机为 server 的常驻导入执行端（承接 Web 派发的导入任务；**仅 server 连接态**，member 及以上角色）：

```bash
ke daemon start        # 后台常驻（--foreground 前台运行；--name 自定义展示名）
ke daemon status       # pid/health 端口/runtimeId/uptime（JSON）
ke daemon logs -f      # 按日日志文件跟随（-n 最后 N 行）
ke daemon stop|restart
```

### 蓝图与分析器管理

蓝图（领域模型）与分析器（语言解析段）的打包与分发（zip + sha256 内容寻址）：

```bash
# 打包（开发者——在 aos 源码仓库内执行；缺省取 registry.json 首条目）
ke blueprint pack --domain <蓝图包目录> --out <输出目录>
ke analyzer pack --family <分析器包目录> --out <输出目录>

# 分发命令族（使用者——从 server 拉取安装到本地；全角色可用）
ke blueprint list                              # server 上可见的蓝图（内置平台目录 + 本租户注册行）
ke blueprint install <domain>[@<version>]      # 安装到本地（拉取 → 落地 → registry 记录）
ke blueprint update <domain>                   # 更新到最新版本
ke blueprint remove <domain>[@<version>]       # 移除本地安装
ke analyzer list / install / update / remove   # 同形态（键：java/sql/frontend 或分析器名）
```

> **zip 上传注册与激活**（tenant-admin 及以上）经 Web 管理页或 server HTTP API（`POST /api/blueprints` 等）执行——CLI 命令族不含 upload/activate。

### 多租户语义

- 每把 API Key 绑定 `(租户, 角色)`；数据按租户隔离
- 跨租户的快照/蓝图/分析器/任务/密钥一律以「不存在」应答（404 防枚举）
- platform-admin 可管理任意租户


## 企业版的 Web 界面（aos-web）

团队成员浏览器访问 `http://<server-host>`（aos-web 容器入口 :80/:443）——**无需安装任何东西**：

- **API Key 登录**：首次访问弹出登录页（登录后 key 存浏览器本地；401 失效重新登录）
- 导入页（连接指引 + 派发导入任务）、本体浏览（快照/包树/对象详情/依赖图/动作面板）、蓝图与分析器管理（tenant-admin+）、用户管理（tenant-admin+）

