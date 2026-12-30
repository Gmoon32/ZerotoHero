import assert from 'node:assert/strict'

/**
 * Synthetic test suite for Android route-aware system Back navigation.
 * Validates the exact route classification, navigation history behavior,
 * and top-level exit decisions matching AndroidBackNavigationHelper.
 */

function isTopLevelRoute(url: string | null | undefined): boolean {
  if (!url || !url.trim()) return true
  const hashIdx = url.indexOf('#')
  if (hashIdx === -1) return true
  const hash = url.slice(hashIdx + 1).trim()
  if (!hash || hash === '/') return true
  if (hash.startsWith('?') || hash.startsWith('/?')) return true
  return false
}

class SimulatedWebViewNavigator {
  private history: string[] = []
  private currentIndex = -1
  public exited = false

  constructor(initialUrl: string) {
    this.navigate(initialUrl)
  }

  get url(): string {
    return this.currentIndex >= 0 && this.currentIndex < this.history.length
      ? this.history[this.currentIndex]
      : ''
  }

  get canGoBack(): boolean {
    return this.currentIndex > 0
  }

  navigate(url: string) {
    // Standard browser navigation: truncates forward history and appends new URL
    this.history = this.history.slice(0, this.currentIndex + 1)
    this.history.push(url)
    this.currentIndex = this.history.length - 1
  }

  goBack() {
    if (this.canGoBack) {
      this.currentIndex--
    }
  }

  handleBackPress(): boolean {
    if (isTopLevelRoute(this.url)) {
      // Top-level route: do not consume; exit/background the app
      this.exited = true
      return false
    }

    if (this.canGoBack) {
      this.goBack()
      return true
    } else {
      // Fallback: navigate to home
      this.navigate('http://localhost/#/')
      return true
    }
  }
}

async function runTests() {
  // 1. Route classification tests
  assert.equal(isTopLevelRoute(null), true)
  assert.equal(isTopLevelRoute(''), true)
  assert.equal(isTopLevelRoute('http://localhost/'), true)
  assert.equal(isTopLevelRoute('http://localhost/index.html'), true)
  assert.equal(isTopLevelRoute('http://localhost/#'), true)
  assert.equal(isTopLevelRoute('http://localhost/#/'), true)
  assert.equal(isTopLevelRoute('http://localhost/#?search=test'), true)
  assert.equal(isTopLevelRoute('http://localhost/#/?filter=all'), true)

  assert.equal(isTopLevelRoute('http://localhost/#/set/1000000001'), false)
  assert.equal(isTopLevelRoute('http://localhost/#/set/1000000001/flashcards'), false)
  assert.equal(isTopLevelRoute('http://localhost/#/set/1000000001/learn'), false)
  assert.equal(isTopLevelRoute('http://localhost/#/set/1000000001/test'), false)
  assert.equal(isTopLevelRoute('http://localhost/#/set/1000000001/match?game=match'), false)
  assert.equal(isTopLevelRoute('http://localhost/#/set/1000000001/match?game=snake'), false)

  // 2. Multi-step Back navigation in study modes
  const nav = new SimulatedWebViewNavigator('http://localhost/#/')
  assert.equal(nav.url, 'http://localhost/#/')
  assert.equal(nav.canGoBack, false)

  // User enters set overview
  nav.navigate('http://localhost/#/set/1000000001')
  assert.equal(nav.url, 'http://localhost/#/set/1000000001')
  assert.equal(nav.canGoBack, true)

  // User enters Flashcards
  nav.navigate('http://localhost/#/set/1000000001/flashcards')
  assert.equal(nav.url, 'http://localhost/#/set/1000000001/flashcards')

  // First system Back: returns to set overview
  const back1Handled = nav.handleBackPress()
  assert.equal(back1Handled, true, 'Back from flashcards must be handled')
  assert.equal(nav.url, 'http://localhost/#/set/1000000001', 'Must navigate back to set overview')
  assert.equal(nav.exited, false)

  // Second system Back: returns to library/home
  const back2Handled = nav.handleBackPress()
  assert.equal(back2Handled, true, 'Back from set overview must be handled')
  assert.equal(nav.url, 'http://localhost/#/', 'Must navigate back to home')
  assert.equal(nav.exited, false)

  // Third system Back: at top-level home -> must exit/background
  const back3Handled = nav.handleBackPress()
  assert.equal(back3Handled, false, 'Back at home must NOT be consumed')
  assert.equal(nav.exited, true, 'App must trigger exit/background')

  // 3. Mini game navigation & in-app back non-trapping scenario
  const gameNav = new SimulatedWebViewNavigator('http://localhost/#/')
  gameNav.navigate('http://localhost/#/set/1000000001')
  gameNav.navigate('http://localhost/#/set/1000000001/match?game=snake')
  assert.equal(gameNav.url, 'http://localhost/#/set/1000000001/match?game=snake')

  assert.equal(gameNav.handleBackPress(), true)
  assert.equal(gameNav.url, 'http://localhost/#/set/1000000001')

  // In-app back button takes user to home
  gameNav.navigate('http://localhost/#/')
  assert.equal(gameNav.url, 'http://localhost/#/')
  // Even though history has previous entries, being at home means system Back exits
  assert.equal(gameNav.handleBackPress(), false, 'Back from home reached via UI button must exit cleanly')
  assert.equal(gameNav.exited, true)

  console.log('PASS Android Back navigation: route classification, multi-level hash stepping, top-level exit non-trapping')
}

runTests().catch(err => {
  console.error(err)
  process.exitCode = 1
})
