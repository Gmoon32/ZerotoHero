#!/usr/bin/env node
/**
 * Automated Verification Suite for ZerotoHero Cross-Platform Auto-Update System
 *
 * Verifies:
 * 1. Semver parsing and comparison (equality, bumps, prereleases, malformed tags)
 * 2. Strict platform separation:
 *    - Windows PC x64 client matches ZIP/EXE, NEVER matches APK
 *    - Android client matches APK, NEVER matches ZIP/EXE
 *    - Cross-platform protection when releases have partial platform assets
 * 3. GitHub Releases API querying simulation with mock fetcher:
 *    - 200 with new version -> available = true, platform asset matched
 *    - 200 with current/older version -> available = false, up-to-date
 *    - 404 no releases -> available = false, no-release
 *    - 403/429 rate limits -> error thrown
 *    - Draft releases ignored
 * 4. Target repository and URL constants:
 *    - Repo: Gmoon32/ZerotoHero
 *    - Endpoint: https://api.github.com/repos/Gmoon32/ZerotoHero/releases/latest
 * 5. File size formatting utility
 */

import {
  parseSemver,
  compareSemver,
  isNewerVersion,
  formatFileSize,
  matchPlatformAsset,
  checkForUpdates,
  DEFAULT_GITHUB_REPO,
  DEFAULT_RELEASES_API,
  DEFAULT_RELEASES_URL,
} from '../packages/shared/src/update.ts'

let total = 0
let passed = 0
let failed = 0

function check(name, condition, details = '') {
  total++
  if (condition) {
    passed++
    console.log(`[PASS] ${name}${details ? ` — ${details}` : ''}`)
    return true
  } else {
    failed++
    console.error(`[FAIL] ${name}${details ? ` — ${details}` : ''}`)
    return false
  }
}

console.log('=== ZerotoHero Cross-Platform Auto-Update Test Suite ===')
console.log(`Timestamp: ${new Date().toISOString()}`)
console.log('')

// ---------------------------------------------------------------------------
// 1. Repository and API Endpoint Configuration
// ---------------------------------------------------------------------------
console.log('--- 1. Target Repository & Endpoint Configuration ---')
check(
  'DEFAULT_GITHUB_REPO matches Gmoon32/ZerotoHero',
  DEFAULT_GITHUB_REPO === 'Gmoon32/ZerotoHero',
  DEFAULT_GITHUB_REPO,
)
check(
  'DEFAULT_RELEASES_API points to latest releases endpoint',
  DEFAULT_RELEASES_API === 'https://api.github.com/repos/Gmoon32/ZerotoHero/releases/latest',
  DEFAULT_RELEASES_API,
)
check(
  'DEFAULT_RELEASES_URL points to GitHub releases page',
  DEFAULT_RELEASES_URL === 'https://github.com/Gmoon32/ZerotoHero/releases',
  DEFAULT_RELEASES_URL,
)
console.log('')

// ---------------------------------------------------------------------------
// 2. Semver Parsing and Comparison
// ---------------------------------------------------------------------------
console.log('--- 2. Semver Parsing & Comparison ---')
const v1 = parseSemver('v1.2.3')
check('parseSemver("v1.2.3")', v1 && v1.major === 1 && v1.minor === 2 && v1.patch === 3)

const v2 = parseSemver('0.1.0')
check('parseSemver("0.1.0") without prefix', v2 && v2.major === 0 && v2.minor === 1 && v2.patch === 0)

const v3 = parseSemver('v2.0.0-beta.1')
check('parseSemver with prerelease', v3 && v3.major === 2 && v3.prerelease === 'beta.1')

check('parseSemver invalid tag returns null', parseSemver('invalid-tag') === null)
check('parseSemver empty string returns null', parseSemver('') === null)

// Comparison tests
check('compareSemver: 1.2.0 > 1.1.9 (minor bump)', compareSemver('v1.2.0', 'v1.1.9') === 1)
check('compareSemver: 2.0.0 > 1.9.9 (major bump)', compareSemver('2.0.0', '1.9.9') === 1)
check('compareSemver: 1.0.1 > 1.0.0 (patch bump)', compareSemver('1.0.1', '1.0.0') === 1)
check('compareSemver: 1.0.0 === 1.0.0 (equality)', compareSemver('v1.0.0', '1.0.0') === 0)
check('compareSemver: 0.1.0 < 0.2.0 (older)', compareSemver('0.1.0', '0.2.0') === -1)
check('compareSemver: 1.0.0 > 1.0.0-rc.1 (stable > prerelease)', compareSemver('1.0.0', '1.0.0-rc.1') === 1)

check('isNewerVersion: v1.0.0 is newer than 0.1.0', isNewerVersion('v1.0.0', '0.1.0') === true)
check('isNewerVersion: 0.1.0 is not newer than 0.1.0', isNewerVersion('v0.1.0', '0.1.0') === false)
check('isNewerVersion: 0.0.9 is not newer than 0.1.0', isNewerVersion('0.0.9', '0.1.0') === false)
console.log('')

// ---------------------------------------------------------------------------
// 3. Platform Asset Matching & Strict Separation
// ---------------------------------------------------------------------------
console.log('--- 3. Platform Asset Matching & Strict Separation ---')

const sampleAssets = [
  {
    name: 'ZerotoHero-WebView2-Windows-x64-v1.2.0.zip',
    browser_download_url: 'https://github.com/Gmoon32/ZerotoHero/releases/download/v1.2.0/ZerotoHero-WebView2-Windows-x64-v1.2.0.zip',
    size: 44762982,
    content_type: 'application/zip',
  },
  {
    name: 'ZerotoHero-Android-v1.2.0.apk',
    browser_download_url: 'https://github.com/Gmoon32/ZerotoHero/releases/download/v1.2.0/ZerotoHero-Android-v1.2.0.apk',
    size: 4788809,
    content_type: 'application/vnd.android.package-archive',
  },
  {
    name: 'SHA256SUMS.txt',
    browser_download_url: 'https://github.com/Gmoon32/ZerotoHero/releases/download/v1.2.0/SHA256SUMS.txt',
    size: 256,
  },
]

// Windows x64 platform check
const winAsset = matchPlatformAsset(sampleAssets, 'windows-x64')
check('Windows x64 matches ZerotoHero-WebView2-Windows-x64-v1.2.0.zip', winAsset?.name === 'ZerotoHero-WebView2-Windows-x64-v1.2.0.zip')
check('Windows x64 downloadUrl matches ZIP', winAsset?.downloadUrl.endsWith('.zip') === true)
check('Windows x64 size matches 44,762,982 bytes', winAsset?.size === 44762982)

// Android platform check
const androidAsset = matchPlatformAsset(sampleAssets, 'android')
check('Android matches ZerotoHero-Android-v1.2.0.apk', androidAsset?.name === 'ZerotoHero-Android-v1.2.0.apk')
check('Android downloadUrl matches APK', androidAsset?.downloadUrl.endsWith('.apk') === true)
check('Android size matches 4,788,809 bytes', androidAsset?.size === 4788809)

// Strict Negative Guards:
// A Windows client MUST NEVER match an APK
const onlyAndroidAssets = [
  {
    name: 'ZerotoHero-Android-v1.2.0.apk',
    browser_download_url: 'https://github.com/Gmoon32/ZerotoHero/releases/download/v1.3.0/ZerotoHero-Android-v1.2.0.apk',
    size: 4788809,
  },
]
const winRejectsApk = matchPlatformAsset(onlyAndroidAssets, 'windows-x64')
check('Strict Guard: Windows client NEVER matches Android APK', winRejectsApk === undefined)

// An Android client MUST NEVER match a Windows ZIP or EXE
const onlyWinAssets = [
  {
    name: 'ZerotoHero-WebView2-Windows-x64-v1.2.0.zip',
    browser_download_url: 'https://github.com/Gmoon32/ZerotoHero/releases/download/v1.3.0/ZerotoHero-WebView2-Windows-x64-v1.2.0.zip',
    size: 44762982,
  },
  {
    name: 'ZerotoHero-Setup.exe',
    browser_download_url: 'https://github.com/Gmoon32/ZerotoHero/releases/download/v1.3.0/ZerotoHero-Setup.exe',
    size: 45000000,
  },
]
const androidRejectsWin = matchPlatformAsset(onlyWinAssets, 'android')
check('Strict Guard: Android client NEVER matches Windows ZIP or EXE', androidRejectsWin === undefined)

// Web platform returns undefined for binary matching
const webAsset = matchPlatformAsset(sampleAssets, 'web')
check('Web platform does not match native installer binary', webAsset === undefined)

console.log('')

// ---------------------------------------------------------------------------
// 4. File Size Formatter
// ---------------------------------------------------------------------------
console.log('--- 4. File Size Formatter ---')
check('formatFileSize(0) -> 0 B', formatFileSize(0) === '0 B')
check('formatFileSize(1024) -> 1.0 KB', formatFileSize(1024) === '1.0 KB')
check('formatFileSize(44762982) -> 42.7 MB', formatFileSize(44762982) === '42.7 MB')
check('formatFileSize(4788809) -> 4.6 MB', formatFileSize(4788809) === '4.6 MB')
console.log('')

// ---------------------------------------------------------------------------
// 5. GitHub Releases API Simulation (Mock Fetcher)
// ---------------------------------------------------------------------------
console.log('--- 5. GitHub Releases API Simulation ---')

// Mock 1: Newer release available with both Windows and Android assets
function mockFetchSuccess() {
  return Promise.resolve({
    status: 200,
    ok: true,
    json: () =>
      Promise.resolve({
        tag_name: 'v1.2.0',
        name: 'ZerotoHero v1.2.0 — Cập nhật tính năng học tập mới',
        body: '### Tính năng mới\n- Thêm tự động kiểm tra cập nhật\n- Tối ưu hiệu năng',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/Gmoon32/ZerotoHero/releases/tag/v1.2.0',
        published_at: '2026-11-19T10:00:00Z',
        assets: sampleAssets,
      }),
  })
}

// Test Windows client update check
{
  const res = await checkForUpdates({
    currentVersion: '0.1.0',
    platform: 'windows-x64',
    fetcher: mockFetchSuccess,
  })
  check('Windows check: available is true', res.available === true)
  check('Windows check: status is update-available', res.status === 'update-available')
  check('Windows check: latestVersion is v1.2.0', res.latestVersion === 'v1.2.0')
  check('Windows check: asset is Windows ZIP', res.asset?.name === 'ZerotoHero-WebView2-Windows-x64-v1.2.0.zip')
  check('Windows check: release notes present', !!res.releaseNotes && res.releaseNotes.includes('Tính năng mới'))
  check('Windows check: message mentions Windows x64', res.message.includes('Windows x64'))
}

// Test Android client update check
{
  const res = await checkForUpdates({
    currentVersion: '0.1.0',
    platform: 'android',
    fetcher: mockFetchSuccess,
  })
  check('Android check: available is true', res.available === true)
  check('Android check: status is update-available', res.status === 'update-available')
  check('Android check: asset is Android APK', res.asset?.name === 'ZerotoHero-Android-v1.2.0.apk')
  check('Android check: message mentions Android', res.message.includes('Android'))
}

// Test Up-to-date client (current version is 1.2.0)
{
  const res = await checkForUpdates({
    currentVersion: '1.2.0',
    platform: 'windows-x64',
    fetcher: mockFetchSuccess,
  })
  check('Up-to-date check: available is false', res.available === false)
  check('Up-to-date check: status is up-to-date', res.status === 'up-to-date')
  check('Up-to-date check: message says phiên bản mới nhất', res.message.includes('phiên bản mới nhất'))
}

// Test Partial Release: release only has Android APK, checked from Windows client
function mockFetchOnlyAndroid() {
  return Promise.resolve({
    status: 200,
    ok: true,
    json: () =>
      Promise.resolve({
        tag_name: 'v1.3.0',
        draft: false,
        assets: onlyAndroidAssets,
      }),
  })
}
{
  const res = await checkForUpdates({
    currentVersion: '1.2.0',
    platform: 'windows-x64',
    fetcher: mockFetchOnlyAndroid,
  })
  check('Cross-Platform Guard: Windows reports platform-unsupported when only APK exists', res.status === 'platform-unsupported')
  check('Cross-Platform Guard: available is false', res.available === false)
  check('Cross-Platform Guard: asset is undefined for Windows', res.asset === undefined)
}

// Test Partial Release: release only has Windows ZIP, checked from Android client
function mockFetchOnlyWindows() {
  return Promise.resolve({
    status: 200,
    ok: true,
    json: () =>
      Promise.resolve({
        tag_name: 'v1.3.0',
        draft: false,
        assets: onlyWinAssets,
      }),
  })
}
{
  const res = await checkForUpdates({
    currentVersion: '1.2.0',
    platform: 'android',
    fetcher: mockFetchOnlyWindows,
  })
  check('Cross-Platform Guard: Android reports platform-unsupported when only Windows ZIP exists', res.status === 'platform-unsupported')
  check('Cross-Platform Guard: available is false for Android', res.available === false)
  check('Cross-Platform Guard: asset is undefined for Android', res.asset === undefined)
}

// Test 404: No releases published yet
function mockFetch404() {
  return Promise.resolve({
    status: 404,
    ok: false,
  })
}
{
  const res = await checkForUpdates({
    currentVersion: '0.1.0',
    platform: 'windows-x64',
    fetcher: mockFetch404,
  })
  check('404 check: available is false', res.available === false)
  check('404 check: status is no-release', res.status === 'no-release')
  check('404 check: message indicates no public releases', res.message.includes('Chưa có bản phát hành công khai'))
}

// Test 403 / 429: Rate limit
function mockFetchRateLimit() {
  return Promise.resolve({
    status: 403,
    ok: false,
  })
}
{
  let caught = false
  try {
    await checkForUpdates({
      currentVersion: '0.1.0',
      platform: 'windows-x64',
      fetcher: mockFetchRateLimit,
    })
  } catch (e) {
    caught = true
    check('Rate limit throws error with clear explanation', e.message.includes('giới hạn lượt kiểm tra'))
  }
  check('Rate limit error was caught', caught)
}

// Test Draft release is ignored
function mockFetchDraft() {
  return Promise.resolve({
    status: 200,
    ok: true,
    json: () =>
      Promise.resolve({
        tag_name: 'v2.0.0',
        draft: true,
        assets: sampleAssets,
      }),
  })
}
{
  const res = await checkForUpdates({
    currentVersion: '0.1.0',
    platform: 'windows-x64',
    fetcher: mockFetchDraft,
  })
  check('Draft release is ignored (available is false)', res.available === false)
  check('Draft release status is no-release', res.status === 'no-release')
}

console.log('')

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log('=== TEST SUMMARY ===')
console.log(`Passed: ${passed}/${total}`)
console.log(`Failed: ${failed}/${total}`)

if (failed > 0) {
  console.error('RESULT: FAILED — Một số kiểm thử cập nhật không đạt yêu cầu.')
  process.exit(1)
} else {
  console.log('RESULT: PASSED 100% — Toàn bộ kiểm thử cập nhật xuyên nền tảng đạt chuẩn.')
  process.exit(0)
}
