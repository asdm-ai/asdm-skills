# asdm-skills / asdm-skills 仓库

[![CI](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/asdm-ai/asdm-skills/actions/workflows/ci.yml)

asdm.ai 官方发布的 agent skill 集合。每个 skill 是一个带 `SKILL.md` 的目录，遵循 [Agent Skills 开放规范](https://agentskills.io)，可以安装到支持该规范的 agent。

## Skill 列表

| Skill | 简介 | 状态 |
|---|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | 用一套命令行操作云端的 Azure DevOps 与本地部署的 Azure DevOps Server：拉取请求、分支策略、流水线、仓库、工作项、服务连接、代理池。直接调用 REST 接口，不依赖 `az` 命令行。 | 开发中 |

## 安装

需要 Node.js 20 或更高版本。

### 通用安装工具

```bash
# 安装一个 skill 到当前项目
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill

# 固定到某个已发布的版本
npx skills add asdm-ai/asdm-skills@<标签> --skill azure-devops-skill

# 安装到用户目录（对所有项目生效）
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -g
```

### npm

把 skill 作为依赖安装，再用安装工具的同步命令把它装进项目：

```bash
npm install @asdm-ai/asdm-skills
npx skills sync
```

### 插件市场

整个仓库是一个插件，通过插件市场安装时会装上全部 skill。

```bash
# CodeBuddy
codebuddy plugin marketplace add asdm-ai/asdm-skills
codebuddy plugin install asdm-skills@asdm-skills
```

在 Claude Code 中使用 `/plugin marketplace add asdm-ai/asdm-skills`，然后安装 `asdm-skills` 插件。

## 配置

每个 skill 的用法与环境变量见各自目录下的 `SKILL.md`。目标地址与凭据只通过环境变量提供，请勿把真实的取值提交到任何仓库。

## 参与贡献

见 [贡献指南](CONTRIBUTING.md)。提交时需要附加签署声明（`git commit -s`）。

## 安全问题

请勿公开报告安全问题，报告方式见 [安全政策](SECURITY.md)。

## 许可证

[Apache 2.0](LICENSE)。第三方声明见 [NOTICE](NOTICE)。

---

# asdm-skills (English)

The official collection of agent skills published by asdm.ai. Each skill is a directory with a `SKILL.md` file that follows the [Agent Skills open specification](https://agentskills.io) and can be installed into any agent that supports it.

## Skills

| Skill | Description | Status |
|---|---|---|
| [`azure-devops-skill`](skills/azure-devops-skill/) | One command line for Azure DevOps Services (cloud) and Azure DevOps Server (on-premises): pull requests, branch policies, pipelines, repositories, work items, service connections and agent pools. It calls the REST APIs directly and does not depend on the `az` command line. | In development |

## Installation

Node.js 20 or later is required.

### Generic skill installer

```bash
# Install one skill into the current project
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill

# Pin a published version
npx skills add asdm-ai/asdm-skills@<tag> --skill azure-devops-skill

# Install into your user directory (available in every project)
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -g
```

### npm

Install the package as a dependency, then sync the skills it contains into the project:

```bash
npm install @asdm-ai/asdm-skills
npx skills sync
```

### Plugin marketplaces

The whole repository is one plugin; installing it through a plugin marketplace installs every skill.

```bash
# CodeBuddy
codebuddy plugin marketplace add asdm-ai/asdm-skills
codebuddy plugin install asdm-skills@asdm-skills
```

In Claude Code run `/plugin marketplace add asdm-ai/asdm-skills` and install the `asdm-skills` plugin.

## Configuration

Usage and environment variables of each skill are documented in the `SKILL.md` inside its directory. Target addresses and credentials are provided through environment variables only; never commit real values to any repository.

## Contributing

See the [contribution guide](CONTRIBUTING.md). Every commit needs a sign-off (`git commit -s`).

## Security

Please do not report security problems publicly; see the [security policy](SECURITY.md).

## License

[Apache 2.0](LICENSE). Third-party notices are in [NOTICE](NOTICE).
