// Loaded only by the sidecar test. Exercise the packaged worker and real Chrome
// with a temporary profile and synthetic responses instead of a live account.
const { appendFileSync, existsSync } = require('node:fs')
const { basename, dirname, join } = require('node:path')
const assert = require('node:assert/strict')

if (basename(process.argv[1]) === 'worker.cjs') {
  const { chromium } = require(join(dirname(process.argv[1]), 'node_modules/playwright'))
  const launch = chromium.launchPersistentContext.bind(chromium)
  const dir = process.env.ZTH_STORE_DIR
  const record = (line) => appendFileSync(join(dir, 'browser.log'), line + '\n')
  chromium.launchPersistentContext = async (profile, options) => {
    assert.equal(profile, join(dir, '@quizlet', 'desktop-real-chrome'))
    const context = await launch(profile, options)
    const mode = options.headless ? 'hidden' : 'visible'
    record('open ' + mode)
    context.once('close', () => record('close ' + mode))
    process.once('exit', () => record('exit ' + mode))
    await context.route('**/*', route => {
      const path = new URL(route.request().url()).pathname
      if (path.includes('/webapi/')) {
        const item = { media: [{ plainText: 'tea' }, { plainText: 'trà' }] }
        const body = JSON.stringify({ responses: [{ models: { studiableItem: [item] } }] })
        return route.fulfill({ contentType: 'application/json', body })
      }
      let body = '<title>Vocabulary</title><header class="SiteHeader">Quizlet</header>' +
        '<div aria-label="Jump back in"><a href="https://quizlet.com/123456/">Food</a></div>'
      if (options.headless && path === '/latest' && existsSync(join(dir, 'verify-preview'))) {
        body = '<title>Just a moment</title><div id="challenge-form">Verify you are human</div>'
      } else if (options.headless && path.includes('/123456/')) {
        body = '<title>Access to this page has been denied</title>'
      }
      return route.fulfill({ contentType: 'text/html', body })
    })
    return context
  }
}
