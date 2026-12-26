# Installation, versions and updates

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/install.md)

The pages here apply to every skill of the repository. `--skill <name>` names a skill — `azure-devops-skill`, `asdm-backlogs-skill` or `asdm-ke-skill` —, and the path of a command line after the installation is written in the guide of each skill. Node.js 20 or later runs the skills that need nothing more; `asdm-backlogs-skill` needs Node.js 22.13 or later. The generic installer itself asks for Node.js 22.20 or later.
## 1. Install

Four channels carry the same files. Choose by what your machine can reach.

| Channel | Needs | What you get |
|---|---|---|
| Generic installer, the `skills` command | GitHub | One skill, placed for one agent |
| npm package `@asdm-ai/asdm-skills` | npm, or a mirror of it | The whole package; its skills are then placed by the same installer |
| CodeBuddy plugin marketplace | GitHub | Every skill of the repository, as one plugin |
| Claude Code plugin marketplace | GitHub | The same |

Node.js 20 or later runs the skill. The generic installer itself asks for Node.js 22.20 or later.

### The generic installer

```bash
# Into the current project; the installer asks which agent it is for
npx skills add asdm-ai/asdm-skills --skill <skill>

# Without a prompt, for one agent (codebuddy, claude-code, ...)
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -a codebuddy -y

# A skill without a command line of its own: it guides the agent and needs the ke command line, installed separately (see its user guide)
npx skills add asdm-ai/asdm-skills --skill asdm-ke-skill -a codebuddy -y

# Into the user directory: available in every project
npx skills add asdm-ai/asdm-skills --skill azure-devops-skill -g
```

`-a` (`--agent`) names the agent a skill is installed for. The value this collection is meant for is `codebuddy`; the other agents it takes are listed in `docs/agents.md` of the installer package — the `--help` of the `skills` command line names the option but not its values.

### Project directory or user directory

A project installation belongs to one project: the copy sits inside the project and `skills-lock.json` at its root records the repository, the commit and a hash of the content, so a team can pin one version and restore it in another checkout with `npx skills install`. With CodeBuddy as the agent, and the installer in its default copy mode, the copy is in `.codebuddy/skills/azure-devops-skill/`; the summary the installer prints names the path for any other agent. No link is created.

A user installation (`-g`) is made once and works in every project; nothing of it is recorded with a project.

To remove a skill: `npx skills remove azure-devops-skill`.

### npm

The npm package holds the same files as the repository. Use it when GitHub is hard to reach and an npm mirror is not:

```bash
npm install @asdm-ai/asdm-skills
npx skills sync                       # places the skills of node_modules for your agent
npx asdm-ado --version                     # runs the command line straight from the package
```

`skills sync` finds every `skills/<name>/SKILL.md` of the installed package and places the skills the same way `skills add` does; `-y` skips its prompt and `--no-gitignore` leaves `.gitignore` alone.

### Plugin marketplaces

The repository is one plugin that contains every skill. Through a marketplace an agent installs it as a whole:

```bash
# CodeBuddy
codebuddy plugin marketplace add asdm-ai/asdm-skills
codebuddy plugin install asdm-skills@asdm-skills

# Claude Code (inside Claude Code the same two exist as slash commands: /plugin marketplace add and /plugin install)
claude plugin marketplace add asdm-ai/asdm-skills
claude plugin install asdm-skills@asdm-skills
```

Where a marketplace puts the plugin and how it updates it is decided by the agent; to stay on one version, use the installer with a tag or the npm package with an exact version (section 9).

To undo: `codebuddy plugin uninstall asdm-skills@asdm-skills`, then `codebuddy plugin marketplace remove asdm-skills`; the same two with `claude`.

### Pinning a version at install time

Every release is a tag `azure-devops-skill/v<version>` and a version of the npm package (section 9 explains the format):

```bash
npx skills add asdm-ai/asdm-skills@azure-devops-skill/v<version> --skill azure-devops-skill
npm install --save-exact @asdm-ai/asdm-skills@<version>
```

The tags are listed on the [releases page](https://github.com/asdm-ai/asdm-skills/releases) of the repository.

### Running the command line

The command line is the entry script of the skill. It is run with Node.js and gets a command group, a command and options:

```bash
node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs --version    # after skills add -a codebuddy
npx asdm-ado --version                                                      # after npm install
skills/azure-devops-skill/bin/asdm-ado --version                            # in a checkout of this repository
```

This guide writes `asdm-ado` for it. An alias saves typing:

```bash
alias asdm-ado='node .codebuddy/skills/azure-devops-skill/scripts/asdm-ado.mjs'   # adjust the path to your installation
```

`asdm-ke-skill` has no command line of its own: it guides the agent, which runs the separately installed `ke` command line of ASDM KE. Its [user guide](asdm-ke/user-guide.md) tells how to get `ke` from the ASDM Account Center.

## 2. Versions and updates

A version has the form `<major>.<minor>.<yyyymmdd>-<n>`, for example `0.1.20261216-1`: the date is the day of the release in the release time zone (`Asia/Shanghai`), and `n` counts the releases of that skill on that day. Each skill has its own version and its own tags, `azure-devops-skill/v<version>`; the npm package carries the version of the skill released with it.

To stay on one version, install by tag or by an exact npm version ; `skills-lock.json` records the commit of what was installed. To move on:

```bash
npx skills update azure-devops-skill                 # a project installation; -g for a user installation
npm install --save-exact @asdm-ai/asdm-skills@<version> && npx skills sync
codebuddy plugin update asdm-skills@asdm-skills
claude plugin update asdm-skills@asdm-skills
```

After an update, `asdm-ado --version` tells what is installed. The changes of every version are in the changelog of the skill (`CHANGELOG.md` in its directory) and in the [release notes](https://github.com/asdm-ai/asdm-skills/releases).

One incompatible upgrade is worth a word of its own: once `asdm-backlogs-skill` brought the tracking store to version 6 and the documents to the new layout, it reads no tracking store, ledger or settings written by an earlier version and migrates nothing. Stop a personal board that is running before the upgrade; for an old workspace create a new workspace — run `init` in a new directory and rebuild the requirements still in progress with `req create`, `ft create` and `task create`; when the old documents are to be kept, rearrange them by hand on a copy with the rules of "The layout of the documents, and the conversion" in the user guide.

Help and contributions:

- A problem or a question: the [issue templates](https://github.com/asdm-ai/asdm-skills/issues/new/choose) of the repository, naming the skill. Attach the output of the self-check command of the skill (`asdm-ado env` and `asdm-backlogs check` print no value) and the error text, after checking them for anything private.
- A security problem: the [security policy](../../SECURITY.md), never a public issue.
- A contribution, or a new skill: the [contribution guide](../../CONTRIBUTING.md); every commit carries a sign-off.
