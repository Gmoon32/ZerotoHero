import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import * as http from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import type { LoginStatus } from '@zerotohero/shared'
import { isCaptchaPage } from '../../../sync-engine/src/challenge/detector.js'
import {
  getDefaultUserDataDir,
  getDefaultSessionFilePath,
  loadSavedSession,
  saveSession,
  clearSavedSession,
  type StandaloneSessionData,
} from './sessionStore.js'

export {
  getDefaultUserDataDir,
  getDefaultSessionFilePath,
  loadSavedSession,
  saveSession,
  clearSavedSession,
  type StandaloneSessionData,
}

declare const window: any
declare const document: any
declare const Notification: any
type HTMLImageElement = any
type HTMLElement = any

export const DEFAULT_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'

/**
 * Tìm đường dẫn thực thi của Chromium nội bộ của App hoặc Google Chrome trên Windows
 */
export function findChromePath(): string {
  const possiblePaths = [
    // 1 profile duy nhất: ưu tiên Chrome của app (.browsers/chrome) trước hệ thống
    path.resolve(process.cwd(), '.browsers/chrome/chrome.exe'),
    path.resolve(process.cwd(), '.browsers/chrome-win/chrome.exe'),
    ...(typeof __dirname === 'string' ? [path.resolve(__dirname, '../../../../.browsers/chrome/chrome.exe')] : []),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.resolve(process.cwd(), '.browsers/chromium/chrome.exe'),
    path.resolve(process.cwd(), '.browsers/chromium/chrome-win64/chrome.exe'),
    ...(typeof __dirname === 'string' ? [
      path.resolve(__dirname, '../../../../.browsers/chromium/chrome.exe'),
      path.resolve(__dirname, '../../../../.browsers/chromium/chrome-win64/chrome.exe'),
    ] : []),
  ]
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) return p
  }
  return 'chrome'
}

/**
 * Kiểm tra xem cổng CDP đã sẵn sàng kết nối chưa
 */
export async function isCdpPortReady(port = 9222): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/json/version`, (res) => {
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.setTimeout(800, () => {
      req.destroy()
      resolve(false)
    })
  })
}

/**
 * Thực hiện quét và kiểm tra xem trang hiện tại đã đăng nhập thành công hay chưa.
 */
export async function inspectPageAuth(page: any): Promise<{
  loggedIn: boolean
  user?: { name?: string; username?: string; avatarUrl?: string; email?: string; userId?: string }
}> {
  try {
    return await page.evaluate(() => {
      const win = window as any
      let props: any
      try { props = JSON.parse(document.querySelector('#__NEXT_DATA__')?.textContent || 'null')?.props?.pageProps } catch {}
      let state = props?.dehydratedReduxStateKey
      if (typeof state === 'string') { try { state = JSON.parse(state) } catch { state = null } }
      const current = [state?.core?.user, state?.globalNav?.user].find(user => user && Number(user.id) > 0)
      const uid =
        current?.id ??
        win.Quizlet?.coreData?.user?.id ??
        win.Quizlet?.userData?.id ??
        win.Quizlet?.currentUser?.id ??
        win.__INITIAL_STATE__?.user?.id

      let username =
        current?.username ??
        win.Quizlet?.coreData?.user?.username ??
        win.Quizlet?.userData?.username ??
        win.__INITIAL_STATE__?.user?.username

      const name =
        (current?.name || [current?.firstName, current?.lastName].filter(Boolean).join(' ') || undefined) ??
        win.Quizlet?.coreData?.user?.name ??
        win.Quizlet?.userData?.name ??
        win.__INITIAL_STATE__?.user?.name

      const email =
        win.Quizlet?.coreData?.user?.email ??
        win.Quizlet?.userData?.email ??
        win.__INITIAL_STATE__?.user?.email

      let avatarUrl =
        current?.avatarUrl ?? current?.imageUrl ?? current?._imageUrl ??
        win.Quizlet?.coreData?.user?.imageUrl ??
        win.Quizlet?.userData?.imageUrl ??
        win.__INITIAL_STATE__?.user?.avatarUrl

      if (!avatarUrl) {
        const accountMenu = document.querySelector('[data-testid="user-menu"], .SiteNavUserInfo, [data-testid="profile-menu"]')
        const avatarImg = accountMenu?.querySelector('img') as HTMLImageElement | null
        if (avatarImg && avatarImg.src) {
          avatarUrl = avatarImg.src
        }
      }
      if (avatarUrl) {
        try { const image = new URL(avatarUrl, 'https://quizlet.com'); avatarUrl = image.protocol === 'https:' ? image.href : undefined } catch { avatarUrl = undefined }
      }

      if (!username) {
        const userMenu = document.querySelector('[data-testid="user-menu"], .SiteNavUserInfo, [data-testid="profile-menu"]')
        const text = userMenu ? (userMenu as HTMLElement).innerText || '' : ''
        const match = text.match(/@([A-Za-z0-9_.-]+)/)
        if (match) {
          username = match[1]
        }
      }

      const hasAuthMarkers =
        (uid && String(uid).length > 2 && uid !== '0') ||
        (avatarUrl && (avatarUrl.includes('googleusercontent') || avatarUrl.includes('user_images') || avatarUrl.includes('gravatar'))) ||
        !!username

      const isLoginFormVisible =
        document.querySelector('form[action*="login" i], input[name="password"]') !== null &&
        !hasAuthMarkers

      if (hasAuthMarkers && !isLoginFormVisible) {
        return {
          loggedIn: true,
          user: {
            name: name || username || 'Người dùng Quizlet',
            username: username || (uid ? `user_${uid}` : undefined),
            email: email || undefined,
            avatarUrl: avatarUrl || undefined,
            userId: uid ? String(uid) : undefined,
          },
        }
      }

      return { loggedIn: false }
    })
  } catch {
    return { loggedIn: false }
  }
}

function isPostLoginPage(pageUrl: string, loginUrl: URL): boolean {
  if (!URL.canParse(pageUrl)) return false
  const url = new URL(pageUrl)
  return url.protocol === loginUrl.protocol && url.port === loginUrl.port &&
    url.hostname.replace(/^www\./, '') === loginUrl.hostname.replace(/^www\./, '') &&
    !/(?:^|\/)(?:log-?in|sign-?(?:in|up)|auth|oauth)(?:\/|$)/i.test(url.pathname)
}

const sessionCookieNames = new Set(['qtkn', 'qid', 'quizlet_session', 'qlts'])

function hasSessionCookie(cookies: StandaloneSessionData['cookies']): boolean {
  const now = Date.now() / 1000
  return cookies.some(cookie =>
    sessionCookieNames.has(cookie.name) && (cookie.expires === -1 || cookie.expires > now),
  )
}

function loginFailed(error: string): LoginStatus {
  return { loggedIn: false, checkedAt: new Date().toISOString(), error }
}

/**
 * Đăng nhập độc lập (Standalone Login):
 * 1. Khởi chạy Chrome thật dạng Native Process với cổng Debugging Port 9222.
 * 2. Kết nối nhẹ qua Playwright CDP để theo dõi khi người dùng đăng nhập thành công.
 * 3. Trích xuất toàn bộ Profile & Cookies vào file session.json.
 */
export async function performStandaloneLogin(options: {
  userDataDir?: string
  timeoutMs?: number
  targetUrl?: string
  sessionFilePath?: string
  port?: number
  closeBrowserOnSuccess?: boolean
} = {}): Promise<LoginStatus> {
  const timeoutMs = options.timeoutMs || 10 * 60 * 1000 // 10 phút
  const targetUrl = options.targetUrl || 'https://quizlet.com/login'
  const sessionFilePath = options.sessionFilePath || getDefaultSessionFilePath()
  const port = options.port || 9222
  const userDataDir = options.userDataDir || getDefaultUserDataDir()
  const loginUrl = new URL(targetUrl)

  const browserAlreadyOpen = 'Cửa sổ Chrome đăng nhập đang được sử dụng. Hãy đóng cửa sổ đó rồi thử lại.'
  if (options.closeBrowserOnSuccess && await isCdpPortReady(port)) return loginFailed(browserAlreadyOpen)

  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true })
  }

  const chromePath = findChromePath()
  console.log(`[StandaloneAuth] 🌐 Khởi chạy Chrome thật: "${chromePath}"`)
  console.log(`[StandaloneAuth] 📂 Profile lưu tại: "${userDataDir}"`)
  console.log(`[StandaloneAuth] 🎯 URL: ${targetUrl}`)

  // Keep the normal Chrome login window available for manual verification.
  const chromeArgs = [
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
    targetUrl,
  ]

  const chromeProc = spawn(chromePath, chromeArgs, {
    detached: true,
    stdio: 'ignore',
  })
  chromeProc.on('error', err => console.error('[StandaloneAuth] Không thể mở Chrome:', err.message))
  chromeProc.unref()

  console.log('[StandaloneAuth] Đang kết nối tới Chrome...')
  let isReady = false
  for (let i = 0; i < 30; i++) {
    if (!chromeProc.pid || (options.closeBrowserOnSuccess && chromeProc.exitCode !== null)) break
    if (await isCdpPortReady(port)) {
      isReady = true
      break
    }
    await new Promise((r) => setTimeout(r, 400))
  }

  if (!isReady) {
    return loginFailed('Không thể kết nối cửa sổ Chrome đăng nhập. Hãy đóng cửa sổ đăng nhập cũ nếu còn mở rồi thử lại.')
  }

  const { chromium } = await import('playwright')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  try {
    const ownedChrome = options.closeBrowserOnSuccess ? await browser.newBrowserCDPSession() : undefined
    if (ownedChrome) {
      // Chrome may reuse a running process when the profile or debug port is occupied.
      const { processInfo } = await ownedChrome.send('SystemInfo.getProcessInfo')
      if (!processInfo.some(proc => proc.type === 'browser' && proc.id === chromeProc.pid))
        return loginFailed(browserAlreadyOpen)
    }

    const context = browser.contexts()[0] || (await browser.newContext())
    console.log('[StandaloneAuth] Vui lòng đăng nhập và hoàn tất xác minh trong cửa sổ Chrome.')
    const deadline = Date.now() + timeoutMs
    while (browser.isConnected() && Date.now() < deadline) {
      const pages = context.pages()
      if (!pages.length) break
      for (const page of pages) {
        const pageUrl = page.url()
        if (page.isClosed() || (ownedChrome && !isPostLoginPage(pageUrl, loginUrl))) continue
        const account = await inspectPageAuth(page)
        if (!account.loggedIn || !account.user) continue
        if (ownedChrome && await isCaptchaPage(page).catch(() => true)) continue

        const cookies = await context.cookies(ownedChrome ? pageUrl : undefined).catch(() => undefined)
        if (!cookies || (ownedChrome && (page.isClosed() || page.url() !== pageUrl || !hasSessionCookie(cookies)))) continue

        const status = { loggedIn: true, checkedAt: new Date().toISOString(), user: account.user }
        if (!saveSession({ ...status, cookies }, sessionFilePath))
          return loginFailed('Không thể lưu phiên đăng nhập Quizlet. Cửa sổ đăng nhập vẫn mở.')

        if (ownedChrome) {
          // Disconnecting the client alone leaves Chrome running with the profile locked.
          void ownedChrome.send('Browser.close').catch(() => {})
          if (chromeProc.exitCode === null && chromeProc.signalCode === null)
            await once(chromeProc, 'exit', { signal: AbortSignal.timeout(5000) }).catch(() => {})
          if (chromeProc.exitCode === null && chromeProc.signalCode === null)
            return { ...status, error: 'Đã kết nối Quizlet. Hãy đóng cửa sổ Chrome đăng nhập trước khi đồng bộ.' }
        }

        return status
      }
      await new Promise(resolve => setTimeout(resolve, Math.min(1500, Math.max(0, deadline - Date.now()))))
    }
    return loginFailed('Hết thời gian hoặc chưa hoàn tất đăng nhập')
  } finally {
    await browser.close().catch(() => {})
  }
}

/**
 * Kiểm tra nhanh trạng thái đăng nhập từ Session File mà KHÔNG cần mở GUI
 */
export async function checkStandaloneLoginStatus(options: {
  sessionFilePath?: string
} = {}): Promise<LoginStatus> {
  const sessionFilePath = options.sessionFilePath || getDefaultSessionFilePath()
  const saved = loadSavedSession(sessionFilePath)

  if (saved?.loggedIn && saved.cookies?.length && hasSessionCookie(saved.cookies)) {
    return {
      loggedIn: true,
      checkedAt: new Date().toISOString(),
      user: saved.user,
    }
  }

  return {
    loggedIn: false,
    checkedAt: new Date().toISOString(),
  }
}
