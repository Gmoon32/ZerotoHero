/**
 * @zerotohero/sync-engine — shared/cookies
 * Pure Node, zero Electron. Cookie sync helpers extracted from
 * apps/desktop/electron/electronProvider.ts with CF fix.
 *
 * Fix: SYNC_COOKIE_NAMES must include cf_clearance (and __cf_bm, _cfuvid)
 * otherwise CF challenge loops because clearance token never syncs.
 */

export interface SyncCookie {
  name: string
  value: string
  domain?: string
  path?: string
  expires?: number
  httpOnly?: boolean
  secure?: boolean
  sameSite?: 'Strict' | 'Lax' | 'None'
}

/**
 * Electron cookies use `expirationDate` + `sameSite: no_restriction|lax|strict|unspecified`
 * Playwright uses `expires` (-1 for session) + `sameSite: Strict|Lax|None`.
 */
export interface ElectronCookieInput {
  name: string
  value: string
  domain?: string
  hostOnly?: boolean
  path?: string
  expirationDate?: number
  expires?: number
  secure?: boolean
  httpOnly?: boolean
  sameSite?: string
}

export interface PlaywrightCookie {
  name: string
  value: string
  domain: string
  path: string
  expires: number
  httpOnly: boolean
  secure: boolean
  sameSite: 'Strict' | 'Lax' | 'None'
}

// --- Constants ---

/** All cookies that must be synced between Chrome and Electron/persist. Includes CF clearance. */
export const SYNC_COOKIE_NAMES: string[] = [
  'qtkn',
  'qid',
  'quizlet_session',
  'qlts',
  'cf_clearance',
  '__cf_bm',
  '_cfuvid',
]

const SYNC_COOKIE_SET = new Set<string>(SYNC_COOKIE_NAMES)

// --- Domain normalization ---

/** Canonical domain for Quizlet cookies. */
export const DEFAULT_QUIZLET_DOMAIN = '.quizlet.com'

/**
 * Normalize domain: empty -> DEFAULT_QUIZLET_DOMAIN, `quizlet.com` -> `.quizlet.com`.
 * Keeps other domains as-is (e.g. cf cookies may be `.quizlet.com` or `quizlet.com`).
 * Returns fallback if input is falsy or whitespace.
 */
export function normalizeDomain(domain?: string): string {
  if (!domain || typeof domain !== 'string' || domain.trim() === '') {
    return DEFAULT_QUIZLET_DOMAIN
  }
  const d = domain.trim()
  if (d === 'quizlet.com') return '.quizlet.com'
  // also handle leading dot equivalence: keep as provided but ensure leading dot for quizlet host
  // if it's quizlet sub-domain without dot, keep; most logic treats them as same key.
  return d
}

/** Normalize path, fallback to '/'. */
export function normalizePath(path?: string): string {
  if (!path || typeof path !== 'string' || path.trim() === '') return '/'
  return path
}

/**
 * Domain for comparison: strip leading dot, lower-case.
 * `.quizlet.com` vs `quizlet.com` -> `quizlet.com`
 */
export function canonicalDomain(domain?: string): string {
  const d = normalizeDomain(domain)
  return d.replace(/^\./, '').toLowerCase()
}

/** Build dedup key: name|canonicalDomain|path */
export function cookieKey(c: Pick<SyncCookie, 'name' | 'domain' | 'path'>): string {
  return `${c.name}|${canonicalDomain(c.domain)}|${normalizePath(c.path)}`
}

// --- Core helpers ---

/** Whether a cookie name is considered sync-worthy (includes sp.* variants). */
export function isSyncCookie(name: string): boolean {
  if (!name) return false
  if (SYNC_COOKIE_SET.has(name)) return true
  if (name.startsWith('sp.')) return true
  if (name.startsWith('sp_')) return true
  if (name === 'sp') return true
  return false
}

/** Filter list to only sync cookies. */
export function filterSyncCookies(cookies: SyncCookie[]): SyncCookie[] {
  return cookies.filter((c) => isSyncCookie(c.name))
}

/** Alias kept for backwards compat — same as filterSyncCookies */
export function filterCookies(cookies: SyncCookie[]): SyncCookie[] {
  return filterSyncCookies(cookies)
}

// --- Playwright serialization ---

/**
 * Convert SyncCookies to Playwright `context.addCookies` format.
 * - domain fallback `.quizlet.com`
 * - path fallback `/`
 * - expires `-1` for session cookies, otherwise numeric epoch seconds
 * - sameSite default `Lax`
 * - httpOnly/secure coerced to boolean
 */
export function serializeForPlaywright(cookies: SyncCookie[]): PlaywrightCookie[] {
  return cookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: normalizeDomain(c.domain),
    path: normalizePath(c.path),
    expires: typeof c.expires === 'number' && c.expires > 0 && c.expires !== -1 ? c.expires : -1,
    httpOnly: !!c.httpOnly,
    secure: !!c.secure,
    sameSite: (c.sameSite as PlaywrightCookie['sameSite']) ?? 'Lax',
  }))
}

/**
 * Legacy alias — returns Playwright-compatible cookies.
 * @deprecated use serializeForPlaywright
 */
export function serializeCookies(cookies: SyncCookie[]): SyncCookie[] {
  // keep as identity for backwards compat, but also ensure shape is SyncCookie[]
  return cookies.map((c) => ({ ...c }))
}

/**
 * @deprecated use parseElectronCookies or filterSyncCookies
 */
export function deserializeCookies(raw: SyncCookie[]): SyncCookie[] {
  return raw.map((c) => ({ ...c }))
}

// --- Electron parsing ---

function mapSameSiteFromElectron(sameSite?: string): 'Strict' | 'Lax' | 'None' {
  if (!sameSite) return 'Lax'
  const ss = String(sameSite).toLowerCase()
  if (ss === 'no_restriction' || ss === 'none') return 'None'
  if (ss === 'lax') return 'Lax'
  if (ss === 'strict') return 'Strict'
  // handle already capitalized variants
  if (ss === 'None'.toLowerCase()) return 'None'
  return 'Lax'
}

function mapSameSiteToElectron(sameSite?: string): string | undefined {
  if (!sameSite) return undefined
  const ss = String(sameSite).toLowerCase()
  if (ss === 'lax') return 'lax'
  if (ss === 'strict') return 'strict'
  if (ss === 'none' || ss === 'no_restriction') return 'no_restriction'
  return undefined
}

/**
 * Parse Electron cookie objects (partition.cookies.get) into SyncCookie[].
 * Handles `expirationDate` -> `expires`, and `sameSite` mapping.
 * Domain fallback: if missing/empty, uses DEFAULT_QUIZLET_DOMAIN.
 * If domain does not contain `quizlet.com`, keeps it as-is but callers may drop via fallback logic.
 */
export function parseElectronCookies(electronCookies: ElectronCookieInput[]): SyncCookie[] {
  return electronCookies.map((c) => {
    const domainRaw = (c as unknown as { domain?: string }).domain
    // fallback logic mirrors electronProvider syncChromeToElectron:
    // if domain missing -> DEFAULT_QUIZLET_DOMAIN, otherwise keep.
    // electron's hostOnly cookies have no domain — fallback.
    const domain = normalizeDomain(domainRaw)
    const pathVal = normalizePath(c.path)
    const expirationDate = (c as unknown as { expirationDate?: number }).expirationDate
    const expiresRaw = typeof expirationDate === 'number' ? expirationDate : c.expires
    const expires = typeof expiresRaw === 'number' && expiresRaw > 0 && expiresRaw !== -1 ? expiresRaw : undefined
    return {
      name: c.name,
      value: c.value,
      domain,
      path: pathVal,
      ...(expires !== undefined ? { expires } : {}),
      httpOnly: !!c.httpOnly,
      secure: !!c.secure,
      sameSite: mapSameSiteFromElectron(c.sameSite),
    } as SyncCookie
  })
}

/**
 * Build Electron CookiesSetDetails-compatible `url` + `domain` for a given SyncCookie.
 * Mirrors electronProvider logic: host = domain.replace(/^\./,'') || 'quizlet.com' ; url=`https://${host}${path}`
 * If domain doesn't include `quizlet.com`, return url with fallback and domain undefined to allow host-only set.
 * Caller should try primary then fallback to `https://quizlet.com`.
 */
export function toElectronSetDetails(cookie: SyncCookie): {
  url: string
  domain?: string
  path: string
  name: string
  value: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
  sameSite?: string
} {
  const domain = normalizeDomain(cookie.domain)
  const pathVal = normalizePath(cookie.path)
  const host = domain.replace(/^\./, '') || 'quizlet.com'
  const url = `https://${host}${pathVal}`
  const isQuizlet = domain.includes('quizlet.com')
  const details: {
    url: string
    domain?: string
    path: string
    name: string
    value: string
    secure?: boolean
    httpOnly?: boolean
    expirationDate?: number
    sameSite?: string
  } = {
    url,
    name: cookie.name,
    value: cookie.value,
    path: pathVal,
    ...(isQuizlet ? { domain } : {}),
    secure: !!cookie.secure,
    httpOnly: !!cookie.httpOnly,
  }
  if (typeof cookie.expires === 'number' && cookie.expires > 0 && cookie.expires !== -1) {
    details.expirationDate = cookie.expires
  }
  const ss = mapSameSiteToElectron(cookie.sameSite)
  if (ss) details.sameSite = ss
  return details
}

/**
 * Fallback details for host-only set: url `https://quizlet.com` and no domain.
 */
export function toElectronSetDetailsFallback(cookie: SyncCookie): ReturnType<typeof toElectronSetDetails> {
  const d = toElectronSetDetails(cookie)
  return { ...d, url: 'https://quizlet.com', domain: undefined }
}

// --- Merge + header ---

/**
 * Merge two cookie lists, `incoming` has precedence over `existing`.
 * Dedup key is `name|canonicalDomain|path` so `.quizlet.com` vs `quizlet.com` collapses.
 * Cookies not in incoming are preserved from existing.
 */
export function mergeCookies(existing: SyncCookie[], incoming: SyncCookie[]): SyncCookie[] {
  const map = new Map<string, SyncCookie>()
  for (const c of existing) {
    const k = cookieKey(c)
    // keep first occurrence; normalize domain for stored value
    if (!map.has(k)) map.set(k, { ...c, domain: normalizeDomain(c.domain), path: normalizePath(c.path) })
  }
  for (const c of incoming) {
    const k = cookieKey(c)
    // incoming overrides — normalize domain/path for consistency
    map.set(k, { ...c, domain: normalizeDomain(c.domain), path: normalizePath(c.path) })
  }
  return Array.from(map.values())
}

/**
 * Serialize cookies to HTTP Cookie header string: `name=value; name2=value2`.
 * Values are not encoded; caller should ensure they are safe. Filters empty names.
 */
export function toHeaderString(cookies: SyncCookie[]): string {
  return cookies
    .filter((c) => c.name && typeof c.value === 'string')
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')
}

/**
 * Build header string from only sync cookies (convenience).
 */
export function toSyncHeaderString(cookies: SyncCookie[]): string {
  return toHeaderString(filterSyncCookies(cookies))
}
