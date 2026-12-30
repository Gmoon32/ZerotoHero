/**
 * @zerotohero/sync-engine — browser/pool
 * N-tab parallel BrowserPool over BrowserManager's persistent context.
 * - constructor clamps concurrency 1..12 default 6
 * - init() probes singleton page, ensures ctx, navigates /latest if needed, sets probePage
 * - expand(n) creates n pages via ctx.newPage() + humanWarmup dedup 2s per page
 * - acquire() pops free or polls 50ms
 * - release() moves inUse -> free
 * - discardAndRecreate() closes page, creates new via ctx.newPage() + humanWarmup, keep-alive probe protected
 * - closeAll() closes all pooled pages
 * - close() delegates to mgr.close()
 * Minimal, no challenge logic.
 */

import type { BrowserContext, Page } from 'playwright'
import type { BrowserManager } from './manager.js'
import { humanWarmup } from './human.js'
import { isCaptchaPage } from '../challenge/detector.js'

export interface BrowserPoolOptions {
  manager: BrowserManager
  concurrency: number
  keepAliveUrl?: string
}

export class BrowserPool {
  private mgr: BrowserManager
  private concurrency: number
  private keepAliveUrl: string
  private ctx: BrowserContext | null = null
  private free: Page[] = []
  private inUse: Set<Page> = new Set()
  private pending: string[] = [] // unused, kept for spec compat
  probePage: Page | null = null

  constructor(opts: { manager: BrowserManager; concurrency: number; keepAliveUrl?: string }) {
    this.mgr = opts.manager
    const raw = typeof opts.concurrency === 'number' ? opts.concurrency : 6
    let c = Math.floor(raw)
    if (!Number.isFinite(c)) c = 6
    c = Math.max(1, Math.min(12, c))
    this.concurrency = c
    this.keepAliveUrl = opts.keepAliveUrl ?? 'https://quizlet.com/latest'
  }

  /**
   * Init pool: get singleton probe page from manager, ensure context,
   * navigate to keepAliveUrl (/latest) if needed, set probePage and push to free.
   */
  async init(): Promise<Page> {
    const page = await this.mgr.getPage()
    let ctx = this.mgr.getContext()
    if (!ctx) {
      try {
        await this.mgr.launch()
      } catch {}
      ctx = this.mgr.getContext()
    }
    if (!ctx) throw new Error('BrowserPool: context not available after init')
    this.ctx = ctx
    this.probePage = page

    try {
      const url: string =
        typeof (page as unknown as { url?: () => string }).url === 'function'
          ? (page as unknown as { url: () => string }).url()
          : ''
      if (!url || !url.includes('/latest')) {
        await (page as unknown as { goto: (u: string, o: unknown) => Promise<unknown> })
          .goto(this.keepAliveUrl, { waitUntil: 'domcontentloaded', timeout: 15000 })
          .catch(() => {})
      }
    } catch {}

    if (!this.free.includes(page) && !this.inUse.has(page)) {
      this.free.push(page)
    }
    return page
  }

  private async createSinglePage(): Promise<Page> {
    if (!this.ctx) {
      this.ctx = this.mgr.getContext()
      if (!this.ctx) {
        try { await this.mgr.launch().catch(() => {}); this.ctx = this.mgr.getContext() } catch {}
      }
      if (!this.ctx) throw new Error('BrowserPool: context not initialized — call init() first')
    }
    let p: Page
    try {
      const maybeCreate = (this.mgr as unknown as { createPage?: () => Promise<Page> }).createPage
      if (typeof maybeCreate === 'function' && this.ctx) {
        p = await this.ctx.newPage()
      } else {
        p = await this.ctx.newPage()
      }
    } catch {
      p = await this.ctx.newPage()
    }
    try {
      await humanWarmup(p as unknown)
    } catch {}
    return p
  }

  /**
   * Expand pool by n pages: each via ctx.newPage() + humanWarmup (dedup 2s per page).
   */
  async expand(n: number): Promise<void> {
    if (!this.ctx) {
      this.ctx = this.mgr.getContext()
      if (!this.ctx) {
        try { await this.mgr.launch().catch(() => {}); this.ctx = this.mgr.getContext() } catch {}
      }
      if (!this.ctx) throw new Error('BrowserPool: context not initialized — call init() first')
    }
    const count = Math.max(0, Math.floor(n) || 0)
    for (let i = 0; i < count; i++) {
      const p = await this.createSinglePage()
      this.free.push(p)
    }
  }

  /**
   * Create 1 page via ctx.newPage() + humanWarmup (dedup 2s), push to free, return page.
   * Extracted from expand(n) for single-tab creation.
   */
  async expandOne(): Promise<Page> {
    const p = await this.createSinglePage()
    this.free.push(p)
    return p
  }

  /**
   * Gradually expand pool one-by-one with stagger and captcha checks.
   * FIX (chall-expand): navigate directly to target học phần, not /latest.
   * - If opts.targetSetIds provided (non-empty), each i navigates to https://quizlet.com/{targetSetIds[i]}/ directly.
   *   This makes CF captcha detection happen on the actual set page where CF triggers (per user bug report),
   *   instead of wasting a navigation to /latest and missing set-only challenges.
   * - Fallback to keepAliveUrl (default /latest) when no targetSetIds (backward compat for tests/CLI).
   * - To maximize fast-path reuse when pool is LIFO (free.pop) and worker queue is FIFO (shift),
   *   we create pages for targetSetIds in reverse so that first queue item gets last-created (pop) page that is already at its URL.
   * - Still lightweight commit 8000, humanWarmup after goto, 700ms captcha window AFTER commit on set page, stagger 400-650.
   * - Keeps probePage protected (never closed by discardAndRecreate).
   * - init() still uses /latest for probe keep-alive — unchanged.
   * Returns { created, cappedPage } where created = number of non-capped pages added before hit,
   * cappedPage = Page that triggered captcha or null if all ok.
   */
  async expandGradually(
    targetCount: number,
    opts?: {
      staggerMinMs?: number
      staggerMaxMs?: number
      captchaWindowMs?: number
      targetSetIds?: string[]
      keepAliveUrl?: string
    },
  ): Promise<{ created: number; cappedPage: Page | null }> {
    if (!this.ctx) {
      this.ctx = this.mgr.getContext()
      if (!this.ctx) {
        try {
          await this.mgr.launch().catch(() => {})
          this.ctx = this.mgr.getContext()
        } catch {}
      }
      if (!this.ctx) throw new Error('BrowserPool: context not initialized — call init() first')
    }
    const count = Math.max(0, Math.floor(targetCount) || 0)
    if (count === 0) return { created: 0, cappedPage: null }
    // Guard: count >0 but targetSetIds empty after filter — still create pages via keepAliveUrl fallback, don't early return without pages
    // If caller passed empty targetSetIds intentionally, we correctly fallback to keepAliveUrl per each iteration (not zero pages)
    const staggerMin = opts?.staggerMinMs ?? 400
    const staggerMax = opts?.staggerMaxMs ?? 650
    const windowMs = opts?.captchaWindowMs ?? 700

    // Resolve target set ids: filter numeric, trim
    const rawIds = opts?.targetSetIds
    const targetIds: string[] =
      Array.isArray(rawIds) && rawIds.length > 0
        ? rawIds.map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s))
        : []

    const effectiveKeepAlive = opts?.keepAliveUrl ?? this.keepAliveUrl

    const randStagger = (): number => {
      const lo = Math.min(staggerMin, staggerMax)
      const hi = Math.max(staggerMin, staggerMax)
      return Math.floor(Math.random() * (hi - lo + 1)) + lo
    }
    const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

    let created = 0
    for (let i = 0; i < count; i++) {
      // Create page WITHOUT holding on about:blank — create raw page, immediately navigate to target URL
      // so blank visibility is <100ms. Human warmup is deferred until after navigation (on loaded content).
      let p: Page
      try {
        // Direct ctx.newPage avoids createSinglePage's warmup-on-blank delay
        p = await this.ctx.newPage()
      } catch {
        p = await this.ctx.newPage()
      }
      // push to free immediately — even if capped, caller can decide to discard
      this.free.push(p)

      // Determine navigation target: if targetIds provided, use it; else fallback to keepAliveUrl
      // Directly navigate to học phần URL so CF captcha detection happens on actual set page (not /latest).
      // Even though pool free is LIFO (pop) and worker queue is FIFO (shift), we keep forward mapping
      // for simplicity and deterministic capped index. Vocab fast-path (skip goto if already at target)
      // will still save double navigation when worker happens to acquire the matching page; otherwise
      // worker will goto correct set (still only one extra navigation, but captcha already detected on set).
      let urlToGoto: string
      if (targetIds.length > 0) {
        if (i < targetIds.length) {
          const sid = targetIds[i]!
          if (/^\d+$/.test(sid)) urlToGoto = `https://quizlet.com/${sid}/`
          else urlToGoto = effectiveKeepAlive
        } else {
          // more count than targetIds (should not happen) — fallback
          urlToGoto = effectiveKeepAlive
        }
      } else {
        urlToGoto = effectiveKeepAlive
      }

      // Immediate navigation to real URL before any captcha window / stagger — lightweight commit, not full load
      // Opportunistic: waitUntil:'commit' timeout 8000, don't block on challenge widget — keep blank <~100ms, captcha window 700ms after commit
      // When target is set URL, CF challenge is now detected on actual học phần (per bug report), not /latest.
      try {
        await (p as unknown as { goto: (u: string, o: unknown) => Promise<unknown> })
          .goto(urlToGoto, { waitUntil: 'commit', timeout: 8000 })
          .catch(() => {})
      } catch {}

      // Human warmup after navigation (on loaded quizlet page, not blank) — still dedup 2s
      try {
        await humanWarmup(p as unknown)
      } catch {}

      // captcha window NOW is after load (CF widget injected on quizlet domain), not on blank
      let isCapped = false
      try {
        if (await isCaptchaPage(p as unknown as Page)) isCapped = true
      } catch {
        isCapped = false
      }
      if (!isCapped && windowMs > 0) {
        try {
          await delay(windowMs)
        } catch {}
        try {
          if (await isCaptchaPage(p as unknown as Page)) isCapped = true
        } catch {
          isCapped = false
        }
      }

      if (isCapped) {
        // Do NOT continue expansion — expose which page is capped (now accurately after goto)
        return { created, cappedPage: p }
      }

      created++
      // stagger before next creation (except last) — still gradual to catch burst rate-limit, but shorter
      if (i < count - 1) {
        try {
          await delay(randStagger())
        } catch {}
      }
    }
    return { created, cappedPage: null }
  }

  /**
   * Convenience overload for sets: expandGraduallyForSets(setIds, opts)
   * Equivalent to expandGradually(setIds.length, { targetSetIds: setIds, ...opts })
   */
  async expandGraduallyForSets(
    setIds: string[],
    opts?: { staggerMinMs?: number; staggerMaxMs?: number; captchaWindowMs?: number; keepAliveUrl?: string },
  ): Promise<{ created: number; cappedPage: Page | null }> {
    const ids = Array.isArray(setIds) ? setIds.map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s)) : []
    const count = ids.length
    if (count === 0) return { created: 0, cappedPage: null }
    return this.expandGradually(count, { ...opts, targetSetIds: ids })
  }

  /**
   * Acquire a page: pop from free or wait via polling 50ms until available.
   */
  async acquire(): Promise<Page> {
    while (true) {
      if (this.free.length > 0) {
        const p = this.free.pop()!
        try {
          if ((p as unknown as { isClosed?: () => boolean }).isClosed?.()) continue
        } catch {
          continue
        }
        this.inUse.add(p)
        return p
      }
      await new Promise<void>((r) => setTimeout(r, 50))
    }
  }

  /**
   * Release a page back to free pool.
   */
  release(page: Page): void {
    if (!page) return
    if (this.inUse.has(page)) this.inUse.delete(page)
    if (this.free.includes(page)) return
    try {
      if ((page as unknown as { isClosed?: () => boolean }).isClosed?.()) return
    } catch {
      return
    }
    this.free.push(page)
  }

  /**
   * Discard a bad page and recreate: close page, create new via ctx.newPage(), humanWarmup, add to free.
   * Keep-alive: probePage is never closed — just returned as-is.
   */
  async discardAndRecreate(page: Page): Promise<Page> {
    if (page === this.probePage) {
      if (this.inUse.has(page)) {
        this.inUse.delete(page)
        if (!this.free.includes(page)) this.free.push(page)
      } else if (!this.free.includes(page)) {
        try {
          if (!(page as unknown as { isClosed?: () => boolean }).isClosed?.()) this.free.push(page)
        } catch {}
      }
      return page
    }

    if (this.inUse.has(page)) this.inUse.delete(page)
    const idx = this.free.indexOf(page)
    if (idx !== -1) this.free.splice(idx, 1)

    try {
      if (typeof (page as unknown as { isClosed?: () => boolean }).isClosed === 'function') {
        if (!(page as unknown as { isClosed: () => boolean }).isClosed()) {
          await (page as unknown as { close: () => Promise<void> }).close().catch(() => {})
        }
      } else {
        await (page as unknown as { close: () => Promise<void> }).close().catch(() => {})
      }
    } catch {}

    if (!this.ctx) this.ctx = this.mgr.getContext()
    if (!this.ctx) throw new Error('BrowserPool: no context for discardAndRecreate')

    let next: Page
    try {
      // Prefer ctx.newPage() per spec
      next = await this.ctx.newPage()
    } catch {
      next = await this.ctx.newPage()
    }
    try {
      await humanWarmup(next as unknown)
    } catch {}
    this.free.push(next)
    return next
  }

  /**
   * Close all pooled pages (free + inUse). Does not close manager/context.
   */
  async closeAll(): Promise<void> {
    const all = [...this.free, ...this.inUse]
    this.free = []
    this.inUse.clear()
    for (const p of all) {
      try {
        if ((p as unknown as { isClosed?: () => boolean }).isClosed?.()) continue
        await (p as unknown as { close: () => Promise<void> }).close().catch(() => {})
      } catch {}
    }
    // Re-establish probePage in free if it survived and wasn't closed (keep-alive after closeAll)
    // Spec says probePage stays in free pool but not closed on discard — closeAll minimal closes all,
    // but we keep probe alive if it was not in all (e.g., init only). Minimal: if probe exists and not closed and not in free, push it.
    if (this.probePage) {
      try {
        const closed = (this.probePage as unknown as { isClosed?: () => boolean }).isClosed?.() ?? false
        if (!closed) {
          // If probe was closed by closeAll (it was in all), it is now closed -> don't re-add
          // Only re-add if it wasn't part of closeAll or survived
          const wasInAll = all.includes(this.probePage)
          if (!wasInAll && !this.free.includes(this.probePage)) {
            this.free.push(this.probePage)
          }
        }
      } catch {}
    }
  }

  /**
   * Full teardown: close pooled pages and delegate to manager.close() (closes context).
   */
  async close(): Promise<void> {
    // Clear local tracking first; manager.close will close context/pages anyway
    this.free = []
    this.inUse.clear()
    try {
      await this.mgr.close()
    } catch {}
    this.ctx = null
  }

  // Optional helpers for testing/inspection (not required by spec but useful)
  get freeCount(): number {
    return this.free.length
  }
  get inUseCount(): number {
    return this.inUse.size
  }
  get concurrencyValue(): number {
    return this.concurrency
  }
}
