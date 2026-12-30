/** Persistent profile, native browser identity, no CAPTCHA automation. */
import { chromium } from 'playwright'
import type { BrowserContext, Page, Cookie } from 'playwright'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { serializeForPlaywright, type SyncCookie } from '../shared/cookies.js'
import { waitForCaptchaSolved } from '../challenge/detector.js'
import { markHeadlessContext } from './visibility.js'

// Keep the established desktop profile path; shared currently exports TS source.
function getQuizletUserDataDir(): string {
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '@quizlet', 'desktop')
}

// Compatibility baseline used by this app before the fetch audit.
export const HUMAN_IGNORE_DEFAULT_ARGS: readonly string[] = [
  '--enable-automation',
  '--disable-field-trial-config',
  '--disable-background-networking',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-back-forward-cache',
  '--disable-breakpad',
  '--disable-client-side-phishing-detection',
  '--disable-component-extensions-with-background-pages',
  '--disable-default-apps',
  '--disable-dev-shm-usage',
  '--disable-edgeupdater',
  '--disable-extensions',
  '--disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,DialMediaRouteProvider,GlobalMediaControls,HttpsUpgrades,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,BlockOriginHeaderModificationOnRedirect,AvoidCorsURLLoaderRestartOnRedirect,Translate,AutoDeElevate,OptimizationHints,NetworkTimeServiceQuerying,AimEnabled,msForceBrowserSignIn,msEdgeUpdateLaunchServicesPreferredVersion',
  '--allow-pre-commit-input',
  '--disable-hang-monitor',
  '--disable-ipc-flooding-protection',
  '--disable-popup-blocking',
  '--disable-prompt-on-repost',
  '--disable-renderer-backgrounding',
  '--metrics-recording-only',
  '--password-store=basic',
  '--use-mock-keychain',
  '--no-service-autorun',
  '--export-tagged-pdf',
  '--disable-search-engine-choice-screen',
  '--unsafely-disable-devtools-self-xss-warnings',
  '--edge-skip-compat-layer-relaunch',
  '--disable-infobars',
  '--disable-sync',
  '--enable-unsafe-swiftshader',
]
export const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36'

function ensurePlaywrightBrowsersPath(): void {
  if (process.env['PLAYWRIGHT_BROWSERS_PATH']) return
  const candidates: string[] = []
  try {
    const resPath = (process as unknown as { resourcesPath?: string }).resourcesPath
    if (resPath) candidates.push(path.join(resPath, '.browsers'))
  } catch {}
  try {
    candidates.push(path.resolve(process.cwd(), '.browsers'))
    candidates.push(path.resolve(__dirname, '../../.browsers'))
    candidates.push(path.resolve(__dirname, '../../../.browsers'))
    candidates.push(path.resolve(__dirname, '../../..', '.browsers'))
  } catch {}
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        process.env['PLAYWRIGHT_BROWSERS_PATH'] = c
        break
      }
    } catch {}
  }
}

export interface BrowserManagerOptions {
  userDataDir: string
  headless: boolean
  proxy?: string
  locale?: string
  executablePath?: string
  challengeTimeoutMs?: number
  human?: boolean
  noViewport?: boolean
  viewport?: { width: number; height: number }
  userAgent?: string
  ignoreDefaultArgs?: boolean | string[]
  args?: string[]
}

export type BrowserManagerOptionsInput = Partial<BrowserManagerOptions> & {
  userDataDir?: string
  headless?: boolean
}

function resolveUserDataDir(input?: string): string {
  if (input?.trim()) return path.resolve(input)
  return `${getQuizletUserDataDir()}-real-chrome`
}

function findChromeExe(): string | null {
  const candidates: string[] = []
  // FIX-7: ưu tiên packaged portable (process.resourcesPath) trước cwd để tránh nhầm win-unpacked/.browsers (sai) trước resources/.browsers (đúng)
  try {
    const resPath = (process as unknown as { resourcesPath?: string }).resourcesPath
    if (resPath) {
      // resources/.browsers/chrome/chrome.exe là vị trí chuẩn của extraResources (portable & nsis)
      candidates.push(path.join(resPath, '.browsers/chrome/chrome.exe'))
      candidates.push(path.join(resPath, '.browsers/chrome-win/chrome.exe'))
      candidates.push(path.join(resPath, '.browsers/chromium/chrome.exe'))
      candidates.push(path.join(resPath, '.browsers/chrome/151.0.7922.173/chrome-win64/chrome.exe'))
      // fallback sâu: resources/.browsers/chrome/win64
      candidates.push(path.join(resPath, '.browsers/chrome/win64/chrome.exe'))
    }
  } catch {}
  try {
    const execDir = path.dirname(process.execPath)
    candidates.push(path.join(execDir, 'resources/.browsers/chrome/chrome.exe'))
    candidates.push(path.join(execDir, 'resources/.browsers/chrome-win/chrome.exe'))
    candidates.push(path.join(execDir, 'resources/.browsers/chromium/chrome.exe'))
    candidates.push(path.join(execDir, '.browsers/chrome/chrome.exe'))
  } catch {}
  // Dev workspace (pnpm start): root/.browsers
  try { candidates.push(path.resolve(process.cwd(), '.browsers/chrome/chrome.exe')) } catch {}
  try { candidates.push(path.resolve(process.cwd(), '.browsers/chrome-win/chrome.exe')) } catch {}
  try { candidates.push(path.resolve(process.cwd(), '.browsers/chromium/chrome.exe')) } catch {}
  try { candidates.push(path.resolve(process.cwd(), 'resources/.browsers/chrome/chrome.exe')) } catch {}
  // Also check relative to __dirname for extraResources/sync-engine layout:
  // __dirname = resources/sync-engine/browser (packaged extraResources) hoặc packages/sync-engine/dist/browser (dev)
  try { candidates.push(path.resolve(path.join(__dirname, '../../.browsers/chrome/chrome.exe'))) } catch {}
  try { candidates.push(path.resolve(path.join(__dirname, '../../../.browsers/chrome/chrome.exe'))) } catch {}
  try { candidates.push(path.resolve(path.join(__dirname, '../../..', '.browsers/chrome/chrome.exe'))) } catch {}
  try { candidates.push(path.resolve(path.join(__dirname, '../../../..', '.browsers/chrome/chrome.exe'))) } catch {}
  // sync-engine inside app.asar: __dirname = app.asar/packages/sync-engine/dist/browser → up to app.asar then resources
  try { candidates.push(path.resolve(path.join(__dirname, '../../../../..', '.browsers/chrome/chrome.exe'))) } catch {}

  for (const p of candidates) {
    try { if (fs.existsSync(p)) { try{console.log(`[manager] findChromeExe hit ${p}`)}catch{}; return p } } catch {}
  }
  try {
    const e = chromium.executablePath()
    if (e && fs.existsSync(e)) { try{console.log(`[manager] fallback chromium.executablePath ${e}`)}catch{}; return e }
  } catch {}
  // Fallback: walk search under resources/.browsers and cwd/resources/.browsers (portable win-unpacked)
  const walkRoots: string[] = []
  try { const rp = (process as unknown as { resourcesPath?: string }).resourcesPath; if (rp) walkRoots.push(path.join(rp, '.browsers')) } catch {}
  try { walkRoots.push(path.join(process.cwd(), 'resources/.browsers')) } catch {}
  try { walkRoots.push(path.join(process.cwd(), '.browsers')) } catch {}
  try { walkRoots.push(path.join(path.dirname(process.execPath), 'resources/.browsers')) } catch {}
  for (const root of walkRoots) {
    try {
      if (!fs.existsSync(root)) continue
      const walk = (dir: string): string | null => {
        try {
          const entries = fs.readdirSync(dir, { withFileTypes: true })
          for (const ent of entries) {
            const full = path.join(dir, ent.name)
            if (ent.isFile() && ent.name.toLowerCase() === 'chrome.exe' && full.toLowerCase().includes('chrome')) return full
            if (ent.isDirectory()) {
              const found = walk(full)
              if (found) return found
            }
          }
        } catch {}
        return null
      }
      const found = walk(root)
      if (found) { try{console.log(`[manager] walk findChromeExe hit ${found}`)}catch{}; return found }
    } catch {}
  }
  try{console.warn(`[manager] findChromeExe miss — checked ${candidates.length} candidates`)}catch{}
  return null
}

export async function waitForClearanceGate(
  page: unknown,
  context?: unknown,
  timeoutMs: number = 45_000,
): Promise<boolean> {
  // Clearance cookies are provider-specific; verified application content is the gate.
  return waitForCaptchaSolved(page as Page, timeoutMs)
}

export class BrowserManager {
  private readonly opts: BrowserManagerOptions
  private context: BrowserContext | null = null
  private page: Page | null = null
  private launching: Promise<void> | null = null
  private closed = false

  constructor(opts: BrowserManagerOptionsInput = {}) {
    const userDataDir = resolveUserDataDir(opts.userDataDir)
    const headless = typeof opts.headless === 'boolean' ? opts.headless : false
    const human = typeof opts.human === 'boolean' ? opts.human : !headless
    this.opts = {
      userDataDir,
      headless: headless === true,
      human,
      noViewport: typeof opts.noViewport === 'boolean' ? opts.noViewport : (opts.viewport ? false : human),
      userAgent: opts.userAgent || DEFAULT_USER_AGENT,
      ignoreDefaultArgs: opts.ignoreDefaultArgs ?? (human ? [...HUMAN_IGNORE_DEFAULT_ARGS] : ['--enable-automation']),
      ...(opts.viewport ? { viewport: opts.viewport } : {}),
      ...(opts.proxy ? { proxy: opts.proxy } : {}),
      ...(opts.locale ? { locale: opts.locale } : {}),
      ...(opts.executablePath ? { executablePath: opts.executablePath } : {}),
      ...(opts.args ? { args: opts.args } : {}),
      ...(typeof opts.challengeTimeoutMs === 'number' ? { challengeTimeoutMs: opts.challengeTimeoutMs } : {}),
    } as BrowserManagerOptions
  }

  async launch(): Promise<void> {
    if (this.context) return
    if (this.launching) {
      await this.launching
      return
    }
    this.launching = this.doLaunch()
    try {
      await this.launching
    } finally {
      this.launching = null
    }
  }

  private async doLaunch(): Promise<void> {
    if (this.closed) this.closed = false
    ensurePlaywrightBrowsersPath()
    const userDataDir = resolveUserDataDir(this.opts.userDataDir)
    const headless = this.opts.headless === true
    const human = typeof this.opts.human === 'boolean' ? this.opts.human : !headless
    if (headless) {
      try {
        console.warn('[manager] headless:true requested — prefer headed for manual solve')
      } catch {}
    }

    const args: string[] = [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-session-crashed-bubble',
      '--disable-blink-features=AutomationControlled',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ]
    if (human) {
      args.push('--start-maximized')
    } else {
      args.push('--window-size=1280,800')
    }
    if (this.opts.args && Array.isArray(this.opts.args)) {
      args.push(...this.opts.args)
    }

    const launchOpts: Record<string, unknown> = {
      headless,
      args,
      serviceWorkers: 'allow',
      acceptDownloads: true,
      chromiumSandbox: true,
      userAgent: this.opts.userAgent || DEFAULT_USER_AGENT,
      timeout: 30_000,
    }

    if (this.opts.noViewport) {
      launchOpts.viewport = null
    } else {
      launchOpts.viewport = this.opts.viewport || { width: 1280, height: 800 }
    }

    if (this.opts.ignoreDefaultArgs !== false) {
      launchOpts.ignoreDefaultArgs = this.opts.ignoreDefaultArgs
    }

    if (this.opts.locale) {
      launchOpts.locale = this.opts.locale
    }
    if (this.opts.proxy) {
      launchOpts.proxy = { server: this.opts.proxy }
    }

    const chromeExe = this.opts.executablePath || findChromeExe()
    if (chromeExe) {
      launchOpts.executablePath = chromeExe
    } else if (this.opts.executablePath) {
      launchOpts.executablePath = this.opts.executablePath
    } else {
      launchOpts.channel = 'chrome'
    }

    try {
      const { mkdirSync, existsSync } = await import('node:fs')
      if (!existsSync(userDataDir)) mkdirSync(userDataDir, { recursive: true })
    } catch {}

    let context: BrowserContext | null = null
    const maxAttempts = 12
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (this.closed) throw new Error('Browser launch cancelled')
      try {
        context = await chromium.launchPersistentContext(userDataDir, launchOpts as never)
        break
      } catch (e) {
        const msg = (e as Error)?.message ?? String(e)
        // Chromium can report PROFILE_IN_USE only via its process exit code on Windows.
        const profileInUse = /<process did exit: exitCode=21\b/.test(msg)
        if (profileInUse || /ProcessSingleton|SingletonLock/i.test(msg)) {
          const attemptLimit = profileInUse ? 3 : maxAttempts
          if (attempt >= attemptLimit) {
            throw new Error('Hồ sơ Chrome của ZerotoHero đang được sử dụng. Hãy đóng cửa sổ Chrome đăng nhập Quizlet hoặc bản ZerotoHero khác nếu đang mở, rồi thử đồng bộ lại.', { cause: e })
          }
          console.warn(`[manager] Chrome profile in use, retrying in 1s (attempt ${attempt + 1}/${attemptLimit})`)
          await new Promise((r) => setTimeout(r, 1000))
          continue
        }

        const hasChannel = launchOpts.channel === 'chrome'
        const isChannelMissing = hasChannel && /channel|executable|chrome/i.test(msg)
        if (isChannelMissing) {
          try {
            console.warn('[manager] channel:chrome not available, fallback to bundled Chromium:', msg)
          } catch {}
          delete launchOpts.channel
          continue
        }
        throw e
      }
    }
    if (!context) throw new Error('Browser context launch failed')
    if (this.closed) {
      await context.close()
      throw new Error('Browser launch cancelled')
    }
    try {
      context.setDefaultTimeout(30_000)
    } catch {}
    this.context = context
    if (headless) markHeadlessContext(context)
    context.once('close', () => {
      if (this.context === context) { this.context = null; this.page = null }
    })
    this.closed = false

    let primary: Page | null = null
    try {
      const pages = context.pages()
      if (pages.length > 0) primary = pages[0] ?? null
    } catch {}
    if (!primary) {
      try {
        primary = await context.newPage()
      } catch {
        primary = null
      }
    }
    this.page = primary

    if (this.page) {
      try {
        this.page.once('close', () => {
          if (this.page && this.page.isClosed()) {
            this.page = null
          }
        })
      } catch {}
    }
  }

  getContext(): BrowserContext | null {
    return this.context
  }

  async getPage(): Promise<Page> {
    if (!this.context) await this.launch()
    if (!this.context) throw new Error('Browser context not launched')
    if (this.page && !this.page.isClosed()) return this.page
    try {
      const pages = this.context.pages()
      const alive = pages.find((p) => !p.isClosed())
      if (alive) {
        this.page = alive
        return alive
      }
    } catch {}
    const p = await this.context.newPage()
    this.page = p
    try {
      p.once('close', () => {
        if (this.page === p) this.page = null
      })
    } catch {}
    return p
  }

  getPageSync(): Page | null {
    if (this.page && !this.page.isClosed()) return this.page
    if (!this.context) return null
    try {
      const pages = this.context.pages()
      const alive = pages.find((p) => !p.isClosed())
      if (alive) {
        this.page = alive
        return alive
      }
    } catch {}
    return null
  }

  async createPage(): Promise<Page> {
    if (!this.context) await this.launch()
    if (!this.context) throw new Error('Browser context not launched')
    const p = await this.context.newPage()
    return p
  }

  async closePage(page: Page): Promise<void> {
    if (!page) return
    try {
      if (this.page === page) this.page = null
    } catch {}
    try {
      if (!page.isClosed()) await page.close().catch(() => {})
    } catch {}
  }

  getAllPages(): Page[] {
    if (!this.context) {
      if (this.page && !this.page.isClosed()) return [this.page]
      return []
    }
    try {
      const pages = this.context.pages()
      return pages.filter((p) => !p.isClosed())
    } catch {
      if (this.page && !this.page.isClosed()) return [this.page]
      return []
    }
  }

  isRunning(): boolean {
    return !!this.context && !this.closed
  }

  async addCookies(cookies: SyncCookie[] | Cookie[]): Promise<void> {
    if (!this.context) throw new Error('Browser not launched — call launch() first')
    if (!cookies || cookies.length === 0) return
    const normalized = serializeForPlaywright(cookies as unknown as SyncCookie[])
    if (normalized.length === 0) return
    await this.context.addCookies(normalized as unknown as Cookie[])
  }

  async getCookies(): Promise<SyncCookie[]> {
    if (!this.context) return []
    const cookies = await this.context.cookies()
    return cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      expires: c.expires,
      httpOnly: c.httpOnly,
      secure: c.secure,
      sameSite: c.sameSite as SyncCookie['sameSite'],
    }))
  }

  async close(): Promise<void> {
    this.closed = true
    const ctx = this.context
    const p = this.page
    this.page = null
    this.context = null
    await this.launching?.catch(() => {})
    try {
      if (p && !p.isClosed()) await p.close().catch(() => {})
    } catch {}
    try {
      if (ctx) await ctx.close().catch(() => {})
    } catch {}
  }

  async newPage(): Promise<Page> {
    return this.getPage()
  }
}

export async function createBrowserManager(opts: BrowserManagerOptionsInput): Promise<BrowserManager> {
  const mgr = new BrowserManager(opts)
  await mgr.launch()
  return mgr
}

export function createBrowserManagerSync(opts: BrowserManagerOptionsInput): BrowserManager {
  return new BrowserManager(opts)
}
