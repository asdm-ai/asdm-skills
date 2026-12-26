# 安装、版本与更新

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/install.md) ｜ 中文

这里的页面适用于仓库里的每个 skill。`--skill <名称>` 指明 skill——`azure-devops-skill`、`asdm-backlogs-skill` 或 `asdm-ke-skill`——，安装之后命令行的路径写在各个 skill 的使用手册里。Node.js 20 或更高版本可以运行各个 skill；`asdm-backlogs-skill` 需要 Node.js 22.13 或更高版本。通用安装工具本身要求 Node.js 22.20 或更高版本。
## 1. 安装

四个渠道装的是同一批文件，按你的机器能访问什么来选。

| 渠道 | 需要 | 得到什么 |
|---|---|---|
| 通用安装工具，即 `skills` 命令 | GitHub | 一个 skill，装给一个 agent |
| npm 包 `@asdm-ai/asdm-skills` | npm 或它的镜像 | 整个包；其中的 skill 再由同一个安装工具放到位 |
| CodeBuddy 插件市场 | GitHub | 仓库的全部 skill，作为一个插件 |
| Claude Code 插件市场 | GitHub | 同上 |

运行 skill 需要 Node.js 20 或更高版本。通用安装工具自己要求 Node.js 22.20 或更高版本。

### 通用安装工具

```bash
# 装进当前项目；安装工具会询问装给哪个 agent
npx skills add asdm-ai/asdm-skills --skill <skill>

# 不询问，指定一个 agent（codebuddy、claude-code 等）
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -a codebuddy -y

# 自身不带命令行的 skill：它引导 agent，需要另行安装的 ke 命令行（见它的使用手册）
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill -a codebuddy -y

# 装到用户目录：在所有项目里都能用
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -g
```

`-a`（`--agent`）用来指定 skill 装给哪个 agent。本集合的目标取值是 `codebuddy`；其余可以填的 agent 见安装包里的 `docs/agents.md`（`skills` 命令行的 `--help` 只列出这个选项，不列出取值）。

### 装到项目目录还是用户目录

装到项目目录就归属于这个项目：副本放在项目里，项目根的 `skills-lock.json` 记下来源仓库、提交号和内容哈希，团队因此可以固定一个版本，并在另一个检出里用 `npx skills install` 还原。以 CodeBuddy 为 agent、安装工具用默认的复制方式时，副本在 `.codebuddy/skills/azure-devops-skill/`；换成别的 agent，安装工具打印的汇总里写着路径。不会建立任何链接。

装到用户目录（`-g`）只需做一次，在所有项目里都生效；项目里不会记下它的任何内容。

删除一个 skill：`npx skills remove azure-devops-skill`。

### npm

npm 包里是与仓库相同的文件。GitHub 不好访问而 npm 镜像好用时，用它：

```bash
npm install @asdm-ai/asdm-skills
npx skills sync                       # 把 node_modules 里的 skill 放到位，装给你的 agent
npx asdm-ado --version                     # 直接用包里的命令行
```

`skills sync` 会找出已安装包里每个 `skills/<name>/SKILL.md`，按 `skills add` 的方式把 skill 放到位；`-y` 跳过它的询问，`--no-gitignore` 则不动 `.gitignore`。

### 插件市场

整个仓库是一个包含全部 skill 的插件。通过插件市场，agent 把它作为一个整体安装：

```bash
# CodeBuddy
codebuddy plugin marketplace add asdm-ai/asdm-skills
codebuddy plugin install asdm-skills@asdm-skills

# Claude Code（在 Claude Code 里这两条也以斜杠命令存在：/plugin marketplace add 与 /plugin install）
claude plugin marketplace add asdm-ai/asdm-skills
claude plugin install asdm-skills@asdm-skills
```

插件放在哪里、怎样更新由 agent 决定；要固定在一个版本上，请用安装工具加标签，或用 npm 包的精确版本（第 9 节）。

撤销：`codebuddy plugin uninstall asdm-skills@asdm-skills`，然后 `codebuddy plugin marketplace remove asdm-skills`；`claude` 的两条与此相同。

### 安装时固定版本

每个发布对应一个标签 `azure-devops-skill/v<版本号>` 和 npm 包的一个版本（格式见第 9 节）：

```bash
npx skills add asdm-ai/asdm-skills@azure-devops-skill/v<version> --skill azure-devops-skill
npm install --save-exact @asdm-ai/asdm-skills@<version>
```

标签列在仓库的[发布页面](https://github.com/asdm-ai/asdm-skills/releases)上。

### 运行命令行

命令行就是 skill 的入口脚本。用 Node.js 运行它，依次给出命令分组、命令和参数：

```bash
node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version    # skills add -a codebuddy 之后
npx asdm-ado --version                                                      # npm install 之后
skills/azure-devops-skill/bin/asdm-ado --version                            # 在本仓库的检出里
```

本手册把它写作 `asdm-ado`。设一个别名可以少打字：

```bash
alias asdm-ado='node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs'   # 按你的安装位置调整路径
```

`asdm-ke-skill` 自身不带命令行：它引导 agent，由 agent 运行另行安装的 ASDM KE 的 `ke` 命令行；怎样从 asdm.ai 用户中心获取 `ke`，见它的[使用手册](asdm-ke/user-guide.md)。

## 2. 版本与更新

版本号的形式是 `<major>.<minor>.<yyyymmdd>-<n>`，例如 `0.1.20261216-1`：日期是发布当天在发布时区（`Asia/Shanghai`）里的日期，`n` 是该 skill 当天发布的次数。每个 skill 有自己的版本和自己的标签 `azure-devops-skill/v<版本号>`；npm 包带的是随它一起发布的那个 skill 的版本。

要固定在一个版本上，请按标签安装或按 npm 的精确版本安装；`skills-lock.json` 记下所装内容的提交。要向前走：

```bash
npx skills update azure-devops-skill                 # 装在项目里的；装在用户目录的用 -g
npm install --save-exact @asdm-ai/asdm-skills@<version> && npx skills sync
codebuddy plugin update asdm-skills@asdm-skills
claude plugin update asdm-skills@asdm-skills
```

更新之后，`asdm-ado --version` 告诉你装的是哪个版本。每个版本的变化写在 skill 的变更记录里（skill 目录下的 `CHANGELOG.md`），也见[发布说明](https://github.com/asdm-ai/asdm-skills/releases)。

一次不兼容的升级要单独说明：`asdm-backlogs-skill` 把跟踪库升到版本 6、文档换成新的布局之后，不再读取旧版本写出的跟踪库、账本与设置，也不做迁移。升级之前先停掉正在运行的个人版看板；旧工作区请新建工作区——在新的目录里运行 `init`，再用 `req create`、`ft create`、`task create` 重建还在做的需求；旧文档需要保留时，按使用手册里「文档的布局与转换」的规则在副本上手工整理。

帮助与贡献：

- 遇到问题或有疑问：用仓库的[问题模板](https://github.com/asdm-ai/asdm-skills/issues/new/choose)，并注明属于哪个 skill。附上这个 skill 自检命令的输出（`asdm-ado env` 与 `asdm-backlogs check` 都不打印取值）和错误文本，附上之前先检查里面有没有私密内容。
- 安全问题：按[安全政策](../../SECURITY.md)处理，不要发公开的问题。
- 贡献代码或新增 skill：见[贡献指南](../../CONTRIBUTING.md)；每个提交都带签署声明。
