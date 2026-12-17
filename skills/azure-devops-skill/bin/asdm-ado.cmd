@echo off
rem SPDX-License-Identifier: Apache-2.0
rem Copyright (c) 2026 asdm.ai
rem Runs the azure-devops-skill command line from this repository checkout.
node "%~dp0..\scripts\asdm-ado.mjs" %*
