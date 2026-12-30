import * as path from 'node:path'
import * as os from 'node:os'

/** Preserve the established data/profile directory across the host migration.
 * WebView2 sidecar and standalone Node use the same platform-specific path.
 * No runtime imports or folder migration; existing sets and login stay in place.
 */
export function getQuizletUserDataDir(): string {
  // Platform-specific config directories; preserve the established storage name.
  // Win: %APPDATA%.
  try {
    const plat =
      typeof process !== 'undefined'
        ? (process as unknown as { platform?: string }).platform
        : undefined
    if (!plat || plat === 'win32' || plat === 'windows') {
      const appdata = process.env.APPDATA
      if (appdata && typeof appdata === 'string' && appdata.length > 0) {
        return path.join(appdata, '@quizlet', 'desktop')
      }
    }
  } catch {}

  // Linux: XDG_CONFIG_HOME, falling back to ~/.config.
  try {
    const plat =
      typeof process !== 'undefined'
        ? (process as unknown as { platform?: string }).platform
        : undefined
    if (plat === 'linux') {
      const xdg = process.env.XDG_CONFIG_HOME
      if (xdg && typeof xdg === 'string' && xdg.length > 0) {
        return path.join(xdg, '@quizlet', 'desktop')
      }
    }
  } catch {}

  // 4) Final homedir fallback — cross-platform correct
  // Win: ~/AppData/Roaming  | macOS: ~/Library/Application Support | linux: ~/.config
  try {
    const home = os.homedir()
    if (home && typeof home === 'string' && home.length > 0) {
      const plat =
        typeof process !== 'undefined'
          ? (process as unknown as { platform?: string }).platform
          : undefined
      if (plat === 'darwin') {
        return path.join(
          home,
          'Library',
          'Application Support',
          '@quizlet',
          'desktop',
        )
      }
      if (plat === 'linux') {
        return path.join(home, '.config', '@quizlet', 'desktop')
      }
      // win32 or unknown -> Windows style keeps compat with scripts/test-sync.ts:59
      return path.join(home, 'AppData', 'Roaming', '@quizlet', 'desktop')
    }
  } catch {}

  // Ultra fallback if os.homedir() itself throws (e.g., no home)
  try {
    const plat =
      typeof process !== 'undefined'
        ? (process as unknown as { platform?: string }).platform
        : undefined
    if (plat === 'darwin') {
      const h = process.env.HOME
      if (h)
        return path.join(
          h,
          'Library',
          'Application Support',
          '@quizlet',
          'desktop',
        )
    }
    if (plat === 'linux') {
      const xdg = process.env.XDG_CONFIG_HOME
      if (xdg) return path.join(xdg, '@quizlet', 'desktop')
      const h = process.env.HOME
      if (h) return path.join(h, '.config', '@quizlet', 'desktop')
    }
    return (
      path.join(
        process.env.APPDATA || process.env.HOME || '',
        '@quizlet',
        'desktop',
      ) || '@quizlet/desktop'
    )
  } catch {
    return '@quizlet/desktop'
  }
}

/** Alias for callers that expect Sync suffix — same implementation. */
export const getQuizletUserDataDirSync = getQuizletUserDataDir

/** Convenience for electronProvider — same helper, exported for discoverability. */
export function getRealChromeUserDataDir(): string {
  return getQuizletUserDataDir()
}
