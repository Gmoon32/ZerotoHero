import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { checkStandaloneLoginStatus, findChromePath, isCdpPortReady, performStandaloneLogin } from '../packages/data/src/auth/standaloneLogin.ts'

async function withLoginFixture(run) {
  const fixture = await mkdtemp(path.join(tmpdir(), 'zth-login-handoff-'))
  const userDataDir = path.join(fixture, 'profile')
  const sessionFilePath = path.join(fixture, 'session.json')
  const page = createServer((req, res) => {
    if (req.url === '/favicon.ico') {
      res.writeHead(204).end()
      return
    }
    if (req.url !== '/latest?no-session') {
      res.setHeader('Set-Cookie', 'qtkn=fixture; Max-Age=3600; Path=/')
    }
    res.setHeader('Content-Type', 'text/html')
    const challenge = req.url === '/latest?verification' ? '<div id="px-captcha">Press &amp; Hold</div>' : ''
    res.end(`<script>window.Quizlet = { currentUser: { id: 1234 }, userData: { username: "fixture" } }</script>${challenge}`)
  }).listen(0, '127.0.0.1')
  const probe = createServer().listen(0, '127.0.0.1')
  await Promise.all([once(page, 'listening'), once(probe, 'listening')])
  const origin = `http://127.0.0.1:${page.address().port}`
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  try {
    await run({ userDataDir, sessionFilePath, port, timeoutMs: 8000 }, origin)
  } finally {
    // Close only the browser displaying this test's loopback page.
    if (await isCdpPortReady(port)) {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 3000 })
      try {
        if (browser.contexts().some(context => context.pages().some(p => p.url().startsWith(`${origin}/`)))) {
          await (await browser.newBrowserCDPSession()).send('Browser.close').catch(() => {})
        }
      } finally {
        await browser.close()
      }
    }
    page.close()
    await rm(fixture, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
}

test('standalone login leaves a standard Chrome window open', { skip: process.platform !== 'win32' }, async () => {
  await withLoginFixture(async (options, origin) => {
    const login = await performStandaloneLogin({ ...options, targetUrl: `${origin}/login` })
    assert.equal(login.loggedIn, true)
    assert.equal((await checkStandaloneLoginStatus(options)).loggedIn, true)
    assert.equal(await isCdpPortReady(options.port), true, 'The user should still be able to use the login window')
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${options.port}`, { timeout: 3000 })
    try {
      const versionPage = await browser.contexts()[0].newPage()
      try {
        await versionPage.goto('chrome://version/')
        const commandLine = await versionPage.locator('#command_line').textContent({ timeout: 3000 })
        assert.equal(commandLine?.includes('--disable-blink-features=AutomationControlled'), false,
          'The login window should not use the unsupported automation flag')
      } finally {
        await versionPage.close()
      }
    } finally {
      await browser.close()
    }
  })
})

test('desktop saves the confirmed session and closes its Chrome before returning', { skip: process.platform !== 'win32' }, async () => {
  await withLoginFixture(async (options, origin) => {
    const login = await performStandaloneLogin({
      ...options,
      targetUrl: `${origin}/latest`,
      closeBrowserOnSuccess: true,
    })
    assert.equal(login.loggedIn, true)
    assert.equal((await checkStandaloneLoginStatus(options)).loggedIn, true)
    assert.equal(await isCdpPortReady(options.port), false, 'Login Chrome should have exited before the next sync')
    const sync = await chromium.launchPersistentContext(options.userDataDir, { executablePath: findChromePath(), headless: true })
    try {
      assert.ok((await sync.cookies(origin)).some(cookie => cookie.name === 'qtkn'))
    } finally {
      await sync.close()
    }
  })
})

for (const scenario of [
  { path: '/login', description: 'the browser is still on the login page' },
  { path: '/latest?verification', description: 'verification is still visible on the account page' },
  { path: '/latest?no-session', description: 'the browser did not receive a session cookie' },
]) {
  test(`desktop leaves Chrome open when ${scenario.description}`, { skip: process.platform !== 'win32' }, async () => {
    await withLoginFixture(async (options, origin) => {
      const login = await performStandaloneLogin({
        ...options,
        targetUrl: `${origin}${scenario.path}`,
        timeoutMs: 700,
        closeBrowserOnSuccess: true,
      })
      assert.equal(login.loggedIn, false)
      assert.equal((await checkStandaloneLoginStatus(options)).loggedIn, false)
      assert.equal(await isCdpPortReady(options.port), true)
    })
  })
}

test('desktop leaves Chrome open if it cannot save the session', { skip: process.platform !== 'win32' }, async () => {
  await withLoginFixture(async (options, origin) => {
    await mkdir(options.sessionFilePath)
    const login = await performStandaloneLogin({
      ...options,
      targetUrl: `${origin}/latest`,
      closeBrowserOnSuccess: true,
    })
    assert.equal(login.loggedIn, false)
    assert.match(login.error, /Không thể lưu phiên/)
    assert.equal(await isCdpPortReady(options.port), true)
  })
})
