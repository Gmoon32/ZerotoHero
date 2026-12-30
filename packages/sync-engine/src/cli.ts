#!/usr/bin/env node
/**
 * @zerotohero/sync-engine — cli
 * Pure Node, zero Electron.
 * - CLI for `node dist/cli.js --set-ids 123,456 --user-data-dir <path> --headless --mode hardcore --out file.json`
 * - Thin wrapper for scripts/fetch-hoc-phan.ts manual testing (same BrowserManager + humanized fetcher logic)
 * - When run as utilityProcess (env ELECTRON_RUN_AS_NODE or process.send exists), just startWorker()
 * - Export main(argv) for testing (injectable argv, no process.exit inside main)
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import { VERSION } from './index.js'
import { BrowserManager } from './browser/manager.js'
import { BrowserPool } from './browser/pool.js'
import { scrapeSetsViaJumpBackIn } from './fetcher/sets.js'
import { fetchVocabViaPage } from './fetcher/vocab.js'
import { startWorker } from './ipc/worker.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isUtilityProcessChild(): boolean {
  try {
    if (typeof process === 'undefined') return false
    if (process.env['ELECTRON_RUN_AS_NODE']) return true
    if (typeof (process as unknown as { send?: unknown }).send === 'function') return true
    if (!!(process as unknown as { versions?: { electron?: string } }).versions?.electron) return true
    const pp = (process as unknown as { parentPort?: unknown }).parentPort
    if (pp && typeof (pp as { postMessage?: unknown }).postMessage === 'function') return true
  } catch {}
  return false
}

export interface CliArgs {
  help: boolean
  version: boolean
  setIds?: string[]
  userDataDir?: string
  headless: boolean
  mode: 'hardcore' | 'normal'
  out?: string
  // extra: allow passing proxy/locale if needed
  proxy?: string
  locale?: string
  concurrency: number
}

export function parseArgs(argv: string[]): CliArgs {
  let help = false
  let version = false
  let setIds: string[] | undefined
  let userDataDir: string | undefined
  let headless = false
  let mode: 'hardcore' | 'normal' = 'hardcore'
  let out: string | undefined
  let proxy: string | undefined
  let locale: string | undefined
  let concurrency = 1

  const args = [...argv]

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!

    if (a === '--help' || a === '-h') {
      help = true
    } else if (a === '--version' || a === '-v') {
      version = true
    } else if (a === '--headless') {
      headless = true
    } else if (a === '--headed') {
      headless = false
    } else if (a.startsWith('--set-ids=')) {
      const raw = a.slice('--set-ids='.length).trim()
      if (raw.length > 0) setIds = raw.split(',').map((s) => s.trim()).filter(Boolean)
      else setIds = []
    } else if (a === '--set-ids') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) {
        i++
        setIds = nxt.split(',').map((s) => s.trim()).filter(Boolean)
      } else {
        setIds = []
      }
    } else if (a.startsWith('--user-data-dir=')) {
      userDataDir = a.slice('--user-data-dir='.length).trim() || undefined
    } else if (a === '--user-data-dir') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) {
        i++
        userDataDir = nxt.trim() || undefined
      }
    } else if (a.startsWith('--profile=')) {
      // alias for userDataDir (compat with fetch-hoc-phan --profile)
      const v = a.slice('--profile='.length).trim()
      if (v) userDataDir = v
    } else if (a === '--profile') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) { i++; userDataDir = nxt.trim() || userDataDir }
    } else if (a.startsWith('--mode=')) {
      const v = a.slice('--mode='.length).trim().toLowerCase()
      if (v === 'normal' || v === 'hardcore') mode = v
    } else if (a === '--mode') {
      const nxt = args[i + 1]
      if (nxt !== undefined) {
        const v = nxt.trim().toLowerCase()
        if (v === 'normal' || v === 'hardcore') { mode = v as typeof mode; i++ }
      }
    } else if (a.startsWith('--out=')) {
      out = a.slice('--out='.length).trim() || undefined
    } else if (a === '--out') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) { i++; out = nxt.trim() || undefined }
    } else if (a.startsWith('--proxy=')) {
      proxy = a.slice('--proxy='.length).trim() || undefined
    } else if (a === '--proxy') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) { i++; proxy = nxt.trim() || undefined }
    } else if (a.startsWith('--locale=')) {
      locale = a.slice('--locale='.length).trim() || undefined
    } else if (a === '--locale') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) { i++; locale = nxt.trim() || undefined }
    } else if (a.startsWith('--concurrency=')) {
      const raw = a.slice('--concurrency='.length).trim()
      const n = parseInt(raw, 10)
      if (Number.isFinite(n)) concurrency = Math.max(1, Math.min(12, Math.floor(n)))
    } else if (a === '--concurrency') {
      const nxt = args[i + 1]
      if (nxt !== undefined && !nxt.startsWith('--')) {
        i++
        const n = parseInt(nxt.trim(), 10)
        if (Number.isFinite(n)) concurrency = Math.max(1, Math.min(12, Math.floor(n)))
      }
    } else if (a === '--allow-nav') {
      // no-op, kept for compat with fetch-hoc-phan
    }
  }

  return { help, version, ...(setIds ? { setIds } : {}), ...(userDataDir ? { userDataDir } : {}), headless, mode, concurrency, ...(out ? { out } : {}), ...(proxy ? { proxy } : {}), ...(locale ? { locale } : {}) }
}

function printHelp(): void {
  // eslint-disable-next-line no-console
  console.log(`@zerotohero/sync-engine v${VERSION}`)
  // eslint-disable-next-line no-console
  console.log('Pure Node sync engine — Quizlet fetch via Playwright + stealth. Zero Electron.')
  // eslint-disable-next-line no-console
  console.log('')
  // eslint-disable-next-line no-console
  console.log('Usage:')
  // eslint-disable-next-line no-console
  console.log('  sync-engine [options]')
  // eslint-disable-next-line no-console
  console.log('  node dist/cli.js --set-ids 123,456 [--user-data-dir <path>] [--headless] [--mode hardcore|normal] [--out <file>]')
  // eslint-disable-next-line no-console
  console.log('')
  // eslint-disable-next-line no-console
  console.log('Options:')
  // eslint-disable-next-line no-console
  console.log('  -h, --help                 Show help')
  // eslint-disable-next-line no-console
  console.log('  -v, --version              Show version')
  // eslint-disable-next-line no-console
  console.log('      --set-ids <csv>        Comma-separated Quizlet set IDs (e.g. 123,456)')
  // eslint-disable-next-line no-console
  console.log('      --user-data-dir <path> Playwright persistent context dir (default: tmp/desktop-real-chrome)')
  // eslint-disable-next-line no-console
  console.log('      --headless             Run headless (default: headed for manual CF solve)')
  // eslint-disable-next-line no-console
  console.log('      --mode <hardcore|normal> Throttle mode (default: hardcore)')
  // eslint-disable-next-line no-console
  console.log('      --out <file>           Write JSON result to file (default: stdout)')
  // eslint-disable-next-line no-console
  console.log('      --proxy <url>          Optional proxy server')
  // eslint-disable-next-line no-console
  console.log('      --locale <locale>      Browser locale (default: vi-VN)')
  // eslint-disable-next-line no-console
  console.log('      --concurrency <n>      Parallel fetch concurrency 1..12 (effective: 1, manual verification uses one tab)')
  // eslint-disable-next-line no-console
  console.log('')
  // eslint-disable-next-line no-console
  console.log('IPC mode:')
  // eslint-disable-next-line no-console
  console.log('  When run as Electron utilityProcess or Node child fork (ELECTRON_RUN_AS_NODE or process.send exists),')
  // eslint-disable-next-line no-console
  console.log('  the CLI automatically starts as an IPC worker (no fetch, just message handling).')
  // eslint-disable-next-line no-console
  console.log('  Parent should send IpcMessage via process.send / parentPort.postMessage.')
  // eslint-disable-next-line no-console
  console.log('')
  // eslint-disable-next-line no-console
  console.log('Examples:')
  // eslint-disable-next-line no-console
  console.log('  node dist/cli.js --set-ids 123456 --headless --mode hardcore')
  // eslint-disable-next-line no-console
  console.log('  node dist/cli.js --set-ids 123,456 --user-data-dir ./tmp-chrome --out result.json')
}

async function runFetchDirect(opts: CliArgs): Promise<void> {
  const setIdsArg = (opts.setIds ?? []).map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s))
  const mode = opts.mode ?? 'hardcore'
  const headless = false
  const userDataDir = opts.userDataDir
  let concurrency = typeof opts.concurrency === 'number' ? Math.floor(opts.concurrency) : 6
  if (!Number.isFinite(concurrency)) concurrency = 6
  concurrency = 1 // Single tab: never fetch elsewhere while manual verification is active.

  // eslint-disable-next-line no-console
  console.log(`[cli] v${VERSION} fetching ${setIdsArg.length ? setIdsArg.length + ' sets (filtered)' : 'all via scrape'} mode=${mode} headless=${headless} concurrency=${concurrency} ${userDataDir ? `userDataDir=${userDataDir}` : '(auto real-chrome)'}`)

  const mgr = new BrowserManager({
    ...(userDataDir ? { userDataDir } : {}),
    headless,
    ...(opts.proxy ? { proxy: opts.proxy } : {}),
    ...(opts.locale ? { locale: opts.locale } : {}),
    challengeTimeoutMs: 180_000,
  } as unknown as import('./browser/manager.js').BrowserManagerOptionsInput)

  // Graceful shutdown on SIGINT/SIGTERM during fetch
  let shuttingDown = false
  const onSig = async (): Promise<void> => {
    if (shuttingDown) return
    shuttingDown = true
    // eslint-disable-next-line no-console
    console.warn('[cli] received signal — closing browser...')
    try { await mgr.close() } catch {}
    process.exit(1)
  }
  try { process.once('SIGINT', () => { void onSig() }) } catch {}
  try { process.once('SIGTERM', () => { void onSig() }) } catch {}

  await mgr.launch()
  const page = (await mgr.getPage()) as unknown as {
    goto: (u: string, o: unknown) => Promise<unknown>
    url: () => string
    waitForTimeout?: (ms: number) => Promise<unknown>
  }

  try {
    await page.goto('https://quizlet.com/latest', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {})
  } catch {}

  // Scrape sets via Jump back in — single page, humanized
  let scraped: Array<{ id: string; title: string; url: string }> = []
  try {
    scraped = await scrapeSetsViaJumpBackIn(page as unknown as never)
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[cli] scrapeSets failed:', (e as Error).message ?? String(e))
    scraped = []
  }

  // Determine target ids: if user passed --set-ids filter, use those; else use scraped
  let targetIds: string[] = []
  if (setIdsArg.length > 0) {
    const scrapedIds = new Set(scraped.map((s) => s.id))
    // if scraped contains some, keep those titles; otherwise still fetch the requested ids
    targetIds = setIdsArg
    // eslint-disable-next-line no-console
    console.log(`[cli] using ${targetIds.length} requested ids (scraped ${scraped.length} available, overlap ${setIdsArg.filter((id) => scrapedIds.has(id)).length})`)
  } else {
    targetIds = scraped.map((s) => s.id).filter((id) => /^\d+$/.test(id))
    // eslint-disable-next-line no-console
    console.log(`[cli] no --set-ids, using ${targetIds.length} scraped ids`)
    if (targetIds.length === 0) {
      // eslint-disable-next-line no-console
      console.warn('[cli] no sets found via Jump back in — nothing to fetch')
    }
  }

  const setsMeta = new Map<string, { title: string; url: string }>()
  for (const s of scraped) setsMeta.set(s.id, { title: s.title, url: s.url })

  const results: Array<{ id: string; status: string; title?: string; terms?: unknown[]; error?: string }> = []
  const blockedIds: string[] = []

  if (concurrency === 1) {
    for (let i = 0; i < targetIds.length; i++) {
      if (shuttingDown) break
      const sid = targetIds[i]!
      const step = i + 1
      const total = targetIds.length
      // eslint-disable-next-line no-console
      console.log(`[cli] fetching vocab ${sid} (${step}/${total})`)
      try {
        const terms = await fetchVocabViaPage(page as unknown as never, sid)
        const title = setsMeta.get(sid)?.title ?? `Bộ ${sid}`
        // eslint-disable-next-line no-console
        console.log(`[cli] ✓ ${sid} ${Array.isArray(terms) ? terms.length : 0} terms`)
        results.push({ id: sid, status: 'ready', title, terms: terms as unknown[] })
      } catch (e) {
        const msg = (e as Error).message ?? String(e)
        // eslint-disable-next-line no-console
        console.warn(`[cli] ✗ ${sid} error: ${msg}`)
        results.push({ id: sid, status: 'error', error: msg })
        if (['CAPTCHA_GATE_TIMEOUT', 'RATE_LIMITED', 'CANCELLED'].includes((e as { code?: string }).code ?? '')) break
      }

      // human delay 800ms between sets — parity with worker / script
      try {
        if (typeof page.waitForTimeout === 'function') {
          await page.waitForTimeout(800).catch(() => {})
        } else {
          await new Promise((r) => setTimeout(r, 800))
        }
      } catch {}
    }
  } else {
    // Lane D: parallel pool path — reuse BrowserPool (clamp already done)
    const pool = new BrowserPool({ manager: mgr, concurrency })
    try {
      await pool.init()
      if (concurrency > 1) {
        try { await pool.expand(concurrency - 1) } catch {}
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[cli] pool init failed, fallback to sequential:', (e as Error).message ?? String(e))
      concurrency = 1
    }
    if (concurrency === 1) {
      for (let i = 0; i < targetIds.length; i++) {
        if (shuttingDown) break
        const sid = targetIds[i]!
        // eslint-disable-next-line no-console
        console.log(`[cli] fetching vocab ${sid} (${i + 1}/${targetIds.length}) [fallback seq]`)
        try {
          const terms = await fetchVocabViaPage(page as unknown as never, sid)
          const title = setsMeta.get(sid)?.title ?? `Bộ ${sid}`
          // eslint-disable-next-line no-console
          console.log(`[cli] ✓ ${sid} ${Array.isArray(terms) ? terms.length : 0} terms`)
          results.push({ id: sid, status: 'ready', title, terms: terms as unknown[] })
        } catch (e) {
          const msg = (e as Error).message ?? String(e)
          // eslint-disable-next-line no-console
          console.warn(`[cli] ✗ ${sid} error: ${msg}`)
          results.push({ id: sid, status: 'error', error: msg })
        }
      }
    } else {
      const queue: string[] = [...targetIds]
      let completed = 0
      const total = targetIds.length
      async function workerTask(): Promise<void> {
        while (true) {
          if (shuttingDown) break
          const sid = queue.shift()
          if (!sid) break
          let p: unknown = null
          try {
            p = await pool.acquire() as unknown
          } catch {
            queue.unshift(sid)
            break
          }
          try {
            // eslint-disable-next-line no-console
            console.log(`[cli] fetching vocab ${sid} (parallel ${completed + 1}/${total})`)
            const terms = await fetchVocabViaPage(p as never, sid)
            const title = setsMeta.get(sid)?.title ?? `Bộ ${sid}`
            // eslint-disable-next-line no-console
            console.log(`[cli] ✓ ${sid} ${Array.isArray(terms) ? terms.length : 0} terms`)
            results.push({ id: sid, status: 'ready', title, terms: terms as unknown[] })
            completed++
            pool.release(p as never)
          } catch (e) {
            const msg = (e as Error).message ?? String(e)
            // eslint-disable-next-line no-console
            console.warn(`[cli] ✗ ${sid} error: ${msg}`)
            results.push({ id: sid, status: 'error', error: msg })
            completed++
            try { pool.release(p as never) } catch {}
          }
        }
      }
      await Promise.all(Array.from({ length: concurrency }, () => workerTask()))
      try { await pool.closeAll() } catch {}
    }
  }

  const output: Record<string, unknown> = {
    version: VERSION,
    mode,
    headless,
    userDataDir: userDataDir ?? '(auto real-chrome)',
    sets: scraped,
    results,
    blockedIds,
    count: results.length,
    timestamp: new Date().toISOString(),
  }

  const json = JSON.stringify(output, null, 2)

  if (opts.out) {
    const outPath = path.resolve(opts.out)
    try {
      await fs.promises.mkdir(path.dirname(outPath), { recursive: true })
    } catch {}
    await fs.promises.writeFile(outPath, json, 'utf-8')
    // eslint-disable-next-line no-console
    console.log(`[cli] wrote ${outPath} (${results.length} results)`)
  } else {
    // eslint-disable-next-line no-console
    console.log(json)
  }

  await mgr.close().catch(() => {})
  try { process.off('SIGINT', onSig as never) } catch {}
  try { process.off('SIGTERM', onSig as never) } catch {}
}

// ---------------------------------------------------------------------------
// Public main(argv) — for testing & direct invocation
// ---------------------------------------------------------------------------

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  // UtilityProcess child mode takes precedence — don't run CLI fetch, just become IPC worker
  if (isUtilityProcessChild()) {
    // eslint-disable-next-line no-console
    console.log('[cli] detected utilityProcess/child — starting IPC worker')
    const w = startWorker()
    if (!w) {
      // fallback: create worker anyway
      startWorker({})
    }
    return
  }

  const args = parseArgs(argv)

  if (args.version) {
    // eslint-disable-next-line no-console
    console.log(VERSION)
    return
  }
  if (args.help) {
    printHelp()
    return
  }

  // Direct fetch mode: --set-ids provided OR no ids but still allow scrape+vocab run
  // If any args provided and not help/version, run fetch (scrape all if no ids)
  if (argv.length === 0) {
    printHelp()
    // eslint-disable-next-line no-console
    console.log('')
    // eslint-disable-next-line no-console
    console.log('[cli] no --set-ids provided — will scrape Jump back in and fetch all')
    await runFetchDirect(args)
    return
  }

  if (args.setIds !== undefined || scrapedCheck(argv)) {
    await runFetchDirect(args)
    return
  }

  // Unknown args but no set-ids: treat as help
  // eslint-disable-next-line no-console
  console.warn(`[cli] unknown or incomplete args: ${argv.join(' ')}`)
  printHelp()
}

function scrapedCheck(argv: string[]): boolean {
  // if argv contains any known flag, treat as fetch intent
  return argv.some((a) => a.startsWith('--'))
}

// ---------------------------------------------------------------------------
// isMain entry — handles both direct node run and utilityProcess fork
// ---------------------------------------------------------------------------

const isMain =
  typeof process !== 'undefined' &&
  typeof process.argv?.[1] === 'string' &&
  (process.argv[1].endsWith('cli.js') || process.argv[1].endsWith('cli.ts'))

if (isMain) {
  // If we are a forked child (utilityProcess or Node fork), become worker instead of running CLI fetch
  if (isUtilityProcessChild()) {
    try {
      startWorker()
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[cli] startWorker failed in isMain utility mode:', e)
      process.exit(1)
    }
  } else {
    main(process.argv.slice(2)).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[sync-engine] cli error:', err)
      process.exit(1)
    })
  }
}
