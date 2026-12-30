/**
 * Cross-platform Auto-Update and Check-For-Update System for ZerotoHero
 * Target repository: https://github.com/Gmoon32/ZerotoHero
 *
 * Strict platform separation:
 * - PC (WebView2 Windows x64): ZerotoHero-WebView2-Windows-x64-v{version}.zip (or .exe)
 * - Android (Capacitor/Java): ZerotoHero-Android-v{version}.apk
 * - Cross-platform guards: Windows client NEVER downloads/applies APK, Android client NEVER downloads/applies Windows ZIP.
 */

import { getOsType, isCapacitor, isDesktop, isNativeMobile, isWebView2 } from './platform'

export const DEFAULT_GITHUB_REPO = 'Gmoon32/ZerotoHero'
export const DEFAULT_RELEASES_API = `https://api.github.com/repos/${DEFAULT_GITHUB_REPO}/releases/latest`
export const DEFAULT_RELEASES_URL = `https://github.com/${DEFAULT_GITHUB_REPO}/releases`
export const CURRENT_APP_VERSION = '0.1.0'

export type UpdatePlatform = 'windows-x64' | 'android' | 'web'

export interface ReleaseAsset {
  name: string
  downloadUrl: string
  size: number
  contentType?: string
}

export interface Semver {
  major: number
  minor: number
  patch: number
  prerelease?: string
}

export interface UpdateInfo {
  currentVersion: string
  latestVersion?: string
  available: boolean
  releaseUrl?: string
  message: string
  releaseName?: string
  releaseNotes?: string
  publishedAt?: string
  platform?: UpdatePlatform
  asset?: ReleaseAsset
  allAssets?: ReleaseAsset[]
  status?: 'up-to-date' | 'update-available' | 'no-release' | 'platform-unsupported' | 'error'
}

export interface UpdateCheckOptions {
  repo?: string
  currentVersion?: string
  platform?: UpdatePlatform
  fetcher?: typeof fetch
  timeoutMs?: number
}

/**
 * Resolve the current platform for auto-update targeting.
 * Priority:
 * 1. Capacitor / Android OS -> 'android'
 * 2. WebView2 / Windows desktop -> 'windows-x64'
 * 3. Fallback -> 'web'
 */
export function resolveUpdatePlatform(): UpdatePlatform {
  if (isCapacitor() || getOsType() === 'android' || (isNativeMobile() && getOsType() !== 'ios')) {
    return 'android'
  }
  if (isWebView2() || (isDesktop() && getOsType() === 'windows') || (getOsType() === 'windows' && typeof process !== 'undefined')) {
    return 'windows-x64'
  }
  return 'web'
}

/**
 * Parse semver string: e.g. "v1.2.0", "1.2.0", "v1.2.0-beta.1", "1.2.3+build.4"
 */
export function parseSemver(tag: string): Semver | null {
  if (!tag || typeof tag !== 'string') return null
  const clean = tag.trim()
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[\w.-]+)?$/.exec(clean)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || undefined,
  }
}

/**
 * Compare two semver strings.
 * Returns:
 *   1 if v1 > v2
 *  -1 if v1 < v2
 *   0 if v1 === v2
 *
 * Rules:
 * - Compares major, minor, patch numerically.
 * - If numeric parts are equal: a version without prerelease is higher than one with prerelease (e.g. 1.0.0 > 1.0.0-rc1).
 * - If both have prereleases, compare lexicographically.
 */
export function compareSemver(v1: string, v2: string): number {
  const p1 = parseSemver(v1)
  const p2 = parseSemver(v2)
  if (!p1 && !p2) return 0
  if (!p1) return -1
  if (!p2) return 1

  if (p1.major !== p2.major) return p1.major > p2.major ? 1 : -1
  if (p1.minor !== p2.minor) return p1.minor > p2.minor ? 1 : -1
  if (p1.patch !== p2.patch) return p1.patch > p2.patch ? 1 : -1

  // Handle prerelease precedence
  if (!p1.prerelease && p2.prerelease) return 1 // 1.0.0 > 1.0.0-beta
  if (p1.prerelease && !p2.prerelease) return -1 // 1.0.0-beta < 1.0.0
  if (p1.prerelease && p2.prerelease) {
    if (p1.prerelease === p2.prerelease) return 0
    return p1.prerelease.localeCompare(p2.prerelease)
  }

  return 0
}

/**
 * Check if remote version is strictly newer than local version.
 */
export function isNewerVersion(remoteTag: string, localVersion: string): boolean {
  return compareSemver(remoteTag, localVersion) > 0
}

/**
 * Format bytes to readable string (e.g. 44.8 MB)
 */
export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0 || !Number.isFinite(bytes)) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let size = bytes
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex++
  }
  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

/**
 * Strictly match release asset for target platform.
 *
 * Platform separation enforcement:
 * - 'windows-x64': MUST NOT match .apk files under any circumstance.
 *   Matches ZerotoHero-WebView2-Windows-x64-v{version}.zip or .exe installer.
 * - 'android': MUST NOT match .zip or .exe files under any circumstance.
 *   Matches ZerotoHero-Android-v{version}.apk.
 * - 'web': Does not match a platform-specific binary installer.
 */
export function matchPlatformAsset(
  assets: Array<{ name: string; browser_download_url: string; size?: number; content_type?: string }>,
  platform: UpdatePlatform,
): ReleaseAsset | undefined {
  if (!Array.isArray(assets) || assets.length === 0) return undefined

  if (platform === 'windows-x64') {
    // Strictly reject APKs
    const winAssets = assets.filter((a) => !/\.apk$/i.test(a.name))
    // Preferred: ZerotoHero-WebView2-Windows-x64.*\.zip or .exe
    const matched =
      winAssets.find((a) => /^zerotohero-webview2-windows-x64.*\.zip$/i.test(a.name)) ||
      winAssets.find((a) => /^zerotohero-webview2-windows-x64.*\.exe$/i.test(a.name)) ||
      winAssets.find((a) => /windows.*x64.*\.zip$/i.test(a.name)) ||
      winAssets.find((a) => /webview2.*\.zip$/i.test(a.name)) ||
      winAssets.find((a) => /\.exe$/i.test(a.name)) ||
      winAssets.find((a) => /\.zip$/i.test(a.name) && !/android|source/i.test(a.name))

    if (!matched) return undefined
    return {
      name: matched.name,
      downloadUrl: matched.browser_download_url,
      size: matched.size ?? 0,
      contentType: matched.content_type,
    }
  }

  if (platform === 'android') {
    // Strictly reject Windows/desktop packages
    const androidAssets = assets.filter((a) => !/\.(zip|exe|msi|dmg|deb|rpm)$/i.test(a.name))
    // Preferred: ZerotoHero-Android-v{version}.apk
    const matched =
      androidAssets.find((a) => /^zerotohero-android.*\.apk$/i.test(a.name)) ||
      androidAssets.find((a) => /android.*\.apk$/i.test(a.name)) ||
      androidAssets.find((a) => /\.apk$/i.test(a.name))

    if (!matched) return undefined
    return {
      name: matched.name,
      downloadUrl: matched.browser_download_url,
      size: matched.size ?? 0,
      contentType: matched.content_type,
    }
  }

  return undefined
}

/**
 * Check for updates against GitHub Releases API.
 */
export async function checkForUpdates(options: UpdateCheckOptions = {}): Promise<UpdateInfo> {
  const repo = options.repo || DEFAULT_GITHUB_REPO
  const currentVersion = options.currentVersion || CURRENT_APP_VERSION
  const platform = options.platform || resolveUpdatePlatform()
  const fetcher = options.fetcher || (typeof fetch !== 'undefined' ? fetch : undefined)
  const timeoutMs = options.timeoutMs || 15_000

  const baseResult: UpdateInfo = {
    currentVersion,
    available: false,
    platform,
    message: 'Đang kiểm tra cập nhật...',
  }

  if (!fetcher) {
    return {
      ...baseResult,
      status: 'error',
      message: 'Môi trường hiện tại không hỗ trợ fetch kết nối mạng.',
    }
  }

  const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`
  const releasesUrl = `https://github.com/${repo}/releases`

  let response: Response
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    response = await fetcher(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ZerotoHero-App',
        'X-GitHub-Api-Version': '2026-03-10',
      },
      signal: controller ? controller.signal : undefined,
    })

  } catch (err: unknown) {
    const error = err as Error
    if (error?.name === 'AbortError') {
      throw new Error('Kiểm tra cập nhật quá thời gian chờ (timeout). Vui lòng thử lại sau.')
    }
    throw new Error(`Không thể kết nối đến máy chủ GitHub: ${error?.message || 'Lỗi mạng'}`)
  } finally {
    if (timer) clearTimeout(timer)
  }

  if (response.status === 404) {
    return {
      ...baseResult,
      status: 'no-release',
      releaseUrl: releasesUrl,
      message: 'Chưa có bản phát hành công khai nào trên GitHub.',
    }
  }

  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub đang giới hạn lượt kiểm tra (Rate Limit). Vui lòng thử lại sau.')
  }

  if (!response.ok) {
    throw new Error(`Không thể kiểm tra cập nhật trên GitHub (HTTP ${response.status}). Vui lòng thử lại sau.`)
  }

  interface GitHubReleaseResponse {
    tag_name: string
    name?: string
    body?: string
    draft?: boolean
    prerelease?: boolean
    html_url?: string
    published_at?: string
    assets?: Array<{
      name: string
      browser_download_url: string
      size?: number
      content_type?: string
    }>
  }

  let releaseData: GitHubReleaseResponse
  try {
    releaseData = (await response.json()) as GitHubReleaseResponse
  } catch {
    throw new Error('Dữ liệu phản hồi từ GitHub Releases không hợp lệ.')
  }

  if (!releaseData || !releaseData.tag_name) {
    return {
      ...baseResult,
      status: 'no-release',
      message: 'Không tìm thấy thông tin phiên bản hợp lệ từ GitHub.',
    }
  }

  // Ignore drafts
  if (releaseData.draft) {
    return {
      ...baseResult,
      status: 'no-release',
      message: 'Bản phát hành gần nhất đang ở trạng thái bản nháp (draft).',
    }
  }

  const latestTag = releaseData.tag_name
  const latestParsed = parseSemver(latestTag)
  const currentParsed = parseSemver(currentVersion)

  if (!latestParsed || latestParsed.prerelease || releaseData.prerelease) {
    throw new Error('Phiên bản phát hành ổn định không hợp lệ.')
  }

  const releaseUrl = `${releasesUrl}/tag/${latestTag}`
  if (releaseData.html_url && releaseData.html_url !== releaseUrl) {
    throw new Error('Địa chỉ bản phát hành GitHub không hợp lệ.')
  }
  const releaseName = releaseData.name || latestTag
  const releaseNotes = releaseData.body || 'Không có ghi chú phát hành.'
  const publishedAt = releaseData.published_at

  const rawAssets = releaseData.assets || []
  const downloadBase = `${releasesUrl}/download/${latestTag}/`
  if (!Array.isArray(rawAssets) || rawAssets.some((asset) =>
    !asset || typeof asset.name !== 'string' || !/^[\w-][\w.-]*$/.test(asset.name) ||
    asset.browser_download_url !== downloadBase + asset.name
  )) {
    throw new Error('Liên kết tải bản cập nhật GitHub không hợp lệ.')
  }
  const allAssets: ReleaseAsset[] = rawAssets.map((a) => ({
    name: a.name,
    downloadUrl: a.browser_download_url,
    size: a.size ?? 0,
    contentType: a.content_type,
  }))

  const matchedAsset = matchPlatformAsset(rawAssets, platform)
  const isNewer = currentParsed ? compareSemver(latestTag, currentVersion) > 0 : false

  const platformDisplayName =
    platform === 'windows-x64'
      ? 'Windows x64'
      : platform === 'android'
        ? 'Android'
        : 'Web'

  if (isNewer) {
    if (matchedAsset) {
      return {
        ...baseResult,
        available: true,
        status: 'update-available',
        latestVersion: latestTag,
        releaseName,
        releaseNotes,
        publishedAt,
        releaseUrl,
        asset: matchedAsset,
        allAssets,
        message: `Đã có phiên bản mới ${latestTag} cho ${platformDisplayName}.`,
      }
    }

    // A newer version exists on GitHub, but no asset for this client's platform
    return {
      ...baseResult,
      available: false,
      status: 'platform-unsupported',
      latestVersion: latestTag,
      releaseName,
      releaseNotes,
      publishedAt,
      releaseUrl,
      allAssets,
      message: `Phiên bản mới ${latestTag} hiện chưa có gói cài đặt cho ${platformDisplayName}.`,
    }
  }

  return {
    ...baseResult,
    available: false,
    status: 'up-to-date',
    latestVersion: latestTag,
    releaseName,
    releaseNotes,
    publishedAt,
    releaseUrl,
    asset: matchedAsset,
    allAssets,
    message: `Bạn đang dùng phiên bản mới nhất (${currentVersion}).`,
  }
}
