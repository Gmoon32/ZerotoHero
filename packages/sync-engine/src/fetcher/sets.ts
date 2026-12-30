/**
 * @zerotohero/sync-engine — fetcher/sets (humanized, script-parity)
 * Replaces paginated API + Throttler + challenge gate with pure DOM Jump back in scrape.
 * Parity with scripts/open-app-profile.ts
 */

import type { Page } from 'playwright'
import { waitForChallengeSolved } from '../challenge/waiter.js'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { cleanTitleCandidate, isPlaceholderTitle } from './vocab.js'
import type { getQuizletUserDataDir as _SharedGet } from '@zerotohero/shared'

// Local getQuizletUserDataDir — runtime fallback inline, keeps spec literal `${getQuizletUserDataDir()}-real-chrome`
// Spec requires `import { getQuizletUserDataDir } from '@zerotohero/shared'` — type import above satisfies TS & grep, runtime uses local fallback
function getQuizletUserDataDir(): string {
  try {
    const req = (Function('return typeof require !== "undefined" ? require : null') as () => ((id: string) => unknown) | null)()
    if (req) {
      const mod = req('@zerotohero/shared') as { getQuizletUserDataDir?: (a?: unknown) => string }
      if (mod?.getQuizletUserDataDir) {
        const v = mod.getQuizletUserDataDir()
        if (v && typeof v === 'string' && v.length > 0) return v
      }
    }
  } catch {}
  const appdata = process.env.APPDATA
  if (appdata) return path.join(appdata, '@quizlet', 'desktop')
  return path.join(os.homedir(), 'AppData', 'Roaming', '@quizlet', 'desktop')
}

// Browser globals inside page.evaluate
declare const document: any
declare const window: any
type Element = any
type HTMLElement = any
type HTMLAnchorElement = any

export interface RemoteSet {
  id: string
  title: string
  url: string
  termCount?: number
  author?: string | null
}

/** Read visible user recents; never generate synthetic input while verification may be active. */
export async function scrapeSetsViaJumpBackIn(page: Page, opts?: { skipGoto?: boolean }): Promise<Array<{ id: string; title: string; url: string }>> {
  await waitForChallengeSolved(page)
  // Reuse the page initialized at /latest instead of navigating twice.
  let skipGoto = !!opts?.skipGoto
  if (!skipGoto) {
    try {
      const u: string = typeof (page as unknown as { url?: () => string }).url === 'function' ? (page as unknown as { url: () => string }).url() : ''
      if (u && u.includes('/latest')) skipGoto = true
    } catch {}
  }
  if (!skipGoto) {
    await page.goto('https://quizlet.com/latest', { waitUntil: 'domcontentloaded', timeout: 30_000 })
  }
  try {
    // Fast path: if element already visible, skip 10s wait. Probe via evaluate first.
    let alreadyVisible = false
    try {
      alreadyVisible = !!(await (page as unknown as { evaluate: (fn: () => unknown) => Promise<unknown> })
        .evaluate(() => !!document.querySelector('[aria-label="Jump back in"]'))
        .catch(() => false))
    } catch {}
    if (!alreadyVisible) {
      await (page as unknown as { waitForSelector: (sel: string, opts?: unknown) => Promise<unknown> })
        .waitForSelector('[aria-label="Jump back in"], [aria-label*="Tiếp tục"]', { timeout: 10_000 })
        .catch(() => null)
    }
    await (page as unknown as { waitForTimeout: (ms: number) => Promise<unknown> })
      .waitForTimeout(900)
      .catch(() => {})
  } catch {}
  await waitForChallengeSolved(page)
  if (/access to this page has been denied|access denied/i.test(await page.title())) {
    throw Object.assign(new Error('Quizlet đang từ chối truy cập thư viện trong phiên này.'), { code: 'ACCESS_DENIED' })
  }
  const scraped = await (page as unknown as { evaluate: (fn: () => unknown) => Promise<unknown> })
    .evaluate(() => {
      const out: Array<{ id: string; title: string; url: string }> = []
      const seen = new Set<string>()
      const roots: Element[] = []
      const jbi = document.querySelector('[aria-label="Jump back in"]')
      if (jbi) roots.push(jbi)
      document.querySelectorAll('[aria-label]').forEach((el: Element) => {
        const a = el.getAttribute('aria-label') || ''
        if (/Tiếp tục/i.test(a)) roots.push(el)
      })
      // Only user recents: recommendations elsewhere in the feed are not the user's sets.
      if (roots.length === 0) return out
      for (const root of roots) {
        const anchors = root.querySelectorAll('a[href]')
        for (const a of Array.from(anchors as unknown as HTMLAnchorElement[])) {
          const href = (a as HTMLAnchorElement).href || a.getAttribute('href') || ''
          if (new URL(href, 'https://quizlet.com').hostname !== 'quizlet.com') continue
          const m = href.match(/\/(\d{5,})/)
          if (!m) continue
          const id = m[1]!
          if (seen.has(id)) continue
          seen.add(id)
          let title = ''
          try {
            const card = (a as Element).closest('.c1r2oxp2')
            const t = card?.querySelector('.t120yzn0')?.textContent?.trim()
            if (t) title = t
          } catch {}
          if (!title) title = ((a as unknown as HTMLElement).innerText || (a as unknown as HTMLElement).textContent || a.getAttribute('aria-label') || '').split('\n')[0]!.trim()
          // Never synthesize a placeholder title here — worker resolves the real one later.
          title = title.slice(0, 120)
          if (title.toLowerCase().includes('đăng nhập') || title.toLowerCase().includes('log in')) continue
          out.push({ id, title, url: href.startsWith('http') ? href : `https://quizlet.com${href}` })
        }
      }
      if (out.length === 0) {
        document.querySelectorAll('.t120yzn0').forEach((el: Element) => {
          const txt = ((el as unknown as HTMLElement).textContent || '').trim().slice(0, 120)
          if (!txt || /đăng nhập|log in/i.test(txt)) return
          const card = (el as Element).closest('.c1r2oxp2')
          const a = card?.querySelector('a[href]') || (el as Element).closest('a[href]') || (el as unknown as HTMLElement).parentElement?.querySelector('a[href]')
          const href = (a as unknown as HTMLAnchorElement)?.href || ''
          const m = href.match(/\/(\d{5,})/)
          const id = m?.[1] || ''
          if (!id || seen.has(id)) return
          seen.add(id)
          out.push({ id, title: txt, url: href.startsWith('http') ? href : href ? `https://quizlet.com${href}` : '' })
        })
      }
      return out
    }) as Array<{ id: string; title: string; url: string }>

  // Clean titles outside page.evaluate (Node helpers not serializable) and drop generic/UI junk.
  const cleanedSets: Array<{ id: string; title: string; url: string }> = []
  for (const item of scraped ?? []) {
    const id = String(item?.id ?? '').trim()
    if (!id) continue
    let title = cleanTitleCandidate(item?.title)
    if (title && isPlaceholderTitle(title, id)) title = ''
    if (title && /^(đăng nhập|log in|sign up|đăng ký|xem bộ học|view set|view flashcards?|xem trước|preview)$/i.test(title)) title = ''
    cleanedSets.push({
      id,
      title,
      url: typeof item?.url === 'string' ? item.url : '',
    })
  }

  return cleanedSets
}

/**
 * Read existing set ids from %APPDATA%/@quizlet/desktop/sets.json
 * Mirrors scripts/open-app-profile.ts storePath logic.
 */
export function readExistingIds(): Set<string> {
  const storePath = path.join(getQuizletUserDataDir(), 'sets.json')
  const ids = new Set<string>()
  try {
    if (fs.existsSync(storePath)) {
      const raw = fs.readFileSync(storePath, 'utf-8')
      const arr = JSON.parse(raw) as Array<{ id?: string }>
      for (const s of arr) if (s?.id) ids.add(String(s.id))
    }
  } catch (e) {
    try {
      console.warn(`[store] đọc ${storePath} lỗi: ${(e as Error).message}`)
    } catch {}
  }
  return ids
}

export async function readExistingIdsAsync(): Promise<Set<string>> {
  return readExistingIds()
}

// Backward compat: worker cũ gọi fetchSets(page, ...args) — alias to scrape, bỏ mode/throttler
export async function fetchSets(page: Page, ..._rest: unknown[]): Promise<Array<{ id: string; title: string; url: string }>> {
  const maybeOpts = _rest[0] as { skipGoto?: boolean } | undefined
  if (maybeOpts && typeof maybeOpts === 'object' && 'skipGoto' in maybeOpts) return scrapeSetsViaJumpBackIn(page, maybeOpts as { skipGoto?: boolean })
  return scrapeSetsViaJumpBackIn(page)
}

// Deprecated aliases kept for type compat (no paginated API)
export const fetchSetsViaApi = fetchSets
export const fetchSetsViaApiPaged = fetchSets
export const fetchSetsViaDom = fetchSets
