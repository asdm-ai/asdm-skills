# CLI readiness check / 命令行就绪检查

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

English ｜ [中文](../zh-CN/cli-readiness.md)

This page supplements the "Readiness check" section of `SKILL.md`: the PowerShell version of the check script, how to run the check, and guidance on uninstalling the old npm package.

## PowerShell check script (Windows: when the agent's shell is PowerShell or cmd)

```powershell
# ke CLI readiness check (Windows PowerShell / Git Bash uses the bash version above) -- run once before the first `ke` command in each session
$ErrorActionPreference = "Continue"
$required = "0.3.16"

# 1) Leftover old version installed globally via npm (the previous-generation npm package, command name aos; npm track @asdm-ai/asdm-ke)
$npmOld = @(npm ls -g --depth=0 2>$null | Select-String -Pattern '(@[^/\s]+/)?(asdm-aos|asdm-ke)@\d[\w.-]*' -AllMatches | ForEach-Object { $_.Matches } | ForEach-Object { $_.Value } | Sort-Object -Unique)

# 2) Whether `ke` is available (private-channel zip install: a shim under %LOCALAPPDATA%\ke-<ver>\bin)
if (-not (Get-Command ke -CommandType Application -ErrorAction SilentlyContinue)) {
    Write-Host "The ke CLI is not installed. Ask the user to install it: register and sign in at the asdm.ai Account Center (https://account.asdm.ai), select the operating system on the `"KE Personal Edition`" page and click `"Copy command`", then paste the install command into a terminal and run it. In an enterprise mode deployment, the install command can also be copied from the `"Tools download`" card on the console home page."
    foreach ($p in $npmOld) { Write-Host "The previous-generation npm CLI is installed on this machine ($p) -- it is not an alias of ke; uninstall it first. Command: npm uninstall -g $($p -replace '@[^@]*$', '')" }
    Write-Host "Run this command again once the installation is complete."
    exit 1
}

# 3) Version
$installed = ((& ke --version) -join '') -replace '^.*?(\d+\.\d+\.\d+).*$', '$1'
if (-not $installed -or ([version]$installed -lt [version]$required)) {
    Write-Host "The ke CLI version is too low (current: $installed, required: >= $required). Ask the user to upgrade: run ke upgrade, or copy the install command again from the `"KE Personal Edition`" page of the asdm.ai Account Center (the old version directory is kept for rollback). The agent must not upgrade on its own."
    exit 1
}

# 4) Leftover old npm version -- `ke` is available, do not block; prompt the user as described in "Uninstalling the previous-generation npm package"
foreach ($p in $npmOld) { Write-Host "Notice: an old CLI installed globally via npm was detected ($p) -- uninstalling it is recommended. Command: npm uninstall -g $($p -replace '@[^@]*$', '')" }

# Continue with the subsequent commands once the CLI is ready
ke --version
```

> The script contains user-facing prompts: paste it directly into PowerShell to run. If the agent needs to save it as a `.ps1` file and run it, save it as **UTF-8 with BOM** — Windows PowerShell 5.1 decodes BOM-less files as ANSI, which garbles non-ASCII characters (such as Chinese text) and can even swallow the ASCII letters immediately following them.

## How to run the check
1. Before running the first `ke` command of each session, run the check script first (choose the bash version or the PowerShell version according to the agent's shell)
2. CLI not installed → tell the user to register and sign in at the asdm.ai Account Center (`https://account.asdm.ai`), copy the install command on the "KE Personal Edition" page and run it (in an enterprise mode deployment, copy it from the "Tools download" card on the console home page); version too low → tell the user to run `ke upgrade`, or copy the install command again. **Wait for the user to finish before continuing** — the agent does not install automatically and must not upgrade on its own (an upgrade is triggered only explicitly by a person; pipelines must not upgrade automatically either)
3. CLI ready (installed and >= REQUIRED_VERSION) → continue with the subsequent commands
4. No need to repeat the check within the same session (it is enough that the CLI is installed and the version meets the requirement)

## Uninstalling the previous-generation npm package

When the check script outputs "an old CLI installed globally via npm was detected" or "The previous-generation npm CLI is installed on this machine":
- Tell the user: the ke CLI is no longer available on npm; the previous-generation npm package (command `aos`) is a different product generation and is **not** an alias of `ke`; while it is installed, the installer warns and skips the `aos` alias (`ke` is not affected)
- Run the uninstall commands one by one as printed by the check script: `npm uninstall -g <package-name>` — executed by the agent **after the user confirms**, or run by the user directly (the agent must not uninstall global packages on its own)
- After uninstalling, ask the user to **run the install command once more** (copying a fresh one is enough) to register the `aos` alias; after that `aos` and `ke` are equivalent (`aos` is the former name of `ke`, kept as a long-term compatibility alias)
