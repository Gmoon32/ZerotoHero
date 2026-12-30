/**
 * @zerotohero/sync-engine — shared/headers
 * Pure Node, zero Electron. Chrome 136 header rebuild ported from
 * apps/desktop/electron/main.ts onBeforeSendHeaders.
 *
 * Single source of truth for Chrome constants is mirrored from
 * packages/shared/src/chrome.ts (CHROME_VERSION 136.0.7103.92).
 * No import of electron, no session access.
 */

// --- Chrome 136 constants (mirrored from @zerotohero/shared/chrome.ts) ---
// Single source: CHROME_VERSION 136.0.7103.92 — update here + packages/shared/src/chrome.ts + apps/desktop/electron/stealthPreload.ts together

export const CHROME_VERSION = '136.0.7103.92'
export const CHROME_MAJOR_VERSION = '136'

export const CHROME_UA =
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VERSION} Safari/537.36`

export const CHROME_SEC_CH_UA = '"Not(A:Brand";v="99", "Google Chrome";v="136", "Chromium";v="136"'

export const CHROME_SEC_CH_UA_FULL_VERSION = CHROME_VERSION

export const CHROME_SEC_CH_UA_FULL_VERSION_LIST =
  '"Not(A:Brand";v="99.0.0.0", "Google Chrome";v="136.0.7103.92", "Chromium";v="136.0.7103.92"'

export const CHROME_SEC_CH_UA_MOBILE = '?0'
export const CHROME_SEC_CH_UA_PLATFORM = '"Windows"'
export const CHROME_SEC_CH_UA_ARCH = '"x86"'
export const CHROME_SEC_CH_UA_BITNESS = '"64"'
export const CHROME_SEC_CH_UA_PLATFORM_VERSION = '"15.0.0"'
export const CHROME_SEC_CH_UA_MODEL = '""'

export const CHROME_ACCEPT_LANGUAGE = 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'

export const CHROME_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7'

// --- Ordered header list — insertion order matters for wire (Chrome 136) ---

/**
 * Header order matching real Chrome 136 wire (explorer scan).
 * Wire order: sec-ch-ua, sec-ch-ua-mobile, sec-ch-ua-platform,
 * upgrade-insecure-requests, user-agent, accept,
 * sec-fetch-site/mode/dest (+ sec-fetch-user), accept-encoding,
 * accept-language, priority, referer, cookie.
 * Includes all Client Hints + fetch metadata + priority + accept.
 * High-entropy hints (arch/bitness/full-version etc.) follow
 * sec-ch-ua-platform before upgrade-insecure-requests — as Chrome
 * emits low-entropy first then high-entropy when enabled.
 */
export const CHROME_HEADER_ORDER: string[] = [
  'Sec-CH-UA',
  'Sec-CH-UA-Mobile',
  'Sec-CH-UA-Platform',
  'Sec-CH-UA-Full-Version',
  'Sec-CH-UA-Full-Version-List',
  'Sec-CH-UA-Arch',
  'Sec-CH-UA-Bitness',
  'Sec-CH-UA-Platform-Version',
  'Sec-CH-UA-Model',
  'Upgrade-Insecure-Requests',
  'User-Agent',
  'Accept',
  'Sec-Fetch-Site',
  'Sec-Fetch-Mode',
  'Sec-Fetch-User',
  'Sec-Fetch-Dest',
  'Accept-Encoding',
  'Accept-Language',
  'Priority',
  'Referer',
  'Cookie',
]

/** Return Chrome UA constant (pure function for testability). */
export function getChromeUserAgent(): string {
  return CHROME_UA
}

export interface BuildChromeHeadersOptions {
  userAgent?: string
  accept?: string
  acceptLanguage?: string
  secFetchDest?: string
  secFetchMode?: string
  secFetchSite?: string
  secFetchUser?: string
  upgradeInsecureRequests?: string
  priority?: string
  /** Optional referer — if omitted and url is provided, defaults to origin/ */
  referer?: string
  /** Optional cookie header value */
  cookie?: string
  /** Extra headers to merge (preserved after ordered headers). */
  extraHeaders?: Record<string, string>
}

/**
 * Build Chrome 136 headers for a given URL.
 * - Pure Node, no electron.
 * - Keeps insertion order per CHROME_HEADER_ORDER.
 * - Allows overrides via opts.
 * - Appends extraHeaders not already present (case-insensitive dedup).
 * - If opts.referer not provided, tries to derive `Referer` as `${origin}/` from url.
 *
 * @param url - target URL (used for Referer inference, not for strict sec-fetch logic)
 * @param opts - overrides
 * @returns ordered Record<string,string> (insertion order = wire order)
 */
export function buildChromeHeaders(
  url: string,
  opts: BuildChromeHeadersOptions = {},
): Record<string, string> {
  const headers: Record<string, string> = {}

  // 1. Core UA + Client Hints in Chrome 136 wire order:
  //    sec-ch-ua, sec-ch-ua-mobile, sec-ch-ua-platform,
  //    full-version/list/arch/bitness/platform-version/model,
  //    upgrade-insecure-requests, user-agent, accept,
  //    sec-fetch-site/mode/user/dest, accept-language, priority.
  headers['Sec-CH-UA'] = CHROME_SEC_CH_UA
  headers['Sec-CH-UA-Mobile'] = CHROME_SEC_CH_UA_MOBILE
  headers['Sec-CH-UA-Platform'] = CHROME_SEC_CH_UA_PLATFORM
  headers['Sec-CH-UA-Full-Version'] = CHROME_SEC_CH_UA_FULL_VERSION
  headers['Sec-CH-UA-Full-Version-List'] = CHROME_SEC_CH_UA_FULL_VERSION_LIST
  headers['Sec-CH-UA-Arch'] = CHROME_SEC_CH_UA_ARCH
  headers['Sec-CH-UA-Bitness'] = CHROME_SEC_CH_UA_BITNESS
  headers['Sec-CH-UA-Platform-Version'] = CHROME_SEC_CH_UA_PLATFORM_VERSION
  headers['Sec-CH-UA-Model'] = CHROME_SEC_CH_UA_MODEL
  headers['Upgrade-Insecure-Requests'] = opts.upgradeInsecureRequests ?? '1'
  headers['User-Agent'] = opts.userAgent ?? CHROME_UA
  headers['Accept'] = opts.accept ?? CHROME_ACCEPT
  headers['Sec-Fetch-Site'] = opts.secFetchSite ?? 'none'
  headers['Sec-Fetch-Mode'] = opts.secFetchMode ?? 'navigate'
  headers['Sec-Fetch-User'] = opts.secFetchUser ?? '?1'
  headers['Sec-Fetch-Dest'] = opts.secFetchDest ?? 'document'
  headers['Accept-Language'] = opts.acceptLanguage ?? CHROME_ACCEPT_LANGUAGE
  headers['Priority'] = opts.priority ?? 'u=0, i'

  // 2. Optional Referer / Cookie
  if (opts.referer) {
    headers['Referer'] = opts.referer
  } else if (url) {
    try {
      const u = new URL(url)
      headers['Referer'] = `${u.protocol}//${u.host}/`
    } catch {
      // ignore invalid URL
    }
  }
  if (opts.cookie) {
    headers['Cookie'] = opts.cookie
  }

  // 3. Merge extraHeaders with case-insensitive dedup (don't overwrite ordered ones)
  if (opts.extraHeaders) {
    for (const [k, v] of Object.entries(opts.extraHeaders)) {
      if (v == null || String(v).trim() === '') continue
      const lower = k.toLowerCase()
      const already = Object.keys(headers).some((h) => h.toLowerCase() === lower)
      if (!already) headers[k] = String(v)
    }
  }

  // 4. Ensure final order respects CHROME_HEADER_ORDER first, then extras in insertion order
  const ordered: Record<string, string> = {}
  for (const name of CHROME_HEADER_ORDER) {
    if (headers[name] !== undefined) ordered[name] = headers[name]
  }
  for (const [k, v] of Object.entries(headers)) {
    if (!(k in ordered)) ordered[k] = v
  }
  return ordered
}

/**
 * Rebuild headers from an incoming electron `requestHeaders` map
 * STRIPPED: was Chrome 136 header spoof (rebuild in Chrome wire order, Sec-CH-UA etc), now passthrough for clean Chrome.
 * Chrome clean mode uses real browser headers; no spoof. Keep function for API compat but return src as-is.
 * This is passthrough — not used for spoof, kept to preserve build compatibility (main.ts / manager.ts previously rebuilt headers).
 */
export function rebuildHeadersFromSource(
  src: Record<string, string>,
  _overrides?: BuildChromeHeadersOptions,
): Record<string, string> {
  // STRIPPED: was spoof rebuild, now clean passthrough
  return { ...src }
}

// --- Sanitization ---

const FORBIDDEN_HEADER_NAMES = new Set<string>([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'upgrade',
  'expect',
  'via',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'accept-encoding',
  'content-encoding',
])

export const FORBIDDEN_HEADERS = FORBIDDEN_HEADER_NAMES

/**
 * Sanitize headers before sending to Quizlet / Playwright extraHTTPHeaders.
 * - Filters forbidden headers (host, content-length, connection, etc.)
 * - Drops headers with empty values
 * - Preserves case of allowed headers
 */
export function sanitizeHeadersForQuizlet(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    if (v == null) continue
    const val = String(v)
    if (val.trim() === '') continue
    if (FORBIDDEN_HEADER_NAMES.has(k.toLowerCase())) continue
    out[k] = val
  }
  return out
}

/** Convenience: build + sanitize in one step */
export function buildSanitizedChromeHeaders(
  url: string,
  opts?: BuildChromeHeadersOptions,
): Record<string, string> {
  return sanitizeHeadersForQuizlet(buildChromeHeaders(url, opts))
}

// Legacy type alias for backwards compat (was interface)
export interface ChromeHeaders {
  'User-Agent': string
  'Sec-CH-UA'?: string
  'Sec-CH-UA-Mobile'?: string
  'Sec-CH-UA-Platform'?: string
  'Sec-CH-UA-Full-Version'?: string
  'Sec-CH-UA-Full-Version-List'?: string
  'Sec-CH-UA-Arch'?: string
  'Sec-CH-UA-Bitness'?: string
  'Sec-CH-UA-Platform-Version'?: string
  'Sec-CH-UA-Model'?: string
  'Accept-Language'?: string
  Accept?: string
  'Sec-Fetch-Dest'?: string
  'Sec-Fetch-Mode'?: string
  'Sec-Fetch-Site'?: string
  'Sec-Fetch-User'?: string
  'Upgrade-Insecure-Requests'?: string
  Priority?: string
  Referer?: string
  Cookie?: string
}
