# 贡献指南 / Contributing Guide

感谢你为 asdm-skills 做出贡献。/ Thank you for contributing to asdm-skills.

本仓库是 asdm.ai 官方发布的 skill 集合。提交贡献即表示你同意以 Apache 2.0 许可证授权你的贡献，并遵守[行为准则](CODE_OF_CONDUCT.md)。/ This repository is the official skill collection published by asdm.ai. By contributing you agree that your contributions are licensed under the Apache 2.0 license and that you follow the [code of conduct](CODE_OF_CONDUCT.md).

## 开发环境 / Development setup

需要 Node.js 20 或更高版本。本仓库不依赖任何第三方包，不需要运行 `npm install`。/ Node.js 20 or later is required. The repository has no third-party dependencies, so `npm install` is not needed.

```bash
npm test              # 运行全部测试 / run every test
npm run check:secrets # 检查仓库里有没有疑似凭据 / scan the repository for secrets
npm run check:dco     # 检查提交是否带签署声明 / check commits for a sign-off
```

`skills/<名称>/scripts/ado.mjs` 是 skill 的命令行入口。/ `skills/<名称>/scripts/ado.mjs` is the command-line entry point of a skill.

## 新增一个 skill / Adding a skill

1. 在 `skills/` 下新建目录，目录名就是 skill 的名称：小写字母、数字与连字符，并以 `-skill` 结尾。/ Create a directory under `skills/`; its name is the skill name — lowercase letters, digits and hyphens, ending in `-skill`.
2. 在目录里新建 `SKILL.md`：开头的元数据必填 `name`（与目录同名）与 `description`（说明做什么、什么时候用），并填写 `license`、`compatibility`、`metadata` 与 `allowed-tools`。正文不超过 500 行，详细内容放到 `references/`，并且只引用一层。/ Add a `SKILL.md` whose frontmatter contains the required `name` (equal to the directory name) and `description` (what the skill does and when to use it), plus `license`, `compatibility`, `metadata` and `allowed-tools`. Keep the body under 500 lines; put details into `references/` and reference them one level deep.
3. 可执行代码放在 `scripts/`，测试放在 `tests/`，文件名以 `.test.mjs` 结尾。脚本不得依赖第三方包。/ Put executable code under `scripts/` and tests under `tests/`, with file names ending in `.test.mjs`. Scripts must not depend on third-party packages.
4. 每个 skill 提供一个命令时，把它登记到仓库根目录 `package.json` 的 `bin` 里。/ When a skill provides a command, register it in the `bin` section of the root `package.json`.
5. 文档与注释中英双语。/ Write documentation and comments in both Chinese and English.
6. 在根目录的 `README.md` 与 `README.zh-CN.md` 的 skill 列表里加上一行。/ Add a row to the skill list in the root `README.md` and `README.zh-CN.md`.

## 提交与合并请求 / Commits and pull requests

- 每个提交都必须带签署声明（Developer Certificate of Origin）：使用 `git commit -s`，或手动在提交说明末尾加上 `Signed-off-by: 你的名字 <你的邮箱>`。合并请求里的提交缺少签署时，检查会失败。/ Every commit must carry a Developer Certificate of Origin sign-off: use `git commit -s`, or add `Signed-off-by: Your Name <your@email>` to the end of the commit message yourself. The check fails when a commit in a pull request has no sign-off.
- 合并请求会触发持续集成：在三个系统上运行测试、校验每个 `SKILL.md` 是否符合规范、检查两个插件清单目录的内容是否相同、检查疑似凭据。/ A pull request runs continuous integration: the tests on three operating systems, validation of every `SKILL.md`, a comparison of the two plugin manifest directories, and a scan for secrets.
- 一个合并请求只做一件事，说明里写清楚改了什么、为什么改。/ Keep one concern per pull request and explain what changed and why.
- 合并以合并提交的方式进行，不压缩提交。/ Pull requests are merged with a merge commit; commits are not squashed.

## 不要提交的内容 / What must never be committed

- 任何真实的凭据：令牌、密码、私钥。配置只提交占位用的模板文件。/ Real credentials of any kind — tokens, passwords, private keys. Commit templates with placeholders only.
- 与项目无关的内部信息：内部地址、组织或项目的名称、真实的编号、人员姓名。示例与测试数据一律使用虚构内容。/ Internal information that is not part of the project: internal addresses, organization or project names, real identifiers, personal names. Use fictitious data in examples and tests.

## 报告问题 / Reporting problems

- 安全问题请按[安全政策](SECURITY.md)报告。/ Report security problems as described in the [security policy](SECURITY.md).
- 其他问题请使用仓库的问题模板，并注明属于哪个 skill。/ For anything else use the issue templates and name the skill the problem belongs to.
