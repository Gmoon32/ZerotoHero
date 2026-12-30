param([switch]$Debug)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try {
    $localJdk = Join-Path $projectRoot '.tooling/jdk-17.0.21+9'
    if (Test-Path $localJdk) { $env:JAVA_HOME = $localJdk }
    if (-not $env:JAVA_HOME) { throw 'Set JAVA_HOME to a JDK 17 installation before building Android.' }
    if (-not $env:ANDROID_HOME -and -not $env:ANDROID_SDK_ROOT) {
        throw 'Set ANDROID_HOME or ANDROID_SDK_ROOT to the existing Android SDK (platform 34 / build tools).'
    }
    & pnpm --filter '@zerotohero/mobile' build
    if ($LASTEXITCODE -ne 0) { throw 'Mobile web build failed.' }
    & pnpm --filter '@zerotohero/mobile' exec cap sync android
    if ($LASTEXITCODE -ne 0) { throw 'Capacitor sync failed.' }

    $targetTask = if ($Debug) { ':app:assembleDebug' } else { ':app:assembleRelease' }
    Write-Host "[BUILD] Assembling Android $targetTask..." -ForegroundColor Cyan
    & './apps/mobile/android/gradlew.bat' -p apps/mobile/android $targetTask :app:testDebugUnitTest :app:lintDebug --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Android build/lint failed.' }

    $builtApkName = if ($Debug) { 'app-debug.apk' } else { 'app-release-unsigned.apk' }
    $variantDir = if ($Debug) { 'debug' } else { 'release' }
    $sourceApk = Join-Path $projectRoot "apps/mobile/android/app/build/outputs/apk/$variantDir/$builtApkName"
    if (-not (Test-Path -LiteralPath $sourceApk -PathType Leaf)) { throw 'Expected APK was not generated.' }

    # Copy to root dist-release folder for convenient 1-click access
    $distRelease = Join-Path $projectRoot 'dist-release'
    if (-not (Test-Path $distRelease)) { New-Item -ItemType Directory -Path $distRelease -Force | Out-Null }

    $outputName = if ($Debug) { 'ZerotoHero-Android-debug.apk' } else { 'ZerotoHero-Android-unsigned.apk' }
    $canonicalApk = Join-Path $distRelease $outputName
    Copy-Item -Path $sourceApk -Destination $canonicalApk -Force

    # Also compute SHA256
    $hash = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($canonicalApk)
    try {
        $sha256 = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
    } finally {
        $stream.Dispose()
        $hash.Dispose()
    }

    Write-Host "`n========================================================" -ForegroundColor Green
    Write-Host "[SUCCESS] Android build output (sign unsigned APKs before distribution):" -ForegroundColor Green
    Write-Host "  -> $canonicalApk" -ForegroundColor Yellow
    Write-Host "  SHA256: $sha256" -ForegroundColor Gray
    Write-Host "========================================================`n" -ForegroundColor Green

    Write-Output $canonicalApk
} finally { Pop-Location }
