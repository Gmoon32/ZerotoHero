import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { BrowserManager, HUMAN_IGNORE_DEFAULT_ARGS, DEFAULT_USER_AGENT } from '../packages/sync-engine/dist/browser/manager.js'
import { fetchVocabViaPage } from '../packages/sync-engine/dist/fetcher/vocab.js'
import { detectChallengeType, waitForCaptchaSolved, hasQuizletContent } from '../packages/sync-engine/dist/challenge/detector.js'
import { waitForChallengeSolved } from '../packages/sync-engine/dist/challenge/waiter.js'
import { IpcWorker } from '../packages/sync-engine/dist/ipc/worker.js'
import { createIpcMessage } from '../packages/sync-engine/dist/ipc/protocol.js'
import { scrapeSetsViaJumpBackIn } from '../packages/sync-engine/dist/fetcher/sets.js'

// Synthetic responses only: never contacts Quizlet or the user's browser profile.
await fs.mkdir('tmp', { recursive: true })
const profile = await fs.mkdtemp(path.resolve('tmp/fetch-regression-'))
const manager = new BrowserManager({ userDataDir: profile, headless: true })
const profileInUse = () => new Error(
  'browserType.launchPersistentContext: Target page, context or browser has been closed\n' +
  '  - [pid=15236] <process did exit: exitCode=21, signal=null>',
)
await manager.launch()
const page = await manager.getPage()
const context = manager.getContext()
// Model a visible handoff while the fixture browser itself stays hidden for testing.
const manualPage = {
  url: page.url.bind(page), title: page.title.bind(page), content: page.content.bind(page),
  evaluate: page.evaluate.bind(page), isClosed: page.isClosed.bind(page), bringToFront: page.bringToFront.bind(page),
}
let apiCalls = 0
let apiStatus = 200
let empty = false
let navStatus = 200
await context.route('**/*', async route => {
  if (route.request().url().includes('/webapi/')) {
    apiCalls++
    await route.fulfill({ status: apiStatus, contentType: 'application/json', body: JSON.stringify({ responses: [{ models: { studiableItem: empty ? [] : [{ media: [{ plainText: '' }, { plainText: 'meaning only' }] }] } }] }) })
  } else {
    await route.fulfill({ status: navStatus, contentType: 'text/html', body: '<title>Vocabulary</title><h1>Sample set</h1><header class="SiteHeader">Quizlet</header>' })
  }
})
try {
  await test('Chrome exit 21 retries with the same profile directory', async (t) => {
    const retrying = new BrowserManager({ userDataDir: profile, headless: true })
    const launch = t.mock.method(chromium, 'launchPersistentContext', async () => {
      if (launch.mock.callCount() === 0) throw profileInUse()
      return context
    })
    await retrying.launch()
    assert.equal(retrying.getContext(), context)
    assert.deepEqual(launch.mock.calls.map(call => call.arguments[0]), [profile, profile])
  })

  await test('a profile that stays locked returns instructions after bounded retries', async (t) => {
    const retrying = new BrowserManager({ userDataDir: profile, headless: true })
    const launch = t.mock.method(chromium, 'launchPersistentContext', async () => { throw profileInUse() })
    await assert.rejects(retrying.launch(), /Hồ sơ Chrome.*đóng cửa sổ Chrome/)
    assert.equal(launch.mock.callCount(), 3)
  })

  await test('closing during a profile lock stops browser launch retries', async (t) => {
    const retrying = new BrowserManager({ userDataDir: profile, headless: true })
    const started = Promise.withResolvers()
    const launch = t.mock.method(chromium, 'launchPersistentContext', async () => {
      started.resolve()
      throw profileInUse()
    })
    const failure = assert.rejects(retrying.launch(), /Browser launch cancelled/)
    await started.promise
    await retrying.close()
    await failure
    assert.equal(launch.mock.callCount(), 1)
  })

  await test('original browser settings and explicit isolated profile are honored', async () => {
    assert.equal(manager.opts.userDataDir, profile)
    assert.equal(manager.opts.userAgent, DEFAULT_USER_AGENT)
    assert.deepEqual(manager.opts.ignoreDefaultArgs, ['--enable-automation'])
    const headedDefaults = new BrowserManager({ headless: false })
    assert.deepEqual(headedDefaults.opts.ignoreDefaultArgs, [...HUMAN_IGNORE_DEFAULT_ARGS])
    assert.equal((await page.evaluate(() => innerWidth)) > 0, true)
  })
  await page.goto('https://quizlet.com/latest')
  await test('URL alone does not prove application loaded', async () => {
    await page.setContent('<title>Empty</title>')
    assert.equal(await hasQuizletContent(page), false)
    await page.goto('https://quizlet.com/latest')
  })
  await test('unused CAPTCHA scripts and hidden widgets do not block', async () => {
    await page.setContent('<h1>Vocabulary</h1><script type="text/plain">challenges.cloudflare.com</script><div style="display:none" class="cf-turnstile"></div>')
    assert.equal(await detectChallengeType(page), 'none')
  })
  await test('visible PerimeterX and DataDome widgets detected', async () => {
    await page.setContent('<div id="px-captcha" style="height:100px">Press & Hold</div>')
    assert.equal(await detectChallengeType(page), 'px_captcha')
    await page.setContent('<iframe src="https://geo.captcha-delivery.com/captcha"></iframe>')
    assert.equal(await detectChallengeType(page), 'datadome')
  })
  await test('unsolved challenge times out without API requests or navigation', async () => {
    await page.setContent('<title>Just a moment</title><div id="challenge-form">Verify you are human</div>')
    const before = apiCalls
    await assert.rejects(waitForChallengeSolved(page, { timeoutMs: 80, pollMs: 10 }), { code: 'HEADLESS_CHALLENGE' })
    await assert.rejects(waitForChallengeSolved(manualPage, { timeoutMs: 80, pollMs: 10 }), { code: 'CAPTCHA_GATE_TIMEOUT' })
    assert.equal(apiCalls, before)
    assert.equal(await waitForCaptchaSolved(page, 40, 10), false)
  })
  await test('resume only after simulated user clears challenge and application renders', async () => {
    const pending = waitForChallengeSolved(manualPage, { timeoutMs: 2000, pollMs: 10 })
    await new Promise(r => setTimeout(r, 50))
    await page.setContent('<title>Vocabulary</title><header class="SiteHeader">Quizlet</header>')
    assert.equal(await pending, true)
  })
  await test('one API request, blank term retains its definition', async () => {
    apiCalls = 0
    const terms = await fetchVocabViaPage(page, '123456')
    assert.equal(apiCalls, 1)
    assert.deepEqual(terms.map(t => ({ ...t })), [{ term: '', definition: 'meaning only' }])
  })
  await test('ID prefix never reuses another set page', async () => {
    await page.goto('https://quizlet.com/1234567/')
    await fetchVocabViaPage(page, '123456')
    assert.equal(new URL(page.url()).pathname, '/123456/')
  })
  await test('localized and slug URLs reuse the correct page', async () => {
    await page.goto('https://quizlet.com/vn/123456/example-flash-cards/')
    await fetchVocabViaPage(page, '123456')
    assert.equal(new URL(page.url()).pathname, '/vn/123456/example-flash-cards/')
  })
  await test('API rate limit is surfaced with no polling retries', async () => {
    apiStatus = 429; apiCalls = 0
    await assert.rejects(fetchVocabViaPage(page, '123456'), { code: 'RATE_LIMITED' })
    assert.equal(apiCalls, 1)
    apiStatus = 200
  })
  await test('access denial is not empty success', async () => {
    apiStatus = 403
    await assert.rejects(fetchVocabViaPage(page, '123456'), { code: 'ACCESS_DENIED' })
    apiStatus = 200
  })
  await test('complete Next.js state needs zero API requests, including when API denies access', async () => {
    apiStatus = 403; apiCalls = 0
    const state = { studyModesCommon: { studiableData: {
      studiableContainer: { id: 123456, numTerms: 2, title: 'SSR set' },
      studiableItems: [
        { studiableContainerId: 123456, cardSides: [{ sideId: 1, label: 'definition', media: [{ plainText: 'trà' }] }, { sideId: 0, label: 'word', media: [{ plainText: 'tea' }] }] },
        { studiableContainerId: 123456, cardSides: [{ sideId: 0, media: [{ plainText: 'milk' }] }, { sideId: 1, media: [{ plainText: 'sữa' }] }] },
      ],
    } } }
    await page.setContent(`<title>SSR set | Quizlet</title><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { dehydratedReduxStateKey: JSON.stringify(state) } } })}</script>`)
    const terms = await fetchVocabViaPage(page, '123456')
    assert.deepEqual(terms.map(t => ({ ...t })), [{ term: 'tea', definition: 'trà' }, { term: 'milk', definition: 'sữa' }])
    assert.equal(apiCalls, 0)
    apiStatus = 200
    await page.goto('https://quizlet.com/123456/')
  })
  await test('API 403 falls back to complete visible terms without truncating', async () => {
    apiStatus = 403; apiCalls = 0
    await page.setContent('<title>Visible set</title><h2>Terms in this set (2)</h2><div class="SetPageTerm"><span class="SetPageTerm-termText">tea</span><span class="SetPageTerm-definitionText">trà</span></div><div class="SetPageTerm"><span class="SetPageTerm-termText">milk</span><span class="SetPageTerm-definitionText">sữa</span></div>')
    const terms = await fetchVocabViaPage(page, '123456')
    assert.equal(terms.length, 2)
    assert.equal(apiCalls, 1)
    apiStatus = 200
    await page.goto('https://quizlet.com/123456/')
  })
  await test('partial visible terms are not saved when API denies access', async () => {
    apiStatus = 403
    await page.setContent('<title>Partial set</title><h2>Terms in this set (25)</h2><div class="SetPageTerm"><span class="SetPageTerm-termText">one</span><span class="SetPageTerm-definitionText">một</span></div>')
    await assert.rejects(fetchVocabViaPage(page, '123456'), { code: 'ACCESS_DENIED' })
    apiStatus = 200
    await page.goto('https://quizlet.com/123456/')
  })
  await test('page-level denial is not misreported as an API login failure', async () => {
    apiCalls = 0
    await page.setContent('<title>Access to this page has been denied</title>')
    await assert.rejects(fetchVocabViaPage(page, '123456'), { code: 'ACCESS_DENIED' })
    assert.equal(apiCalls, 0)
    await page.goto('https://quizlet.com/123456/')
  })
  await test('empty data sends only one API request and fails explicitly', async () => {
    empty = true; apiCalls = 0
    await assert.rejects(fetchVocabViaPage(page, '123456'), { code: 'EMPTY_DATA' })
    assert.equal(apiCalls, 1)
    empty = false
  })
  await test('failed navigation does not extract previous set data', async () => {
    await context.route('**/987654/', route => route.abort('failed'))
    const before = apiCalls
    await assert.rejects(fetchVocabViaPage(page, '987654'))
    assert.equal(apiCalls, before)
    await context.unroute('**/987654/')
  })
  await test('preview excludes recommendations and external links; includes over 30 visible recents', async () => {
    // A failed navigation can asynchronously commit Chrome's error document.
    await page.waitForURL('chrome-error://chromewebdata/', { timeout: 2000 }).catch(() => {})
    await page.goto('https://quizlet.com/latest')
    const anchors = Array.from({ length: 35 }, (_, i) => `<a href="https://quizlet.com/${123450 + i}/">Set ${i}</a>`).join('')
    await page.setContent(`<title>Recents</title><div aria-label="Jump back in">${anchors}<a href="https://example.com/888888/">External</a></div><section><a href="https://quizlet.com/999999/">Recommended</a></section>`)
    const sets = await scrapeSetsViaJumpBackIn(page)
    assert.equal(sets.length, 35)
    assert.equal(sets.some(s => ['888888', '999999'].includes(s.id)), false)
  })
  await test('worker rejects overlapping browser operations while ping remains responsive', async () => {
    const messages = []
    const worker = new IpcWorker({ browserManagerFactory: () => manager, onMessage: m => messages.push(m) })
    const init = worker.handleMessage(createIpcMessage('init', {}))
    await worker.handleMessage(createIpcMessage('fetchSets', {}))
    await worker.handleMessage(createIpcMessage('ping', {}))
    await init
    assert.equal(messages.some(m => m.type === 'error' && m.payload.code === 'BUSY'), true)
    assert.equal(messages.some(m => m.type === 'result' && m.payload.data === 'pong'), true)
  })
  await test('worker deduplicates IDs and stops entire batch on 429', async () => {
    const messages = []
    const worker = new IpcWorker({ browserManagerFactory: () => manager, onMessage: m => messages.push(m) })
    await worker.handleMessage(createIpcMessage('init', {}))
    apiStatus = 429; apiCalls = 0
    await worker.handleMessage(createIpcMessage('fetchBatch', { setIds: ['123456', '123456', '234567'], concurrency: 6 }))
    const result = messages.find(m => m.type === 'result' && m.payload.results)
    assert.equal(result.payload.results.length, 2)
    assert.equal(result.payload.results.every(r => r.status === 'error'), true)
    assert.equal(apiCalls, 1)
    apiStatus = 200
  })
  await test('worker honors headless init and returns a visibility fallback signal without polling hidden CAPTCHA', async () => {
    const messages = []
    let launchedOptions
    const worker = new IpcWorker({ browserManagerFactory: opts => { launchedOptions = opts; return manager }, onMessage: m => messages.push(m) })
    await worker.handleMessage(createIpcMessage('init', {headless:true}))
    assert.equal(launchedOptions.headless, true)
    assert.equal(launchedOptions.human, true)
    await page.setContent('<title>Just a moment</title><div id="challenge-form">Verify you are human</div>')
    const before = apiCalls
    await worker.handleMessage(createIpcMessage('fetchSets', {}))
    assert.equal(messages.some(m => m.type === 'error' && m.payload.code === 'HEADLESS_CHALLENGE'), true)
    await worker.handleMessage(createIpcMessage('fetchBatch', {setIds:['123456','234567']}))
    const result = messages.find(m => m.type === 'result' && m.payload.results)
    assert.equal(result.payload.results[0].errorCode, 'HEADLESS_CHALLENGE')
    assert.equal(result.payload.results.length, 2)
    assert.equal(apiCalls, before)
    await page.goto('https://quizlet.com/latest')
  })
} finally {
  await manager.close()
  await fs.rm(profile, { recursive: true, force: true })
}
