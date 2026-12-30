param([Parameter(Mandatory=$true)][string]$Script)
$ErrorActionPreference='Stop'
$repoRoot=Split-Path $PSScriptRoot -Parent
Push-Location $repoRoot
try{
  $env:UV_CACHE_DIR=Join-Path $repoRoot '.tooling/uv-cache'
  $env:UV_PYTHON_INSTALL_DIR=Join-Path $repoRoot '.tooling/python'
  uv run --frozen python $Script
  if($LASTEXITCODE -ne 0){throw "Python task failed: $Script"}
}finally{Pop-Location}
