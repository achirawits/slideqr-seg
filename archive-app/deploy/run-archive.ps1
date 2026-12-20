# Start the archive website for real use. Register it in Task Scheduler "At startup" (see DEPLOY.md).
# Edit the three values below once.
$ErrorActionPreference = "Stop"
$Python = "C:\Users\Admin\sq\venv\Scripts\python.exe"          # Python with requirements.txt installed
$env:ARCHIVE_PUBLIC_URL = "https://archive.example.org"         # the address people open (for setup links)
$env:ARCHIVE_SECURE_COOKIE = "1"                                # cookies only over https
# $env:ARCHIVE_MODEL = "D:\slideqr\models\v1_pose_best.pt"     # uncomment once a trained corner model exists

Set-Location (Split-Path $PSScriptRoot -Parent)
& $Python -m app.manage serve 8000
