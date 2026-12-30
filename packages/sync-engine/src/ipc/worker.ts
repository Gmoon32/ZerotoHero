/**
 * @zerotohero/sync-engine — ipc/worker
 * Pure Node, zero Electron. IpcWorker for utilityProcess.fork / child_process.fork.
 *
 * - Listens on BOTH process.on('message') (Node fork) AND process.parentPort.on('message') (Electron)
 * - Parses via protocol.parseIpcMessage / zod
 * - Handles 'init' (launch BrowserManager), 'fetchBatch'/'fetchSets'/'fetchVocab' via single page,
 *   reports progress via parentPort.postMessage or process.send
 * - Single-page fetch with passive challenge detection and bounded manual handoff.
 * - Graceful SIGTERM/SIGINT shutdown (close BrowserManager)
 * Batch operations use one page and pause for manual challenge resolution.
 */

import { BrowserManager } from '../browser/manager.js'
import type { BrowserManagerOptionsInput } from '../browser/manager.js'
import { isCaptchaPage } from '../challenge/detector.js'
import { scrapeSetsViaJumpBackIn } from '../fetcher/sets.js'
import { readCurrentQuizletProfile } from '../profile.js'
import {
  fetchVocabViaPage,
  normalizeCardUrl,
  extractRealTitle,
  cleanTitleCandidate,
  isPlaceholderTitle,
} from '../fetcher/vocab.js'

// Browser globals inside page.evaluate (Node build has no dom lib)
declare const window: any
declare const document: any
import type { Page } from 'playwright'
import {
  createIpcMessage,
  parseIpcMessage,
  onIpcMessage,
  sendIpcMessage,
  isUtilityProcess,
  type IpcMessage,
  type InitPayload,
  type FetchBatchPayload,
  type ProgressPayload,
  type ResultPayload,
  type ErrorPayload,
} from './protocol.js'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface WorkerOptions {
  onMessage?: (msg: IpcMessage) => void
  onError?: (err: Error) => void
  // allow injection for testing
  browserManagerFactory?: (opts: BrowserManagerOptionsInput) => BrowserManager
}

type ParentPortLike = {
  on: (e: string, h: (...a: unknown[]) => void) => void
  off?: (e: string, h: (...a: unknown[]) => void) => void
  postMessage: (m: unknown) => void
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getParentPort(): ParentPortLike | null {
  try {
    const pp = (process as unknown as { parentPort?: ParentPortLike }).parentPort
    if (pp && typeof pp.postMessage === 'function' && typeof pp.on === 'function') return pp
  } catch {}
  return null
}

function canSend(): boolean {
  try {
    if (getParentPort()) return true
    return typeof (process as unknown as { send?: unknown }).send === 'function'
  } catch {
    return false
  }
}

function delayMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** Read the real title attached by fetchVocabViaPage (on the array or on { terms }). */
function readAttachedTitle(fetched: unknown): string {
  try {
    if (!fetched || typeof fetched !== 'object') return ''
    const rec = fetched as Record<string, unknown>
    const data = rec['data'] as Record<string, unknown> | undefined
    const candidates: unknown[] = [
      rec['title'],
      rec['__title'],
      data?.['title'],
      data?.['__title'],
    ]
    const terms = rec['terms'] ?? data?.['terms']
    if (Array.isArray(terms)) {
      const termsRec = terms as unknown as Record<string, unknown>
      candidates.push(termsRec['title'], termsRec['__title'])
    } else if (terms && typeof terms === 'object') {
      const termsRec = terms as Record<string, unknown>
      candidates.push(termsRec['title'], termsRec['__title'])
    }
    for (const candidate of candidates) {
      const cleaned = cleanTitleCandidate(candidate)
      if (cleaned && !isPlaceholderTitle(cleaned)) return cleaned
    }
  } catch {}
  return ''
}

/** Clean + validate a title candidate; returns '' for placeholders. */
function usableTitle(candidate: unknown, sid: string): string {
  const cleaned = cleanTitleCandidate(candidate)
  if (!cleaned || isPlaceholderTitle(cleaned, sid)) return ''
  return cleaned
}

// ---------------------------------------------------------------------------
// IpcWorker
// ---------------------------------------------------------------------------

export class IpcWorker {
  private readonly opts: WorkerOptions
  private browserManager: BrowserManager | null = null
  private browserOpts: BrowserManagerOptionsInput | null = null
  private started = false
  private shuttingDown = false
  private operationActive = false
  private disposeIpc: (() => void) | null = null
  private sigtermHandler: (() => void) | null = null
  private sigintHandler: (() => void) | null = null
  private disconnectHandler: (() => void) | null = null

  constructor(opts: WorkerOptions = {}) {
    this.opts = opts
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  start(): void {
    if (this.started) return
    this.started = true

    // IPC listeners via protocol helper (covers both transports)
    this.disposeIpc = onIpcMessage((msg) => {
      void this.handleMessage(msg)
    })

    // Hook SIGTERM / SIGINT for graceful shutdown
    const onSig = (_sig: string) => {
      void this.shutdown(`signal ${_sig}`)
    }
    const term = (): void => { void onSig('SIGTERM') }
    const intr = (): void => { void onSig('SIGINT') }
    this.sigtermHandler = term
    this.sigintHandler = intr
    try {
      process.on('SIGTERM', term)
    } catch {}
    try {
      process.on('SIGINT', intr)
    } catch {}

    const onDisconnect = (): void => {
      void this.shutdown('disconnect')
    }
    this.disconnectHandler = onDisconnect
    try {
      process.on('disconnect', onDisconnect)
    } catch {}

    // Notify parent we are ready (optional — parent may wait for ping)
    try {
      this.send(createIpcMessage('progress', { step: 0, total: 0, message: 'worker ready' } as unknown as ProgressPayload))
    } catch {}
  }

  stop(): void {
    this.started = false
    try {
      this.disposeIpc?.()
    } catch {}
    this.disposeIpc = null
    try {
      if (this.sigtermHandler) process.off('SIGTERM', this.sigtermHandler as never)
    } catch {}
    try {
      if (this.sigintHandler) process.off('SIGINT', this.sigintHandler as never)
    } catch {}
    try {
      if (this.disconnectHandler) process.off('disconnect', this.disconnectHandler as never)
    } catch {}
    this.sigtermHandler = null
    this.sigintHandler = null
    this.disconnectHandler = null
  }

  async shutdown(reason = 'shutdown'): Promise<void> {
    if (this.shuttingDown) return
    this.shuttingDown = true
    try {
      // eslint-disable-next-line no-console
      console.warn(`[worker] shutdown reason=${reason}`)
    } catch {}
    try {
      if (this.browserManager) {
        await this.browserManager.close().catch(() => {})
      }
    } catch {}
    this.browserManager = null
    this.stop()
    // Don't force exit if we're being tested (no parent transport)
    const hasParent = canSend()
    if (!hasParent) {
      this.shuttingDown = false
      return
    }
    // Give parent a moment to receive final messages, then exit if still in child mode
    try {
      await delayMs(200)
    } catch {}
    if (isUtilityProcess()) {
      try {
        process.exit(0)
      } catch {}
    } else {
      this.shuttingDown = false
    }
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  send(msg: IpcMessage): void {
    try {
      this.opts.onMessage?.(msg)
    } catch {}
    try {
      sendIpcMessage(msg)
    } catch (e) {
      try {
        this.opts.onError?.(e as Error)
      } catch {}
    }
  }

  private sendProgress(payload: ProgressPayload, correlationId?: string): void {
    this.send(createIpcMessage('progress', payload, correlationId))
  }

  private sendResult(payload: ResultPayload, correlationId?: string): void {
    this.send(createIpcMessage('result', payload, correlationId))
  }

  private sendError(code: string, message: string, correlationId?: string, details?: unknown): void {
    const payload: ErrorPayload = { code, message, ...(details !== undefined ? { details } : {}) }
    this.send(createIpcMessage('error', payload, correlationId))
  }

  private sendDone(payload: unknown = {}, correlationId?: string): void {
    this.send(createIpcMessage('done', payload, correlationId))
  }

  // -------------------------------------------------------------------------
  // Message handling
  // -------------------------------------------------------------------------

  private async handleMessage(raw: IpcMessage): Promise<void> {
    // parseIpcMessage already normalised, but handleMessage may be called with already-parsed msg
    const msg: IpcMessage = (raw && typeof raw === 'object' && 'type' in raw ? raw : parseIpcMessage(raw)) as IpcMessage
    if (!msg || !msg.type) return
    try {
      this.opts.onMessage?.(msg)
    } catch {}

    const correlationId = msg.id

    const exclusive = ['init', 'fetchBatch', 'fetchSets', 'fetchVocab'].includes(msg.type)
    if (exclusive && this.operationActive) {
      this.sendError('BUSY', 'Another browser operation is active', correlationId)
      return
    }
    if (exclusive) this.operationActive = true
    try {
      switch (msg.type) {
        case 'init':
          await this.handleInit((msg.payload ?? {}) as InitPayload, correlationId)
          break
        case 'fetchBatch':
          await this.handleFetchBatch((msg.payload ?? {}) as FetchBatchPayload, correlationId)
          break
        case 'fetchSets':
          await this.handleFetchSets((msg.payload ?? {}) as unknown as FetchBatchPayload, correlationId)
          break
        case 'fetchVocab':
          await this.handleFetchVocab((msg.payload ?? {}) as unknown as { setId?: string; setIds?: string[] }, correlationId)
          break
        case 'cancel':
          this.sendResult({ ok: true, cancelled: true }, correlationId)
          await this.shutdown('cancel')
          break
        case 'ping':
          this.send(createIpcMessage('result', { data: 'pong', echo: msg.payload }, correlationId))
          this.sendDone({ pong: true }, correlationId)
          break
        case 'progress':
        case 'result':
        case 'challenge':
        case 'done':
          // These are typically parent->child acks or no-ops; just log
          break
        case 'error':
          try {
            // eslint-disable-nextLine no-console
            console.warn('[worker] received error from parent', msg.payload)
          } catch {}
          break
        default:
          this.sendError('UNKNOWN_TYPE', `Unknown message type: ${String((msg as unknown as {type: unknown}).type)}`, correlationId)
          break
      }
    } catch (e) {
      const err = e as Error
      const code = (err as unknown as { code?: string }).code ?? 'WORKER_ERROR'
      this.sendError(code, err.message ?? String(e), correlationId, (err as unknown as { stack?: string }).stack)
      try { this.opts.onError?.(err) } catch {}
    } finally {
      if (exclusive) this.operationActive = false
    }
  }

  private async handleInit(payload: InitPayload, correlationId?: string): Promise<void> {
    // If already launched, close previous first
    if (this.browserManager) {
      try { await this.browserManager.close() } catch {}
      this.browserManager = null
    }

    const input: BrowserManagerOptionsInput = {
      userDataDir: typeof payload.userDataDir === 'string' ? payload.userDataDir : undefined,
      headless: payload.headless === true,
      human: true, // Preserve the working headed preset; only change browser visibility.
      proxy: typeof payload.proxy === 'string' ? payload.proxy : undefined,
      locale: typeof payload.locale === 'string' ? payload.locale : 'vi-VN',
      ...(typeof payload.challengeTimeoutMs === 'number' ? { challengeTimeoutMs: payload.challengeTimeoutMs } : {}),
      ...(typeof payload.executablePath === 'string' ? { executablePath: payload.executablePath } : {}),
    }
    this.browserOpts = input

    const factory = this.opts.browserManagerFactory
    const mgr = factory ? factory(input) : new BrowserManager(input)
    this.browserManager = mgr

    try {
      await mgr.launch()
      try {
        const page = await mgr.getPage() as unknown as { goto: (u: string, o: unknown) => Promise<unknown> }
        await page.goto('https://quizlet.com/latest', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {})
      } catch {}
      const user = await readCurrentQuizletProfile(await mgr.getPage())
      this.sendResult({ data: { ok: true, userDataDir: input.userDataDir, headless: input.headless }, user }, correlationId)
    } catch (e) {
      const msg = (e as Error).message ?? String(e)
      this.sendError('INIT_FAILED', `BrowserManager launch failed: ${msg}`, correlationId, (e as Error).stack)
      throw e
    }
  }

  private ensureManager(): BrowserManager {
    if (!this.browserManager) {
      // Auto-create headed manager as fallback so browser still launches even if init not called or failed
      const fallbackInput: BrowserManagerOptionsInput = this.browserOpts ?? { headless: false, locale: 'vi-VN' }
      const fb = this.opts.browserManagerFactory ? this.opts.browserManagerFactory(fallbackInput) : new BrowserManager(fallbackInput)
      this.browserManager = fb
      this.browserOpts = fallbackInput
    }
    return this.browserManager!
  }

  private async ensurePage(): Promise<Page> {
    const mgr = this.ensureManager()
    // If context not running, launch first (headed) — ensures browser window visible before any gating
    try {
      if (!mgr.isRunning()) {
        await mgr.launch().catch(() => {})
        try {
          const pg = await mgr.getPage() as unknown as { goto: (u: string, o: unknown) => Promise<unknown> }
          await pg.goto('https://quizlet.com/latest', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {})
        } catch {}
      }
    } catch {}
    const page = (await mgr.getPage()) as unknown as Page
    return page
  }

  private async ensureLaunchedHeaded(): Promise<BrowserManager> {
    const mgr = this.ensureManager()
    if (!mgr.isRunning()) {
      try { await mgr.launch() } catch (e) {
        try { console.warn('[worker] ensureLaunchedHeaded launch failed', (e as Error).message) } catch {}
      }
      try {
        const pg = await mgr.getPage() as unknown as { goto: (u: string, o: unknown) => Promise<unknown> }
        await pg.goto('https://quizlet.com/latest', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {})
      } catch {}
    }
    return mgr
  }

  private async handleFetchBatch(payload: FetchBatchPayload, correlationId?: string): Promise<void> {
    if (this.shuttingDown) {
      this.sendError('CANCELLED', 'cancelled before start', correlationId)
      return
    }
    // Ensure browser is launched headed BEFORE any gated/gradual logic — keep visible even if later fetch fails
    let mgr: BrowserManager
    try {
      mgr = await this.ensureLaunchedHeaded()
    } catch (e) {
      // Fallback to ensureManager but still try to continue — send error but keep browser
      try { mgr = this.ensureManager() } catch {
        const msg = (e as Error)?.message ?? String(e)
        this.sendError('INIT_FAILED', `BrowserManager not available before fetchBatch: ${msg}`, correlationId)
        throw e as Error
      }
    }

    const filteredSetIds = [...new Set((payload.setIds ?? []).map(String).map(s => s.trim()).filter(s => /^\d+$/.test(s)))]
    if (!filteredSetIds.length) throw new Error('fetchBatch requires numeric setIds')

    // Build titles map from payload.titles and payload.sets (backward compat: setIds-only still works)
    const titlesMap = new Map<string, string>()
    try {
      const maybeTitles = (payload as unknown as { titles?: Record<string, string> }).titles
      if (maybeTitles && typeof maybeTitles === 'object') {
        for (const [k, v] of Object.entries(maybeTitles)) {
          const id = String(k).trim()
          const title = usableTitle(v, id)
          if (title) titlesMap.set(id, title)
        }
      }
    } catch {}
    try {
      const maybeSets = (payload as unknown as { sets?: Array<{ id: string; title: string }> }).sets
      if (Array.isArray(maybeSets)) {
        for (const s of maybeSets) {
          if (!s || typeof s.id !== 'string') continue
          const id = String(s.id).trim()
          const title = usableTitle(s.title, id)
          if (title) titlesMap.set(id, title)
        }
      }
    } catch {}

    const getTitle = (sid: string): string => titlesMap.get(sid) || `Bộ ${sid}`
    // Prefer the title discovered on the fetched page; otherwise use a usable preview.
    const resolveTitle = (sid: string, attached?: string): string => {
      const real = usableTitle(attached, sid)
      if (real) {
        titlesMap.set(sid, real)
        return real
      }
      return usableTitle(titlesMap.get(sid), sid) || getTitle(sid)
    }

    // Resolve challenge timeout: payload.challengeTimeoutMs ?? browserOpts.challengeTimeoutMs ?? 120_000
    let challengeTimeoutMs: number = 120_000
    try {
      const rawCt = (payload as unknown as { challengeTimeoutMs?: unknown }).challengeTimeoutMs
      if (typeof rawCt === 'number' && Number.isFinite(rawCt) && rawCt > 0) challengeTimeoutMs = Math.floor(rawCt)
      else if (this.browserOpts && typeof this.browserOpts.challengeTimeoutMs === 'number' && Number.isFinite(this.browserOpts.challengeTimeoutMs)) {
        challengeTimeoutMs = Math.floor(this.browserOpts.challengeTimeoutMs)
      }
    } catch {}

    const page = await this.ensurePage()
    const results: Array<{ id: string; title: string; terms: Array<{ term: string; definition: string }>; status: string; error?: string; errorCode?: string }> = []
    for (const sid of filteredSetIds) {
      if (this.shuttingDown) throw Object.assign(new Error('Sync cancelled'), { code: 'CANCELLED' })
      this.sendProgress({ step: results.length, total: filteredSetIds.length, currentId: sid, message: `fetch ${sid}` }, correlationId)
      try {
        const terms = await fetchVocabViaPage(page, sid, undefined, { challengeTimeoutMs })
        results.push({ id: sid, title: resolveTitle(sid, readAttachedTitle(terms)), terms, status: 'ready' })
      } catch (e) {
        const err = e as Error & { code?: string }
        results.push({ id: sid, title: resolveTitle(sid), terms: [], status: 'error', error: err.message, errorCode: err.code })
        // Do not navigate away from an unsolved challenge or continue a rate-limited batch.
        if (['HEADLESS_CHALLENGE', 'RATE_LIMITED', 'CAPTCHA_GATE_TIMEOUT'].includes(err.code ?? '') || /cancelled|page closed/i.test(err.message)) {
          for (const pending of filteredSetIds.slice(results.length)) {
            results.push({ id: pending, title: resolveTitle(pending), terms: [], status: 'error', error: `Paused: ${err.message}` })
          }
          break
        }
      }
      this.sendProgress({ step: results.length, total: filteredSetIds.length, currentId: sid }, correlationId)
      if (results.length < filteredSetIds.length) await delayMs(1500)
    }
    this.sendResult({ data: { results, count: results.length }, results, user: await readCurrentQuizletProfile(page) }, correlationId)
    this.sendDone({ count: results.length }, correlationId)
  }

  private async handleFetchSets(_payload: unknown, correlationId?: string): Promise<void> {
    if (this.shuttingDown) {
      this.sendError('CANCELLED', 'cancelled before start', correlationId)
      return
    }
    this.ensureManager()
    const page = await this.ensurePage()

    try {
      // Perf: if page already at /latest after init, skip duplicate goto inside scraper (saves 2s + 1500ms+warmup)
      let skipGoto = false
      try {
        const u: string = typeof (page as unknown as { url?: () => string }).url === 'function' ? (page as unknown as { url: () => string }).url() : ''
        if (u && u.includes('/latest')) skipGoto = true
      } catch {}
      const sets = await scrapeSetsViaJumpBackIn(page as unknown as Page, { skipGoto })
      this.sendResult({ data: sets, sets, user: await readCurrentQuizletProfile(page) } as unknown as ResultPayload, correlationId)
      this.sendDone({ count: Array.isArray(sets) ? sets.length : 0 }, correlationId)
    } catch (e) {
      this.sendError((e as { code?: string }).code ?? 'FETCH_SETS_FAILED', (e as Error).message ?? String(e), correlationId)
    }
  }

  private async handleFetchVocab(
    payload: { setId?: string; setIds?: string[]; title?: string; titles?: Record<string, string> },
    correlationId?: string,
  ): Promise<void> {
    if (this.shuttingDown) {
      this.sendError('CANCELLED', 'cancelled before start', correlationId)
      return
    }
    this.ensureManager()
    const page = await this.ensurePage()
    const sid = typeof payload.setId === 'string' ? payload.setId.trim() : (Array.isArray(payload.setIds) && payload.setIds[0] ? String(payload.setIds[0]).trim() : '')
    if (!sid || !/^\d+$/.test(sid)) {
      this.sendError('INVALID_PAYLOAD', 'fetchVocab requires setId: string (numeric)', correlationId)
      return
    }

    // Resolve challenge timeout: payload.challengeTimeoutMs ?? browserOpts.challengeTimeoutMs ?? 120_000
    let challengeTimeoutMs: number = 120_000
    try {
      const rawCt = (payload as unknown as { challengeTimeoutMs?: unknown }).challengeTimeoutMs
      if (typeof rawCt === 'number' && Number.isFinite(rawCt) && rawCt > 0) challengeTimeoutMs = Math.floor(rawCt)
      else if (this.browserOpts && typeof this.browserOpts.challengeTimeoutMs === 'number' && Number.isFinite(this.browserOpts.challengeTimeoutMs) && this.browserOpts.challengeTimeoutMs > 0) {
        challengeTimeoutMs = Math.floor(this.browserOpts.challengeTimeoutMs)
      }
    } catch {}

    // Resolve a usable payload title; placeholder values are ignored so the page can supply the real one.
    let resolvedTitle = ''
    try {
      resolvedTitle = usableTitle((payload as unknown as { title?: string }).title, sid)
      if (!resolvedTitle) {
        const maybeTitles = (payload as unknown as { titles?: Record<string, string> }).titles
        if (maybeTitles && typeof maybeTitles === 'object') resolvedTitle = usableTitle(maybeTitles[sid], sid)
      }
      if (!resolvedTitle) {
        const maybeSets = (payload as unknown as { sets?: Array<{ id: string; title: string }> }).sets
        if (Array.isArray(maybeSets)) {
          const hit = maybeSets.find((s) => String(s.id) === sid)
          resolvedTitle = usableTitle(hit?.title, sid)
        }
      }
    } catch {}

    try {
      const cardUrl = normalizeCardUrl(sid)
      try { console.log(`[worker:fetchVocab] ${sid} -> ${cardUrl}`) } catch {}
      const terms = await fetchVocabViaPage(page as unknown as Page, sid, undefined, { challengeTimeoutMs })
      // Prefer the title attached by fetchVocabViaPage, then re-read the page (window.Quizlet included).
      const attachedTitle = readAttachedTitle(terms)
      if (attachedTitle) {
        resolvedTitle = attachedTitle
      } else {
        try {
          const isCaptchaForTitle = (await isCaptchaPage(page as unknown as Page).catch(() => false)) as boolean
          if (!isCaptchaForTitle) {
            const real = usableTitle(await extractRealTitle(page as unknown as Page, sid), sid)
            if (real) resolvedTitle = real
          }
        } catch {}
      }
      // Only fall back to a placeholder when no real title could be discovered.
      if (!resolvedTitle) resolvedTitle = `Bộ ${sid}`
      const res = { status: 'ready' as const, data: { title: resolvedTitle, terms, url: cardUrl }, terms }
      this.sendResult({ data: res, user: await readCurrentQuizletProfile(page) } as unknown as ResultPayload, correlationId)
      this.sendDone({ id: sid, status: res.status }, correlationId)
    } catch (e) {
      const err = e as Error & { code?: string }
      const code = err.code ?? 'FETCH_VOCAB_FAILED'
      const known = new Set(['CAPTCHA_GATE_TIMEOUT', 'CAPTCHA_GATE_FAILED', 'CAPTCHA_EXPAND_BLOCKED', 'FETCH_TIMEOUT'])
      const sendCode = known.has(String(code)) ? String(code) : 'FETCH_VOCAB_FAILED'
      this.sendError(sendCode, err.message ?? String(e), correlationId)
    }
  }
}

export function createWorker(opts?: WorkerOptions): IpcWorker {
  return new IpcWorker(opts)
}

/**
 * Entrypoint for utilityProcess / child fork.
 * Hooks process if running as child (process.send exists or ELECTRON_RUN_AS_NODE or electron version).
 * Returns the started worker, or null if not in child mode.
 */
export function startWorker(opts?: WorkerOptions): IpcWorker | null {
  // Only start if we are in a child/utilityProcess context OR caller explicitly wants it
  const shouldStart = (() => {
    try {
      if (typeof process === 'undefined') return false
      if (process.env['ELECTRON_RUN_AS_NODE']) return true
      if (typeof (process as unknown as { send?: unknown }).send === 'function') return true
      if (!!(process as unknown as { versions?: { electron?: string } }).versions?.electron) return true
      const pp = (process as unknown as { parentPort?: unknown }).parentPort
      if (pp && typeof (pp as { postMessage?: unknown }).postMessage === 'function') return true
    } catch {}
    return false
  })()

  // Even if not detected as child, allow explicit start when caller forces via opts or env FORCE_WORKER
  const force = typeof process !== 'undefined' && process.env['FORCE_SYNC_WORKER'] === '1'
  if (!shouldStart && !force && !opts) {
    // create but don't auto-start if not in worker mode — caller must decide
    // For safety, we still create a worker that can be started manually, but startWorker as entrypoint will no-op
    // To satisfy spec "Export startWorker() entrypoint that hooks process if isMain" — we start anyway when isMain
    // Check isMain heuristic: if worker.ts itself is the entry file
    const isMain = typeof process !== 'undefined' && typeof process.argv?.[1] === 'string' && (process.argv[1].endsWith('worker.js') || process.argv[1].endsWith('worker.ts'))
    if (!isMain) return null
  }

  const worker = new IpcWorker(opts)
  worker.start()

  // Ensure we stay alive until parent disconnects / SIGTERM
  // In child mode, keep process alive via interval ref (not needed if listeners present, but ensure)
  if (shouldStart || force) {
    try {
      // If process has no other handlers keeping it alive, this interval will — unref to allow exit on shutdown
      const iv = setInterval(() => {}, 1 << 30)
      ;(iv as unknown as { unref: () => void }).unref?.()
    } catch {}
  }

  return worker
}

// Auto-start when this file is run directly as forked child (utilityProcess.fork)
// Mirrors CLI behaviour: when executed via node dist/ipc/worker.js as child, hook immediately.
const isMainWorker =
  typeof process !== 'undefined' &&
  typeof process.argv?.[1] === 'string' &&
  (process.argv[1].endsWith('worker.js') || process.argv[1].endsWith('worker.ts'))

if (isMainWorker && isUtilityProcess()) {
  try {
    startWorker()
  } catch {}
}

// Keep legacy guard: if forked via child_process.fork without isUtilityProcess flag, still hook on process.send
if (typeof process !== 'undefined' && typeof (process as unknown as { send?: unknown }).send === 'function') {
  try {
    // Child mode: keep alive until parent disconnects — mirror placeholder logic
    process.on('disconnect', () => {
      try { process.exit(0) } catch {}
    })
  } catch {}
  // Auto-start if not already started and this file is entry
  if (isMainWorker) {
    try { startWorker() } catch {}
  }
}
