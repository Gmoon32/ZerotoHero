/**
 * @zerotohero/sync-engine — fetcher/vocab (humanized, script-parity)
 * Replaces hidden-page, throttler, challenge gate with single-page humanized flow.
 * Parity with scripts/open-app-profile.ts fetchVocabViaPage + normalizeCardUrl
 */

import type { Page } from 'playwright'
import { isCaptchaPage } from '../challenge/detector.js'
import { waitForChallengeSolved } from '../challenge/waiter.js'
import { readPageVocabulary, parseStudiableItems, isCompleteVocabulary } from './page-data.js'


// Browser globals inside page.evaluate
declare const document: any
declare const window: any
type Element = any
type HTMLElement = any
declare function fetch(input: string, init?: unknown): Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

export interface VocabTerm {
  term: string
  definition: string
  termId?: string
  imageUrl?: string
}

export interface VocabResult {
  status: 'ready' | 'blocked' | 'error' | 'needs_login'
  data?: {
    title?: string
    terms: VocabTerm[]
  }
  error?: string
}

export function normalizeCardUrl(input: string): string {
  const m = input.match(/(?:^|\/)(\d{5,})(?:\/|-|$)/)
  return m?.[1] ? `https://quizlet.com/${m[1]}/` : input
}

function isTargetSet(url: URL, setId: string): boolean {
  return url.hostname === 'quizlet.com' && url.pathname.match(/(?:^|\/)(\d{5,})(?:\/|-|$)/)?.[1] === setId
}

// Lightweight helpers for opportunistic poll — no humanDelay inside
async function fetchViaApiOnce(page: Page, setId: string, challengeTimeoutMs = 120_000, retryAfterSolve = true): Promise<Array<{ term: string; definition: string }> | null> {
  const result = await page.evaluate(async (sid: string) => {
    const res = await fetch(`https://quizlet.com/webapi/3.9/studiable-item-documents?filters[studiableContainerId]=${sid}&filters[studiableContainerType]=1&perPage=1000`, {
      credentials: 'include', headers: { accept: 'application/json' },
      signal: (globalThis as any).AbortSignal.timeout(15_000),
    })
    if (!res.ok) return { status: res.status, terms: null }
    const json = await res.json() as any
    const items = json?.responses?.[0]?.models?.studiableItem ?? json?.responses?.[0]?.models?.studiable_item ?? []
    return { status: 200, terms: items }
  }, setId)
  if (result.status === 429) throw Object.assign(new Error('Rate limited; stop sync and try again later'), { code: 'RATE_LIMITED' })
  if (result.status === 401 || result.status === 403) {
    if (retryAfterSolve && await isCaptchaPage(page)) {
      await waitForChallengeSolved(page, { timeoutMs: challengeTimeoutMs })
      return fetchViaApiOnce(page, setId, challengeTimeoutMs, false)
    }
    throw Object.assign(new Error(result.status === 401
      ? 'Phiên Quizlet đã hết hạn. Vui lòng đăng nhập lại.'
      : 'API Quizlet từ chối truy cập (403) và chưa đọc được đầy đủ dữ liệu từ trang.'), { code: result.status === 401 ? 'AUTH_REQUIRED' : 'ACCESS_DENIED' })
  }
  if (result.status !== 200) throw Object.assign(new Error(`API HTTP ${result.status}`), { code: 'HTTP_ERROR' })
  // Never silently claim an endpoint-capped set is complete.
  if (result.terms && result.terms.length >= 1000) throw Object.assign(new Error('Set reaches API page limit; full pagination required'), { code: 'INCOMPLETE_DATA' })
  const terms = parseStudiableItems(result.terms, setId)
  return terms.length ? terms : null
}

async function fetchViaDomOnce(page: Page): Promise<Array<{ term: string; definition: string }>> {
  try {
    const viaDom = await (page as unknown as { evaluate: (fn: () => unknown) => Promise<unknown> })
      .evaluate(() => {
        const w = window as unknown as {
          Quizlet?: { setPageData?: { setData?: { terms?: Array<{ term: string; definition: string; termId?: string; imageUrl?: string }> } } }
        }
        const sd = w.Quizlet?.setPageData?.setData
        if (sd?.terms?.length)
          return sd.terms
            .map((t) => ({ term: String(t.term).trim(), definition: String(t.definition).trim() }))
            .filter((c) => c.term || c.definition)
        const out: Array<{ term: string; definition: string }> = []
        const nodes1 = document.querySelectorAll('.SetPageTerm')
        if (nodes1.length) {
          nodes1.forEach((node: any) => {
            const termEl = node.querySelector('.SetPageTerm-termText')
            const defEl = node.querySelector('.SetPageTerm-definitionText')
            const term = ((termEl?.textContent ?? (node as Element).getAttribute('data-term') ?? '') as string).trim()
            const definition = ((defEl?.textContent ?? (node as Element).getAttribute('data-definition') ?? '') as string).trim()
            if (term || definition) out.push({ term, definition })
          })
          if (out.length) return out
        }
        const nodes2 = document.querySelectorAll('.SetPageTermsList-term')
        nodes2.forEach((node: any) => {
          const textEls = node.querySelectorAll('.TermText')
          const term = ((textEls[0]?.textContent ?? '') as string).trim()
          const definition = ((textEls[1]?.textContent ?? '') as string).trim()
          if (term || definition) out.push({ term, definition })
        })
        if (out.length) return out
        const termTexts = Array.from(document.querySelectorAll('.TermText') as any) as any[]
        for (let i = 0; i < termTexts.length; i += 2) {
          const term = (((termTexts[i] as any)?.textContent ?? '') as string).trim()
          const definition = (((termTexts[i + 1] as any)?.textContent ?? '') as string).trim()
          if (term || definition) out.push({ term, definition })
        }
        return out
      })
      .catch(() => [] as Array<{ term: string; definition: string }>) as Array<{ term: string; definition: string }>
    return viaDom ?? []
  } catch {
    return []
  }
}

export function cleanTitleCandidate(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let title = raw.replace(/\s+/g, ' ').trim()
  if (!title) return ''
  // Strip known Quizlet prefixes (repeat in case of stacked labels).
  let prev = ''
  while (prev !== title) {
    prev = title
    title = title.replace(/^(?:Thẻ ghi nhớ|Flashcards|Thẻ|Learn):\s*/i, '').trim()
  }
  // Only strip known suffixes — never split on arbitrary '-' (real titles contain hyphens).
  prev = ''
  while (prev !== title) {
    prev = title
    title = title.replace(/\s*(?:\|\s*Quizlet|-\s*Quizlet|\|\s*Flashcards)\s*$/i, '').trim()
  }
  return title.slice(0, 120)
}

export function isPlaceholderTitle(title: unknown, setId?: string | number): boolean {
  const cleaned = cleanTitleCandidate(title)
  if (!cleaned) return true
  const lower = cleaned.toLowerCase()
  if (/^\d+$/.test(cleaned)) return true
  if (/^bộ\s+\d+$/i.test(cleaned)) return true
  if (/^bộ học chưa đặt tên$/i.test(cleaned)) return true
  if (lower === 'quizlet' || lower === 'thẻ ghi nhớ' || lower === 'flashcards' || lower === 'learn' || lower === 'trang chủ') {
    return true
  }
  if (setId !== undefined && setId !== null) {
    const sid = String(setId).trim()
    if (sid && lower === sid.toLowerCase()) return true
  }
  return false
}

function pageUrlBelongsToSet(url: string, setId?: string): boolean {
  const sid = typeof setId === 'string' ? setId.trim() : ''
  if (!sid) return true
  if (!url) return false
  // Accept /<id>/, <id>-flash-cards, and id in query params.
  if (url.includes(`/${sid}/`) || url.includes(`/${sid}-`)) return true
  try {
    const parsed = new URL(url)
    for (const key of ['id', 'setId', 'set', 'studiableContainerId']) {
      if (parsed.searchParams.get(key) === sid) return true
    }
  } catch {}
  const escaped = sid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[/?&=#])${escaped}(?:$|[/?#&=-])`).test(url)
}

export async function extractRealTitle(page: Page, setId?: string): Promise<string> {
  try {
    let currentUrl = ''
    try {
      currentUrl = typeof (page as unknown as { url?: () => string }).url === 'function'
        ? (page as unknown as { url: () => string }).url()
        : ''
    } catch {}
    // Never trust a title from the previously loaded set.
    if (!pageUrlBelongsToSet(currentUrl, setId)) return ''

    const candidates = (await (page as unknown as { evaluate: (fn: () => unknown) => Promise<unknown> })
      .evaluate(() => {
        const out: string[] = []
        const push = (v: unknown): void => {
          if (typeof v === 'string' && v.trim()) out.push(v)
        }
        try {
          const w = window as unknown as {
            Quizlet?: {
              setPageData?: { setData?: { title?: string }; set?: { title?: string } }
              setData?: { title?: string }
            }
          }
          push(w.Quizlet?.setPageData?.setData?.title)
          push(w.Quizlet?.setPageData?.set?.title)
          push(w.Quizlet?.setData?.title)
        } catch {}
        try {
          const meta = document.querySelector('meta[property="og:title"]') as unknown as { content?: string } | null
          push(meta?.content)
        } catch {}
        try {
          const h1 = document.querySelector('h1') as unknown as { innerText?: string } | null
          push(h1?.innerText)
        } catch {}
        try {
          push((document as unknown as { title?: string }).title)
        } catch {}
        return out
      })
      .catch(() => [] as string[])) as string[]

    if (!Array.isArray(candidates)) return ''
    for (const raw of candidates) {
      const cleaned = cleanTitleCandidate(raw)
      if (cleaned && !isPlaceholderTitle(cleaned, setId)) return cleaned
    }
    return ''
  } catch {
    return ''
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function attachTitleToTerms(
  terms: Array<{ term: string; definition: string }>,
  page: Page,
  setId?: string,
): Promise<Array<{ term: string; definition: string }>> {
  try {
    const captcha = (await isCaptchaPage(page).catch(() => false)) as boolean
    let real = captcha ? '' : await extractRealTitle(page, setId)
    // Title is often populated just after terms — poll briefly, but don't delay when already valid.
    if (!real && !captcha) {
      const deadline = Date.now() + 2_000
      while (!real && Date.now() < deadline) {
        await sleepMs(250)
        real = await extractRealTitle(page, setId)
      }
    }
    if (real) {
      ;(terms as unknown as Record<string, unknown>).title = real
      ;(terms as unknown as Record<string, unknown>).__title = real
    }
  } catch {}
  return terms
}

function attachedTitleOf(terms: Array<{ term: string; definition: string }>): string {
  try {
    const rec = terms as unknown as Record<string, unknown>
    const raw = rec?.['title'] ?? rec?.['__title']
    const cleaned = cleanTitleCandidate(raw)
    return cleaned && !isPlaceholderTitle(cleaned) ? cleaned : ''
  } catch {
    return ''
  }
}

export async function fetchVocabViaPage(
  page: Page,
  setId: string,
  _title?: string,
  opts: { challengeTimeoutMs?: number } = {},
): Promise<Array<{ term: string; definition: string }>> {
  if (!/^\d+$/.test(setId)) throw new Error('Invalid numeric set ID')
  const solve = () => waitForChallengeSolved(page, { timeoutMs: opts.challengeTimeoutMs ?? 120_000 })
  await solve() // Never leave an existing challenge to navigate elsewhere.
  const current = new URL(page.url())
  const atTarget = isTargetSet(current, setId)
  if (!atTarget) {
    const response = await page.goto(`https://quizlet.com/${setId}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    if (response?.status() === 429) throw Object.assign(new Error('Navigation rate limited; retry later'), { code: 'RATE_LIMITED' })
    await solve()
    if (response && response.status() >= 400 && response.status() !== 403) throw new Error(`Navigation HTTP ${response.status()}`)
  }
  // Local hydration polling generates no remote API traffic.
  const deadline = Date.now() + 8_000
  let apiAttempted = false
  let apiError: (Error & { code?: string }) | undefined
  let expectedCount: number | undefined
  let deniedSince: number | undefined
  while (Date.now() < deadline) {
    await solve()
    const activeUrl = new URL(page.url())
    if (!isTargetSet(activeUrl, setId)) {
      throw Object.assign(new Error('Page changed during verification; refusing data from another set'), { code: 'NAVIGATION_CHANGED' })
    }
    if (/access to this page has been denied|access denied|page not found|set not found/i.test(await page.title())) {
      // Allow a blocked-page widget to hydrate; never request the API behind a hard denial.
      deniedSince ??= Date.now()
      if (Date.now() - deniedSince >= 2000) throw Object.assign(new Error('Quizlet đang từ chối mở học phần trong phiên trình duyệt này. Chưa lưu dữ liệu; hãy kiểm tra trang trong trình duyệt.'), { code: 'ACCESS_DENIED' })
      await new Promise(r => setTimeout(r, 500))
      continue
    }
    const embedded = await readPageVocabulary(page, setId)
    expectedCount = embedded.expectedCount ?? expectedCount
    if (isCompleteVocabulary(embedded)) return attachTitleToTerms(embedded.terms, page, setId)
    const dom = await fetchViaDomOnce(page)
    // Hydrated data is authoritative when its count matches the requested set.
    // API access denial does not invalidate data already delivered with the page.
    if (!apiAttempted) {
      apiAttempted = true
      try {
        const api = await fetchViaApiOnce(page, setId, opts.challengeTimeoutMs)
        await solve()
        if (api?.length && (expectedCount == null || api.length === expectedCount)) return attachTitleToTerms(api, page, setId)
      } catch (e) {
        apiError = e as Error & { code?: string }
        if (['HEADLESS_CHALLENGE', 'RATE_LIMITED', 'CAPTCHA_GATE_TIMEOUT', 'CANCELLED', 'INCOMPLETE_DATA'].includes(apiError.code ?? '')) throw e
      }
    }
    if (dom.length && expectedCount === dom.length) return attachTitleToTerms(dom, page, setId)
    await new Promise(r => setTimeout(r, 500))
  }
  if (apiError) throw apiError
  throw Object.assign(new Error(`No vocabulary found for ${setId}; existing data preserved`), { code: 'EMPTY_DATA' })
}

// Backward compat wrappers for old worker/cli that expect fetchVocab -> VocabResult
export async function fetchVocab(page: Page, setId: string, _opts?: unknown): Promise<VocabResult> {
  const terms = await fetchVocabViaPage(page, String(setId))
  const title = attachedTitleOf(terms)
  return { status: 'ready', data: { terms, ...(title ? { title } : {}) } }
}

export async function fetchVocabViaDomFallback(page: Page, setId: string, _opts?: unknown): Promise<VocabResult> {
  const terms = await fetchVocabViaPage(page, String(setId))
  const title = attachedTitleOf(terms)
  return {
    status: terms.length ? 'ready' : 'error',
    data: { terms, ...(title ? { title } : {}) },
    error: terms.length ? undefined : 'empty',
  }
}

export async function fetchVocabBatch(page: Page, setIds: string[], _opts?: unknown): Promise<Map<string, VocabResult>> {
  const out = new Map<string, VocabResult>()
  for (const sid of setIds) {
    const terms = await fetchVocabViaPage(page, String(sid))
    const title = attachedTitleOf(terms)
    out.set(String(sid), { status: 'ready', data: { terms, ...(title ? { title } : {}) } })
    try {
      await (page as unknown as { waitForTimeout: (ms: number) => Promise<unknown> }).waitForTimeout(800).catch(() => {})
    } catch {}
  }
  try {
    await (page as unknown as { goto: (url: string, opts?: unknown) => Promise<unknown> })
      .goto('https://quizlet.com/latest', { waitUntil: 'domcontentloaded' })
      .catch(() => {})
  } catch {}
  return out
}
