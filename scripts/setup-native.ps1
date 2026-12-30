$ErrorActionPreference='Stop'
$repoRoot=Split-Path $PSScriptRoot -Parent
$toolRoot=Join-Path $repoRoot '.tooling'
New-Item -ItemType Directory -Force $toolRoot | Out-Null
$env:UV_CACHE_DIR=Join-Path $toolRoot 'uv-cache'
$env:UV_PYTHON_INSTALL_DIR=Join-Path $toolRoot 'python'
Push-Location $repoRoot
try {
  if(!(Get-Command uv -ErrorAction SilentlyContinue)){throw 'uv is required; no system installation is performed by this script.'}
  uv sync --frozen --python 3.14
  if($LASTEXITCODE -ne 0){throw 'uv environment setup failed'}
  $python=Join-Path $repoRoot '.venv/Scripts/python.exe'
  $downloader=Join-Path $toolRoot 'portable-msvc.py'
  $expected='1791CCCCA594FF083CE8D3E0A139E6156D2C312E24332A909E608010F0230A51'
  if(!(Test-Path $downloader)){
    Invoke-WebRequest 'https://gist.githubusercontent.com/mmozeiko/7f3162ec2988e81e56d5c4e22cde9977/raw/49b58850aa5e5c1e65f090d4651ee76607883e11/portable-msvc.py' -OutFile $downloader
  }
  if((Get-FileHash -LiteralPath $downloader -Algorithm SHA256).Hash -ne $expected){throw 'Portable MSVC downloader checksum mismatch'}
  if(!(Test-Path (Join-Path $toolRoot 'msvc/setup_x64.bat'))){
    # Upstream script extracts official Microsoft packages into this working directory.
    # MSI /a is administrative extraction, not an installed Visual Studio product.
    Push-Location $toolRoot
    try { & $python -u -c "import socket,runpy,sys; socket.setdefaulttimeout(30); script=sys.argv.pop(1); runpy.run_path(script,run_name='__main__')" $downloader --vs 2022 --msvc-version 14.44 --sdk-version 26100 --host x64 --target x64 --accept-license
      if($LASTEXITCODE -ne 0){throw 'Portable MSVC setup failed'}
    } finally { Pop-Location }
  }
  Write-Output 'Local environment ready: .venv (uv tools), .tooling/msvc (compiler + SDK). No persistent PATH or registry configuration added.'
} finally {Pop-Location}
