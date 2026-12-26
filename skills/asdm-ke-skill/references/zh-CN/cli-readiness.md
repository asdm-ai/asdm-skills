# CLI readiness check / 命令行就绪检查

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 asdm.ai -->

[English](../en-US/cli-readiness.md) ｜ 中文

本页是 `SKILL.md`「就绪检查」的补充：PowerShell 版的检查脚本、执行检查时的做法，以及卸载旧版 npm 包的指引。

## PowerShell 版检查脚本（Windows：agent 的 shell 是 PowerShell 或 cmd 时）

```powershell
# ke CLI 就绪检查 (Windows PowerShell / Git Bash 用上方 bash 版) —— 每会话首次执行 ke 命令前运行一次
$ErrorActionPreference = "Continue"
$required = "0.3.16"

# 1) npm 全局安装的旧版残留 (上一代 npm 包, 命令名 aos; npm 轨 @asdm-ai/asdm-ke)
$npmOld = @(npm ls -g --depth=0 2>$null | Select-String -Pattern '(@[^/\s]+/)?(asdm-aos|asdm-ke)@\d[\w.-]*' -AllMatches | ForEach-Object { $_.Matches } | ForEach-Object { $_.Value } | Sort-Object -Unique)

# 2) ke 是否可用（私有渠道 zip 安装：%LOCALAPPDATA%\ke-<ver>\bin 下的 shim）
if (-not (Get-Command ke -CommandType Application -ErrorAction SilentlyContinue)) {
    Write-Host "ke CLI 未安装——请让用户安装：到 asdm.ai 用户中心（https://account.asdm.ai）注册并登录，在「KE 个人版」页面选择系统后点「复制命令」，把安装命令粘贴到终端执行；企业版部署的环境也可以在控制台首页的「工具下载」卡片复制安装命令。"
    foreach ($p in $npmOld) { Write-Host "本机装有上一代 npm 版 CLI（$p）——它不是 ke 的别名，请先卸载，命令： npm uninstall -g $($p -replace '@[^@]*$', '')" }
    Write-Host "安装完成后重新执行本命令。"
    exit 1
}

# 3) 版本
$installed = ((& ke --version) -join '') -replace '^.*?(\d+\.\d+\.\d+).*$', '$1'
if (-not $installed -or ([version]$installed -lt [version]$required)) {
    Write-Host "ke CLI 版本过低（当前: $installed，需要: >= $required）——请让用户升级：执行 ke upgrade，或到 asdm.ai 用户中心的「KE 个人版」页面重新复制安装命令（旧版本目录保留可回退）。 agent 不得自行升级。"
    exit 1
}

# 4) npm 旧版残留 — ke 可用, 不阻断; 按「卸载 npm 旧版」提示用户
foreach ($p in $npmOld) { Write-Host "提示：检测到 npm 全局安装的旧版 CLI（$p）——建议卸载，命令： npm uninstall -g $($p -replace '@[^@]*$', '')" }

# CLI 就绪后继续执行后续命令
ke --version
```

> 脚本含中文提示：直接粘贴到 PowerShell 执行即可。若 agent 需要把它落盘为 `.ps1` 文件再执行，请以**带 BOM 的 UTF-8** 保存——Windows PowerShell 5.1 会把无 BOM 文件按 ANSI 解码，中文乱码甚至吞掉紧随其后的 ASCII 字母。

## 执行检查时的做法
1. 每次会话首次执行 `ke` 命令前，先运行检查脚本（按 agent 的 shell 选用 bash 版或 PowerShell 版）
2. CLI 未安装 → 提示用户到 asdm.ai 用户中心（`https://account.asdm.ai`）注册并登录，在「KE 个人版」页面复制安装命令并执行（企业版部署的环境在控制台首页的「工具下载」卡片复制）；版本过低 → 提示用户执行 `ke upgrade`，或重新复制安装命令。**等待用户完成后再继续**——agent 不自动安装、不得自行升级（升级只由人显式触发，流水线也不得自动升级）
3. CLI 就绪（已安装且 >= REQUIRED_VERSION）→ 继续执行后续命令
4. 同一会话内无需重复检查（CLI 已安装且版本满足即可）

## 卸载 npm 旧版

检查脚本输出「检测到 npm 全局安装的旧版 CLI」或「本机装有上一代 npm 版 CLI」时：
- 向用户说明：npm 上已无 ke CLI；上一代 npm 包（命令 `aos`）是另一代产品、**不是** `ke` 的别名；装着它时安装器会告警并跳过 `aos` 别名（`ke` 不受影响）
- 卸载命令按检查脚本的输出逐个执行：`npm uninstall -g <包名>`——**经用户确认后**由 agent 执行，或由用户自行执行（agent 不擅自卸载全局包）
- 卸载后让用户**重新执行一次安装命令**（重新复制一条即可）即注册 `aos` 别名；之后 `aos` 与 `ke` 等价（`aos` 为 `ke` 的旧名，长期保留的兼容别名）
