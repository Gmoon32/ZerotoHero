$ErrorActionPreference='Stop'
$repoRoot=Split-Path $PSScriptRoot -Parent
Push-Location $repoRoot
try {
  $env:UV_CACHE_DIR=Join-Path $repoRoot '.tooling/uv-cache'
  $env:UV_PYTHON_INSTALL_DIR=Join-Path $repoRoot '.tooling/python'
  uv run --frozen python scripts/test-mocha.py
  if($LASTEXITCODE -ne 0){throw 'Playwright UI checks failed (local Vite server is required)'}
} finally {Pop-Location}
