/**
 * Pure OS/runtime detection — no node:fs imports.
 * Works in Node, WebView2, Capacitor and plain web.
 */

export type OsType = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'web'

/**
 * Detect current OS. Priority:
 * 1) Capacitor.getPlatform() if available
 * 2) process.platform (win32/darwin/linux)
 * 3) navigator.userAgent
 * 4) fallback 'web'
 */
export function getOsType(): OsType {
  // 1) Capacitor — highest priority (covers Android/iOS/WebView)
  try {
    const g = globalThis as unknown as {
      Capacitor?: { getPlatform?: () => string }
      window?: { Capacitor?: { getPlatform?: () => string } }
    }
    const cap = g.Capacitor ?? g.window?.Capacitor
    if (cap && typeof cap.getPlatform === 'function') {
      const p = cap.getPlatform()
      if (p === 'android') return 'android'
      if (p === 'ios') return 'ios'
      if (p === 'web') return 'web'
      // Unknown platform — fall through to process/platform check
    }
  } catch {}

  // 2) Node: process.platform
  try {
    const plat =
      typeof process !== 'undefined'
        ? (process as unknown as { platform?: string }).platform
        : undefined
    if (plat === 'win32' || plat === 'windows') return 'windows'
    if (plat === 'darwin') return 'macos'
    if (plat === 'linux') return 'linux'
    if (plat === 'android') return 'android'
  } catch {}

  // 3) Browser userAgent fallback
  try {
    const g = globalThis as unknown as {
      navigator?: { userAgent?: string }
      window?: { navigator?: { userAgent?: string } }
    }
    const ua = g.navigator?.userAgent ?? g.window?.navigator?.userAgent ?? ''
    const lower = ua.toLowerCase()
    if (lower.includes('android')) return 'android'
    if (/iphone|ipad|ipod/.test(lower)) return 'ios'
    if (lower.includes('win')) return 'windows'
    if (lower.includes('mac')) return 'macos'
    if (lower.includes('linux')) return 'linux'
  } catch {}

  return 'web'
}

export function isWebView2(): boolean {
  const host = globalThis as unknown as {
    window?: { chrome?: { webview?: { postMessage?: unknown } } }
  }
  return typeof host.window?.chrome?.webview?.postMessage === 'function'
}

export function isCapacitor(): boolean {
  try {
    const g = globalThis as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean }
      window?: { Capacitor?: { isNativePlatform?: () => boolean } }
    }
    const cap = g.Capacitor ?? g.window?.Capacitor
    // Strict per spec: check window.Capacitor?.isNativePlatform?.()
    if (cap?.isNativePlatform && typeof cap.isNativePlatform === 'function') {
      try {
        return !!cap.isNativePlatform()
      } catch {
        return false
      }
    }
    return false
  } catch {}
  return false
}

export function isNativeMobile(): boolean {
  const t = getOsType()
  return t === 'android' || t === 'ios'
}

export function isDesktop(): boolean {
  if (!isWebView2()) return false
  const t = getOsType()
  return t === 'windows' || t === 'macos' || t === 'linux'
}
