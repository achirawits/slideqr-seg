# Daily backup. Register in Task Scheduler "Daily" (see DEPLOY.md).
# Put $Dest on ANOTHER disk or a hospital network share: a copy on the same disk dies with the disk.
$ErrorActionPreference = "Stop"
$Python = "C:\Users\Admin\sq\venv\Scripts\python.exe"
$Dest = "D:\slideqr-backup"      # change me
$Keep = 30                        # days of copies to keep

Set-Location (Split-Path $PSScriptRoot -Parent)
& $Python -m app.manage backup $Dest $Keep
if ($LASTEXITCODE -ne 0) { throw "backup failed" }
