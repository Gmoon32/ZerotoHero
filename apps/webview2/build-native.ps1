param([switch]$PrepareOnly)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
  New-Item -ItemType Directory -Force .deps/nlohmann | Out-Null
  if (!(Test-Path .deps/webview2/build/native/include/WebView2.h)) {
    Invoke-WebRequest 'https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.3650.58' -OutFile .deps/webview2.zip
    Expand-Archive -LiteralPath .deps/webview2.zip -DestinationPath .deps/webview2 -Force
  }
  if (!(Test-Path .deps/nlohmann/json.hpp)) {
    Invoke-WebRequest 'https://raw.githubusercontent.com/nlohmann/json/v3.11.3/single_include/nlohmann/json.hpp' -OutFile .deps/nlohmann/json.hpp
  }
  if ($PrepareOnly) { return }
  $stageName = 'dist'
  if ($env:ZTH_WEBVIEW2_STAGE) { $stageName = $env:ZTH_WEBVIEW2_STAGE }
  if ($stageName -ne 'dist' -and $stageName -notmatch '^\.staging[\\/][a-zA-Z0-9_-]+$') { throw 'Invalid project-local stage path' }
  $stagePath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot $stageName))
  $repoRoot=Resolve-Path (Join-Path $PSScriptRoot '../..')
  $portable=Join-Path $repoRoot '.tooling/msvc'
  $venvBin=Join-Path $repoRoot '.venv/Scripts'
  if (Test-Path (Join-Path $portable 'setup_x64.bat')) {
    $compilerVersion=(Get-ChildItem (Join-Path $portable 'VC/Tools/MSVC') -Directory | Sort-Object Name -Descending | Select-Object -First 1).Name
    $sdkVersion=(Get-ChildItem (Join-Path $portable 'Windows Kits/10/Include') -Directory | Sort-Object Name -Descending | Select-Object -First 1).Name
    $compilerBin=Join-Path $portable "VC/Tools/MSVC/$compilerVersion/bin/Hostx64/x64"
    $sdkRoot=Join-Path $portable 'Windows Kits/10'
    $env:PATH="$venvBin;$compilerBin;$(Join-Path $sdkRoot "bin/$sdkVersion/x64");$env:PATH"
    $env:INCLUDE="$(Join-Path $portable "VC/Tools/MSVC/$compilerVersion/include");$(Join-Path $sdkRoot "Include/$sdkVersion/ucrt");$(Join-Path $sdkRoot "Include/$sdkVersion/shared");$(Join-Path $sdkRoot "Include/$sdkVersion/um");$(Join-Path $sdkRoot "Include/$sdkVersion/winrt")"
    $env:LIB="$(Join-Path $portable "VC/Tools/MSVC/$compilerVersion/lib/x64");$(Join-Path $sdkRoot "Lib/$sdkVersion/ucrt/x64");$(Join-Path $sdkRoot "Lib/$sdkVersion/um/x64")"
    & (Join-Path $venvBin 'cmake.exe') -S . -B .build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DZTH_RUNTIME_OUTPUT=$stagePath" "-DCMAKE_CXX_COMPILER=$(Join-Path $compilerBin 'cl.exe')" "-DCMAKE_MAKE_PROGRAM=$(Join-Path $venvBin 'ninja.exe')"
    if ($LASTEXITCODE -ne 0) { throw 'CMake configure failed' }
    & (Join-Path $venvBin 'cmake.exe') --build .build --config Release
    if ($LASTEXITCODE -ne 0) { throw 'C++ build failed' }
    & node (Join-Path $PSScriptRoot 'activate-build.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Cannot activate completed build' }
  } elseif (Get-Command cl.exe -ErrorAction SilentlyContinue) {
    $cmakeGenerator = if (Get-Command ninja.exe -ErrorAction SilentlyContinue) { @("-G", "Ninja") } else { @() }
    cmake -S . -B .build @cmakeGenerator -DCMAKE_BUILD_TYPE=Release "-DZTH_RUNTIME_OUTPUT=$stagePath"
    if ($LASTEXITCODE -ne 0) { throw 'CMake configure failed' }
    cmake --build .build --config Release
    if ($LASTEXITCODE -ne 0) { throw 'C++ build failed' }
    & node (Join-Path $PSScriptRoot 'activate-build.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Cannot activate completed build' }
  } else {
    throw 'Project-local toolchain missing. Run pnpm setup:native first.'
  }
} finally { Pop-Location }
