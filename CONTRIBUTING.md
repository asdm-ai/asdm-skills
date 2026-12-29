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

`skills/<名称>/scripts/` 下的入口脚本（例如 `skills/azure-devops-skill/scripts/asdm-ado.mjs`）是 skill 的命令行入口。/ The entry script under `skills/<name>/scripts/` (for example `skills/azure-devops-skill/scripts/asdm-ado.mjs`) is the command line of a skill.

### 看板列表的浏览器核对 / Browser check of the board list

`skills/asdm-backlogs-skill/tests/browser/` 下的脚本不在 `npm test` 里：它们用 `playwright-cli` 对着本地起的一个看板运行，核对计划视图列表的滚动加载、重绘后页面的位置、拖动排序与原有功能（A1 至 A7），输出一份 JSON 报告。脚本会改变一个任务的状态和两个条目的顺序，只能对着工作区的**副本**运行：/ The scripts under `skills/asdm-backlogs-skill/tests/browser/` are not part of `npm test`: they run with `playwright-cli` against a board started locally and check the list of the plan view — loading while scrolling, the place the page keeps after a drawing, dragging to reorder and the features that existed before (A1 to A7) — and print a JSON report. A script changes the status of a task and the order of two entries, so it must run against a **copy** of a workspace:

```bash
mkdir -p /tmp/board-copy/.asdm
cp -R <workspace>/.asdm/workspace <workspace>/.asdm/config.json /tmp/board-copy/.asdm/
rm -f /tmp/board-copy/.asdm/workspace/.data/backlogs.lock*
cd /tmp/board-copy && node <repository>/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs board --port 5281
playwright-cli open about:blank && playwright-cli run-code "$(cat <repository>/skills/asdm-backlogs-skill/tests/browser/list-lazy-check.js)"
```

结果在输出里 `### Result` 的下一行（一份 JSON），`### Ran Playwright code` 之后是运行的代码；两张截图写在运行命令的目录里。/ The result is the line after `### Result` in the output (one JSON document); the code that ran follows `### Ran Playwright code`. Two screenshots are written to the directory the command runs from.

## 新增一个 skill / Adding a skill

1. 在 `skills/` 下新建目录，目录名就是 skill 的名称：小写字母、数字与连字符，并以 `-skill` 结尾。/ Create a directory under `skills/`; its name is the skill name — lowercase letters, digits and hyphens, ending in `-skill`.
2. 在目录里新建 `SKILL.md`：开头的元数据必填 `name`（与目录同名）与 `description`（说明做什么、什么时候用），并填写 `license`、`compatibility`、`metadata` 与 `allowed-tools`。正文不超过 500 行，详细内容放到 `references/en-US/` 与 `references/zh-CN/`，并且只引用一层。/ Add a `SKILL.md` whose frontmatter contains the required `name` (equal to the directory name) and `description` (what the skill does and when to use it), plus `license`, `compatibility`, `metadata` and `allowed-tools`. Keep the body under 500 lines; put details into `references/en-US/` and `references/zh-CN/` and reference them one level deep.
3. 可执行代码放在 `scripts/`，测试放在 `tests/`，文件名以 `.test.mjs` 结尾。脚本不得依赖第三方包。/ Put executable code under `scripts/` and tests under `tests/`, with file names ending in `.test.mjs`. Scripts must not depend on third-party packages.
4. 每个 skill 提供命令时，命令名一律以 `asdm-` 开头（如 `asdm-ado`，将来的 `asdm-jira`、`asdm-jenkins` 也一样）；入口脚本与 `bin/` 下的启动脚本用同一个名字，并把命令登记到仓库根目录 `package.json` 的 `bin` 里。/ Every command a skill provides carries the `asdm-` prefix (as `asdm-ado` does, and `asdm-jira` or `asdm-jenkins` will); the entry script and the launcher under `bin/` use the same name, and the command is registered in the `bin` section of the root `package.json`.
5. 文档与注释中英双语。两种语言的文档放在同深度的目录里：英文在 `en-US/` 下，中文在 `zh-CN/` 下（例如 `references/en-US/` 与 `references/zh-CN/`、`docs/en-US/` 与 `docs/zh-CN/`）；`docs/` 下有一个索引页、一个各个 skill 通用的安装页，以及每个 skill 自己的使用手册（`docs/en-US/<skill>/user-guide.md`）；只有成对的 README 共用一个目录、以语言后缀区分（`README.md` 与 `README.zh-CN.md`）。语言切换行写成 `English ｜ 中文`：各语言用自身的名字，当前语言不加链接，另一语言给出指向它的链接。/ Write documentation and comments in both Chinese and English. Documents in the two languages sit at the same depth: English under `en-US/`, Chinese under `zh-CN/` (for example `references/en-US/` beside `references/zh-CN/`, and `docs/en-US/` beside `docs/zh-CN/`); under `docs/` there are an index page, an installation page common to every skill and a user guide of its own for each skill (`docs/en-US/<skill>/user-guide.md`); only the paired README files share one directory and differ by a language suffix (`README.md` and `README.zh-CN.md`). The language switch line reads `English ｜ 中文`: each language in its own name, the current one unlinked, the other one linked to its document.
6. 在根目录的 `README.md` 与 `README.zh-CN.md` 的 skill 列表里加上一行。根目录的 README 只介绍整个集合——每个 skill 做什么、怎样选择与安装、文档在哪里；一个 skill 的安装、配置与快速开始写在它自己的 README 里，根目录的 README 链接过去。/ Add a row to the skill list in the root `README.md` and `README.zh-CN.md`. The root README introduces the collection alone — what each skill does, how to choose and install one, and where its documentation lives; the install, the configuration and the quick start of a skill are written in its own README, which the root README links to.

## 提交与合并请求 / Commits and pull requests

- 每个提交都必须带签署声明（Developer Certificate of Origin）：使用 `git commit -s`，或手动在提交说明末尾加上 `Signed-off-by: 你的名字 <你的邮箱>`。合并请求里的提交缺少签署时，检查会失败。/ Every commit must carry a Developer Certificate of Origin sign-off: use `git commit -s`, or add `Signed-off-by: Your Name <your@email>` to the end of the commit message yourself. The check fails when a commit in a pull request has no sign-off.
- 合并请求会触发持续集成：在三个系统上运行测试、校验每个 `SKILL.md` 是否符合规范、检查两个插件清单目录的内容是否相同、检查疑似凭据。/ A pull request runs continuous integration: the tests on three operating systems, validation of every `SKILL.md`, a comparison of the two plugin manifest directories, and a scan for secrets.
- 一个合并请求只做一件事，说明里写清楚改了什么、为什么改。/ Keep one concern per pull request and explain what changed and why.
- 合并以合并提交的方式进行，不压缩提交。/ Pull requests are merged with a merge commit; commits are not squashed.

## 不要提交的内容 / What must never be committed

- 任何真实的凭据：令牌、密码、私钥。配置只提交占位用的模板文件。/ Real credentials of any kind — tokens, passwords, private keys. Commit templates with placeholders only.
- 与项目无关的内部信息：内部地址、组织或项目的名称、真实的编号、人员姓名。示例与测试数据一律使用虚构内容。/ Internal information that is not part of the project: internal addresses, organization or project names, real identifiers, personal names. Use fictitious data in examples and tests.

## 发布流程 / Release process

发布由仓库的 GitHub 流程 `release.yml` 完成：手动触发，只在 `main` 上运行，一次只发布一个 skill。/ A release is made by the GitHub workflow `release.yml` of this repository. It is started by hand, runs on `main` only and releases one skill at a time.

### 发版之前 / Before the release

1. 把这个版本的变化写在该 skill 的 `CHANGELOG.md` 的「未发布 / Unreleased」标题下。找不到这个标题时流程会停止。根目录的 `CHANGELOG.md` 只记录仓库整体的变化（新增或下线 skill）。/ Describe the changes of the version under the "Unreleased / 未发布" heading of the skill's `CHANGELOG.md`; the workflow stops when the heading is missing. The root `CHANGELOG.md` records repository-wide changes only (a skill added or retired).
2. 相关的合并请求已合入，`main` 上的测试、规范校验与疑似凭据检查都通过。/ The pull requests are merged and the tests, the validation and the secret scan pass on `main`.
3. 版本号的形式是 `主版本.次版本.日期-序号`，例如 `0.1.20261216-1`。日期是发布当天在发布时区里的日期，序号是该 skill 当天已有的标签数加一。发布时区是维护者的本地时区 `Asia/Shanghai`，写在 `scripts/release/version.mjs` 的 `RELEASE_TIME_ZONE` 里——发布流程所在的机器按 UTC 计时，不在脚本里写明的话，北京时间早上八点之前的发布会被编成前一天的日期。标签是 `<skill>/v<版本号>`，每个 skill 各自编号；`azure-devops-skill` 从 `0.1` 开始，主次版本在触发时指定。/ A version has the form `<major>.<minor>.<yyyymmdd>-<n>`, for example `0.1.20261216-1`. The date is the day of the release in the release time zone, and `n` is the number of tags the skill already has for that date, plus one. The release time zone is the local time zone of the maintainers, `Asia/Shanghai`, stated as `RELEASE_TIME_ZONE` in `scripts/release/version.mjs`: the machine the workflow runs on is set to UTC, and without it a release made before eight in the morning in Shanghai would carry the date of the day before. The tag is `<skill>/v<version>`; each skill is numbered on its own. `azure-devops-skill` starts at `0.1`; the major and minor parts are stated when the workflow is started.
4. 可以先预览版本号，不修改任何文件：`node scripts/release/version.mjs --skill <名称> --base <主.次> --dry-run`。/ The version can be previewed without modifying any file: `node scripts/release/version.mjs --skill <name> --base <major.minor> --dry-run`.

### 发布到 npm 的令牌 / The npm token for the release

npm 包 `@asdm-ai/asdm-skills` 由流程用仓库的机密 `NPM_TOKEN` 发布。第一次发布之前登记一次，令牌更换后重新登记：在本机用 `npm login` 登录（令牌随后保存在 `~/.npmrc` 里登录令牌的那一行），把令牌的取值放进 shell 变量 `TOKEN`（不回显），再经管道交给 GitHub 命令行，用完立即清除变量。/ The npm package `@asdm-ai/asdm-skills` is published by the workflow with the repository secret `NPM_TOKEN`. Register it once before the first release, and again after the token is rotated: log in with `npm login` on your machine (the token is then stored in the login-token line of `~/.npmrc`), put the token into the shell variable `TOKEN` without echoing it, and pass it to the GitHub command line through a pipe; unset the variable right afterwards.

```bash
printf %s "$TOKEN" | gh secret set NPM_TOKEN --repo asdm-ai/asdm-skills
gh secret list --repo asdm-ai/asdm-skills     # 只显示机密的名称 / shows the names of the secrets only
```

### 触发发布流程 / Starting the release workflow

```bash
gh workflow run release.yml --repo asdm-ai/asdm-skills --ref main -f skill=<名称> -f base=<主.次>
```

流程依次完成：把版本号写进该 skill 的 `SKILL.md`（`metadata.version`）与 `CHANGELOG.md`（「未发布」标题改为版本号与日期），以及 `package.json` 和两个插件清单目录里的 `plugin.json`、`marketplace.json`；在回写后的内容上运行全部测试与疑似凭据检查；以 `github-actions[bot]` 的身份带签署地提交；打标签并推送到 `main`；从该 skill 的变更记录里取出这个版本的一段作为发布说明；创建 GitHub 发布；发布到 npm。由流程推送到 `main` 的提交不会再触发持续集成，所以流程自己运行测试。/ The workflow, in this order: records the version in the `SKILL.md` (`metadata.version`) and the `CHANGELOG.md` of the skill (the "Unreleased" heading becomes the version and its date), in `package.json` and in the `plugin.json` and `marketplace.json` of both plugin manifest directories; runs every test and the secret scan on the recorded content; commits with a sign-off as `github-actions[bot]`; tags the commit and pushes both to `main`; takes the section of the version from the skill's changelog as the release notes; creates the GitHub release; publishes to npm. A commit the workflow pushes to `main` does not start continuous integration, which is why the workflow runs the tests itself.

### 发布之后 / After the release

每个版本发布后，验证四个渠道都能安装，装到临时目录里，验证完删除：通用安装（带标签）、npm 同步、CodeBuddy 与 Claude Code 两个插件市场。/ After every release, verify that all four channels install — the generic installer with the tag, the npm sync, and the CodeBuddy and Claude Code plugin marketplaces — into a temporary directory, and delete it afterwards.

```bash
npx skills add asdm-ai/asdm-skills@<skill>/v<version> --skill <skill> -a codebuddy -y
npm install @asdm-ai/asdm-skills && npx skills sync -y
codebuddy plugin marketplace add asdm-ai/asdm-skills && codebuddy plugin install asdm-skills@asdm-skills
```

### 发布流程失败时 / When the release workflow fails

先看标签 `<skill>/v<版本号>` 有没有推送到远端。标签还不存在：修正原因后重新触发，序号不变。标签已经存在而发布说明或 npm 包还缺：不要重新触发——回写模式找不到「未发布」标题，会停止；改为在本地检出这个标签，补做剩下的步骤（`gh release create`、`npm publish`），补完后按上面的办法验证。/ First look whether the tag `<skill>/v<version>` has been pushed. When it has not: fix the cause and start the workflow again; the sequence number stays the same. When the tag exists but the release notes or the npm package are missing: do not start it again — the write mode stops because the "Unreleased" heading is gone; check the tag out locally and do the remaining steps by hand (`gh release create`, `npm publish`), then verify as above.

## 报告问题 / Reporting problems

- 安全问题请按[安全政策](SECURITY.md)报告。/ Report security problems as described in the [security policy](SECURITY.md).
- 其他问题请使用仓库的问题模板，并注明属于哪个 skill。/ For anything else use the issue templates and name the skill the problem belongs to.
