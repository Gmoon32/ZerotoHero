import assert from 'node:assert/strict'
import vm from 'node:vm'
import { AndroidScraper, quizletSetId, recentsSnapshot, type QuizletWebView } from '../apps/mobile/src/androidScraper'
import { createMobileProvider } from '../apps/mobile/src/mobileProvider'
import type { MobileScraper } from '../apps/mobile/src/mobileScraper'
import { CapacitorSetStore } from '../packages/data/src/CapacitorSetStore'
import type { SetData } from '@zerotohero/shared'
import { vocabularySnapshot } from '../packages/sync-engine/src/fetcher/page-data'
import { verifySyncResult } from './fixtures/verify-sync.mjs'

const id = '1234567'
class Fixture implements QuizletWebView {
  closed = 0
  opens = 0
  apiStatus = 200
  apiItems: unknown[] = [{ term: 'one', definition: 'một' }]
  embedded = true
  otherSet = false
  localized = false
  blocked = false
  deferred?: () => void
  onVerification?: () => Promise<{ resumed: boolean }> | { resumed: boolean }
  async open() { this.opens++ }
  async navigate() {}
  async close() { this.closed++ }
  async logout() {}
  async waitForUserVerification() {
    if (this.onVerification) return this.onVerification()
    return { resumed: true }
  }
  async evaluate({ script }: { script: string }) {
    if (this.deferred) await new Promise<void>(resolve => { this.deferred = resolve })
    if (script.includes('snapshot:')) return { value: JSON.stringify({
      url: `https://quizlet.com/${this.localized ? 'vn/' : ''}${this.otherSet ? '7654321' : id}/`, blocked: this.blocked,
      snapshot: { candidates: [{ id, total: 1, title: 'Numbers', items: this.embedded ? this.apiItems : [] }] },
    }) }
    if (script.includes('fetch(')) return { value: 'true' }
    if (script.includes('__zthVocab')) return { value: JSON.stringify({ status: this.apiStatus, items: this.apiItems }) }
    // Execute the actual serialized account/recents scripts without browser globals from the app.
    const state = { props: { pageProps: { dehydratedReduxStateKey: { core: { user: { id: 42, username: 'fixture' } } } } } }
    const link = { href: `https://quizlet.com/${id}/`, innerText: 'Numbers', closest: () => null, getAttribute: () => null }
    const root = { getAttribute: () => 'Jump back in', querySelectorAll: () => [link] }
    const value = vm.runInNewContext(script, {
      URL, location: { href: 'https://quizlet.com/latest' }, window: {},
      document: { title: this.blocked ? 'Just a moment...' : '', body: {innerText: ''}, querySelector: () => ({ textContent: JSON.stringify(state) }), querySelectorAll: (selector: string) => selector === '[aria-label]' ? [root] : [] },
    })
    return { value: JSON.stringify(value) }
  }
}
async function main() {
const serializedSnapshot = vm.runInNewContext(`(${vocabularySnapshot.toString()})()`, {
  window: {}, document: { body: { innerText: 'Terms in this set (1)' }, querySelector: () => ({ textContent: JSON.stringify({props:{pageProps:{dehydratedReduxStateKey:{studyModesCommon:{studiableData:{studiableContainer:{id,numTerms:1,title:'Numbers'},studiableItems:[{term:'one',definition:'một'}]}}}}}}) }) },
})
assert.equal(serializedSnapshot.candidates[0].id, id)
assert.equal(serializedSnapshot.visibleCount, 1)
assert.equal(quizletSetId(`https://quizlet.com/${id}-flash-cards/`), id)
assert.equal(quizletSetId('https://quizlet.com/vn/1000000001/example-reading-flash-cards/?i=example&x=test'), '1000000001')
assert.equal(quizletSetId(`https://quizlet.com/en-gb/${id}/`), id)
for (const url of [`https://quizlet.com.evil/${id}/`, `http://quizlet.com/${id}/`, 'javascript:alert(1)', `https://@quizlet.com/${id}/`, `https://user:pass@quizlet.com/${id}/`]) assert.throws(() => quizletSetId(url))
const view = new Fixture()
const scraper = new AndroidScraper(view)
const blockedView = new Fixture()
blockedView.blocked = true
blockedView.waitForUserVerification = undefined // test fallback path
await assert.rejects(new AndroidScraper(blockedView, 50).fetchVocab(id), error => error.code === 'CAPTCHA_GATE_TIMEOUT')
assert.equal(blockedView.closed, 1)

// Deterministic verification handoff tests:
// 1. Successful resume after user verification
const handoffView = new Fixture()
handoffView.blocked = true
handoffView.onVerification = () => { handoffView.blocked = false; return { resumed: true } }
const handoffResult = await new AndroidScraper(handoffView, 2000).fetchVocab(id)
assert.equal(handoffResult.status, 'ready')
assert.equal(handoffResult.data?.cards.length, 1)

// 2. Button press must NEVER be treated as successful verification if challenge is still active
const stillBlockedView = new Fixture()
stillBlockedView.blocked = true
stillBlockedView.onVerification = () => ({ resumed: true })
await assert.rejects(new AndroidScraper(stillBlockedView, 2000).fetchVocab(id), error => error.code === 'CAPTCHA_GATE_TIMEOUT')

// 3. Re-check origin/ID after resume (reject unexpected redirects)
const redirectView = new Fixture()
redirectView.blocked = true
redirectView.onVerification = () => { redirectView.blocked = false; redirectView.otherSet = true; return { resumed: true } }
await assert.rejects(new AndroidScraper(redirectView, 2000).fetchVocab(id), /khác/)

// 4. Cancellation during handoff rejects cleanly with cancellation error
const cancelView = new Fixture()
cancelView.blocked = true
let triggerHandoffCancel!: () => void
cancelView.onVerification = () => new Promise<{ resumed: boolean }>((_, reject) => {
  triggerHandoffCancel = () => reject(new Error('Quizlet session closed'))
})
const cancelScraper = new AndroidScraper(cancelView, 5000)
const pendingHandoff = cancelScraper.fetchVocab(id)
await new Promise(resolve => setTimeout(resolve, 20))
await cancelScraper.cancel()
triggerHandoffCancel()
await assert.rejects(pendingHandoff, /huỷ/)

// 5. Verification timeout produces CAPTCHA_GATE_TIMEOUT
const timeoutView = new Fixture()
timeoutView.blocked = true
timeoutView.onVerification = () => Promise.reject(new Error('Hết thời gian chờ người dùng xác minh Quizlet'))
await assert.rejects(new AndroidScraper(timeoutView, 50).fetchVocab(id), error => error.code === 'CAPTCHA_GATE_TIMEOUT')

// --- Shared Challenge-Aware Handoff Fixtures for Poll Operations (fetchSets, openLogin, getLoginStatus) ---
// 6. fetchSets() challenge handoff: resumes successfully after user verification
const fetchSetsHandoffView = new Fixture()
fetchSetsHandoffView.blocked = true
let fetchSetsVerificationCalled = false
fetchSetsHandoffView.onVerification = () => {
  fetchSetsVerificationCalled = true
  fetchSetsHandoffView.blocked = false
  return { resumed: true }
}
const setsHandoffResult = await new AndroidScraper(fetchSetsHandoffView, 2000).fetchSets()
assert.ok(fetchSetsVerificationCalled, 'fetchSets must call waitForUserVerification when challenged')
assert.equal(setsHandoffResult.length, 1)
assert.equal(setsHandoffResult[0].id, id)

// 7. fetchSets() button press must NEVER be treated as successful verification if challenge is still active
const fetchSetsStillBlockedView = new Fixture()
fetchSetsStillBlockedView.blocked = true
fetchSetsStillBlockedView.onVerification = () => ({ resumed: true })
await assert.rejects(new AndroidScraper(fetchSetsStillBlockedView, 2000).fetchSets(), error => error.code === 'CAPTCHA_GATE_TIMEOUT')

// 8. fetchSets() redirects outside Quizlet rejected on resume
const fetchSetsRedirectView = new Fixture()
fetchSetsRedirectView.blocked = true
fetchSetsRedirectView.evaluate = async ({ script }: { script: string }) => {
  if (fetchSetsRedirectView.blocked) {
    return { value: JSON.stringify({ blocked: true, url: 'https://quizlet.com/latest', value: null }) }
  }
  return { value: JSON.stringify({ blocked: false, url: 'https://evil.com/phish', value: null }) }
}
fetchSetsRedirectView.onVerification = () => { fetchSetsRedirectView.blocked = false; return { resumed: true } }
await assert.rejects(new AndroidScraper(fetchSetsRedirectView, 2000).fetchSets(), /chuyển sang địa chỉ khác/)

// 9. openLogin() actionable handoff: Continue button triggers verification call and returns user
class LoginPromptView extends Fixture {
  userLoggedIn = false
  async evaluate({ script }: { script: string }) {
    if (!this.userLoggedIn) {
      return { value: JSON.stringify({ blocked: false, url: 'https://quizlet.com/login', value: null }) }
    }
    return { value: JSON.stringify({ blocked: false, url: 'https://quizlet.com/login', value: { id: 42, username: 'fixture' } }) }
  }
}
const loginHandoffView = new LoginPromptView()
let loginVerificationCalled = false
loginHandoffView.onVerification = () => {
  loginVerificationCalled = true
  loginHandoffView.userLoggedIn = true
  return { resumed: true }
}
const loginResult = await new AndroidScraper(loginHandoffView, 2000).openLogin()
assert.ok(loginVerificationCalled, 'openLogin must establish actionable handoff with waitForUserVerification')
assert.equal(loginResult.user?.username, 'fixture')

// 10. openLogin() never fakes auth when user is unauthenticated on resume
class UnauthenticatedLoginView extends Fixture {
  evaluateCalls = 0
  async evaluate({ script }: { script: string }) {
    this.evaluateCalls++
    if (this.evaluateCalls <= 2) {
      return { value: JSON.stringify({ blocked: false, url: 'https://quizlet.com/login', value: null }) }
    }
    return { value: JSON.stringify({ blocked: false, url: 'https://quizlet.com/login', value: { username: 'late_user' } }) }
  }
}
const unauthView = new UnauthenticatedLoginView()
unauthView.onVerification = () => ({ resumed: true })
const unauthLogin = await new AndroidScraper(unauthView, 2000).openLogin()
assert.equal(unauthLogin.user?.username, 'late_user', 'openLogin must continue polling and never return fake auth on premature resume')

// 11. getLoginStatus() challenge handoff: rejects if challenge remains active
const getLoginStatusBlockedView = new Fixture()
getLoginStatusBlockedView.blocked = true
getLoginStatusBlockedView.onVerification = () => ({ resumed: true })
await assert.rejects(new AndroidScraper(getLoginStatusBlockedView, 2000).getLoginStatus(), error => error.code === 'CAPTCHA_GATE_TIMEOUT')
assert.equal((await scraper.openLogin()).user?.username, 'fixture')
assert.equal((await scraper.fetchSets())[0].id, id)
const preview = await scraper.fetchBatch({ previewOnly: true })
assert.equal(preview.results.length, 0)
const batch = await scraper.fetchBatch({ setIds: [id] })
assert.equal(batch.results[0].cards[0].definition, 'một')
assert.equal(batch.vocabs.get(id)?.status, 'ready')
view.localized = true
assert.equal((await scraper.fetchVocab(id)).status, 'ready', 'localized redirects must retain the requested set identity')
view.localized = false
view.otherSet = true
await assert.rejects(scraper.fetchVocab(id), /khác/)
view.otherSet = false
view.embedded = false
for (const status of [401, 403, 429]) {
  view.apiStatus = status
  await assert.rejects(scraper.fetchVocab(id), /hết hạn|403|429/)
}
view.apiStatus = 200
view.apiItems = Array.from({ length: 1000 }, () => ({ term: 'a', definition: 'b' }))
await assert.rejects(scraper.fetchVocab(id), /1000/)
view.apiItems = [{ term: 'one', definition: 'một' }]
assert.equal((await scraper.fetchVocab(id)).data?.cards.length, 1)
view.deferred = () => {}
const pending = scraper.fetchVocab(id)
await new Promise(resolve => setTimeout(resolve, 10))
await assert.rejects(scraper.fetchSets(), /đang chạy/)
await scraper.cancel()
view.deferred!()
await assert.rejects(pending, /huỷ/)
assert.ok(view.closed >= view.opens)
let releaseHydration!: () => void
let saves = 0
const fakeStore = {
  readAllAsync: () => new Promise<void>(resolve => { releaseHydration = resolve }),
  save: () => { saves++ }, get: () => null,
} as unknown as CapacitorSetStore
const provider = createMobileProvider({store: fakeStore, scraper: {
  openLogin: async () => ({}), fetchSets: async () => [], fetchBatch: async () => ({sets:[],vocabs:new Map(),results:[],blockedIds:[]}),
  fetchSet: async () => ({status:'error'}), cancel: async () => {},
  fetchVocab: async () => ({status:'ready',data:{id,title:'Numbers',sourceUrl:`https://quizlet.com/${id}/`,cards:[{term:'one',definition:'một'}],fetchedAt:new Date().toISOString()}}),
}})
const lateSave = provider.fetchHocPhanVocab!(id)
await provider.cancelSync!()
releaseHydration()
await assert.rejects(lateSave, /huỷ/)
assert.equal(saves, 0, 'cancel during hydration must prevent persistence')

// --- recentsSnapshot Production & Timing Fixtures ---
const runSnapshot = (docOverrides: Record<string, unknown> = {}) => {
  return vm.runInNewContext(`(${recentsSnapshot.toString()})()`, {
    URL,
    location: { href: 'https://quizlet.com/latest' },
    document: {
      title: 'Quizlet',
      readyState: 'complete',
      querySelector: (sel: string) => {
        if (sel === '#__NEXT_DATA__') return { textContent: '{"props":{}}' }
        return null
      },
      querySelectorAll: () => [],
      ...docOverrides,
    },
  })
}

// 1. Delayed missing root with __NEXT_DATA__ & readyState 'complete' -> must return null (NEVER infer [] from readiness)
const delayedMissingRoot = runSnapshot({
  readyState: 'complete',
  querySelector: (sel: string) => (sel === '#__NEXT_DATA__' ? { textContent: '{"props":{}}' } : null),
  querySelectorAll: () => [],
})
assert.equal(delayedMissingRoot, null, 'Missing roots must return null even when __NEXT_DATA__ and readyState complete exist')

// 2. Root skeleton with no links -> must return null (keep polling, never infer empty)
const skeletonRoot = {
  getAttribute: (attr: string) => (attr === 'aria-label' ? 'Jump back in' : null),
  querySelectorAll: () => [],
  querySelector: () => null,
}
const skeletonResult = runSnapshot({
  querySelectorAll: (sel: string) => (sel === '[aria-label]' ? [skeletonRoot] : []),
})
assert.equal(skeletonResult, null, 'Root skeleton with no links must return null to allow hydration')

// 3. Later real links -> returns parsed RemoteSet[]
const realLink = {
  href: 'https://quizlet.com/1000000002/example-listening-flash-cards/',
  innerText: 'IELTS LISTENING TEST 9',
  closest: () => ({ querySelector: () => ({ textContent: 'IELTS LISTENING TEST 9' }) }),
  getAttribute: () => null,
}
const hydratedRoot = {
  getAttribute: (attr: string) => (attr === 'aria-label' ? 'Jump back in' : null),
  querySelectorAll: (sel: string) => (sel === 'a[href]' ? [realLink] : []),
  querySelector: () => null,
}
const hydratedResult = runSnapshot({
  querySelectorAll: (sel: string) => (sel === '[aria-label]' ? [hydratedRoot] : []),
})
assert.ok(Array.isArray(hydratedResult), 'Hydrated root must return RemoteSet array')
assert.equal(hydratedResult.length, 1)
assert.equal(hydratedResult[0].id, '1000000002')
assert.equal(hydratedResult[0].title, 'IELTS LISTENING TEST 9')

// 4. Unrelated global/root generic empty-state does NOT resolve empty recents -> returns null
const unrelatedEmpty = runSnapshot({
  querySelector: (sel: string) => (sel.includes('empty') ? { tagName: 'DIV' } : null),
  querySelectorAll: () => [],
})
assert.equal(unrelatedEmpty, null, 'Unrelated global generic empty-state must NOT resolve empty recents (must return null)')

// 5. Root skeleton with zero recognized links does NOT resolve empty -> returns null
const emptyInsideRoot = {
  getAttribute: (attr: string) => (attr === 'aria-label' ? 'Jump back in' : null),
  querySelectorAll: () => [],
  querySelector: (sel: string) => (sel.includes('empty') ? { tagName: 'DIV' } : null),
}
const emptyRootResult = runSnapshot({
  querySelectorAll: (sel: string) => (sel === '[aria-label]' ? [emptyInsideRoot] : []),
})
assert.equal(emptyRootResult, null, 'Root skeleton with zero recognized links must return null to continue polling')

// 6. Preservation of Jump back in parsing: recommendations must NOT be imported
const recommendedLink = {
  href: 'https://quizlet.com/9999999/recommended-set/',
  innerText: 'Recommended Set',
  closest: () => null,
  getAttribute: () => null,
}
const recommendedRoot = {
  getAttribute: (attr: string) => (attr === 'aria-label' ? 'Recommended for you' : null),
  querySelectorAll: () => [recommendedLink],
  querySelector: () => null,
}
const recommendedResult = runSnapshot({
  querySelectorAll: (sel: string) => (sel === '[aria-label]' ? [recommendedRoot] : []),
})
assert.equal(recommendedResult, null, 'Recommendations must not be imported as recents')

// 7. End-to-end delayed hydration in AndroidScraper.fetchSets()
let pollStep = 0
class DelayedHydrationView implements QuizletWebView {
  async open() {}
  async navigate() {}
  async close() {}
  async logout() {}
  async evaluate({ script }: { script: string }) {
    if (script.includes('recentsSnapshot')) {
      pollStep++
      if (pollStep === 1) {
        // Step 1: Delayed missing root + __NEXT_DATA__ + readyState complete
        return { value: 'null' }
      }
      if (pollStep === 2) {
        // Step 2: Skeleton root with 0 links
        return { value: 'null' }
      }
      // Step 3: Real links rendered
      return {
        value: JSON.stringify([
          { id: '1000000002', title: 'IELTS LISTENING TEST 9', url: 'https://quizlet.com/1000000002/', termCount: 0 },
        ]),
      }
    }
    return { value: 'null' }
  }
}
const delayedView = new DelayedHydrationView()
const delayedScraper = new AndroidScraper(delayedView, 5000)
const delayedSets = await delayedScraper.fetchSets()
assert.equal(delayedSets.length, 1)
assert.equal(delayedSets[0].id, '1000000002')
assert.ok(pollStep >= 3, 'fetchSets must poll through delayed missing root and skeleton before settling with real links')

// --- Freshness Guard Tests (reject cached unchanged, reject preview-only, enforce completeness) ---
const preRun = Date.now()
const oldTimestamp = new Date(preRun - 3600_000).toISOString()
const freshTimestamp = new Date(preRun + 500).toISOString()

// Guard 1: Reject preview-only / no-sync
const previewOnlyResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: oldTimestamp,
  syncedResult: null,
  postSyncSet: null,
})
assert.equal(previewOnlyResult.pass, false)
assert.equal(previewOnlyResult.status, 'unverified')

// Guard 2: Reject unchanged cached ready (previousFetchedAt === newFetchedAt)
const cachedUnchangedResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: oldTimestamp,
  syncedResult: {
    status: 'ready',
    data: {
      id: '1000000002',
      title: 'IELTS',
      cards: [{ term: 'term1', definition: 'def1' }],
      fetchedAt: oldTimestamp,
    },
  },
  postSyncSet: {
    id: '1000000002',
    title: 'IELTS',
    cards: [{ term: 'term1', definition: 'def1' }],
    fetchedAt: oldTimestamp,
  },
})
assert.equal(cachedUnchangedResult.pass, false)
assert.equal(cachedUnchangedResult.status, 'cached_unchanged')
assert.match(cachedUnchangedResult.note || '', /unchanged cached ready/i)

// Guard 3: Reject stale timestamp older than syncStart
const staleResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: null,
  syncedResult: {
    status: 'ready',
    data: {
      id: '1000000002',
      title: 'IELTS',
      cards: [{ term: 'term1', definition: 'def1' }],
      fetchedAt: new Date(preRun - 50_000).toISOString(),
    },
  },
  postSyncSet: {
    id: '1000000002',
    title: 'IELTS',
    cards: [{ term: 'term1', definition: 'def1' }],
    fetchedAt: new Date(preRun - 50_000).toISOString(),
  },
})
assert.equal(staleResult.pass, false)
assert.equal(staleResult.status, 'stale_timestamp')

// Guard 4: Reject empty cards
const emptyCardsResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: oldTimestamp,
  syncedResult: {
    status: 'ready',
    data: { id: '1000000002', title: 'IELTS', cards: [], fetchedAt: freshTimestamp },
  },
  postSyncSet: { id: '1000000002', title: 'IELTS', cards: [], fetchedAt: freshTimestamp },
})
assert.equal(emptyCardsResult.pass, false)
assert.equal(emptyCardsResult.status, 'empty_cards')

// Guard 5: Reject store count mismatch
const countMismatchResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: oldTimestamp,
  syncedResult: {
    status: 'ready',
    data: {
      id: '1000000002',
      title: 'IELTS',
      cards: [
        { term: 't1', definition: 'd1' },
        { term: 't2', definition: 'd2' },
      ],
      fetchedAt: freshTimestamp,
    },
  },
  postSyncSet: {
    id: '1000000002',
    title: 'IELTS',
    cards: [{ term: 't1', definition: 'd1' }],
    fetchedAt: freshTimestamp,
  },
})
assert.equal(countMismatchResult.pass, false)
assert.equal(countMismatchResult.status, 'card_count_mismatch')

// Guard 6: Reject error / failed status honestly
const failedResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: oldTimestamp,
  syncedResult: { status: 'error', error: 'Quizlet 403 Forbidden' },
  postSyncSet: null,
})
assert.equal(failedResult.pass, false)
assert.equal(failedResult.status, 'error')

// Guard 7: Accept genuine fresh refetch with new timestamp relative to pre-run
const validFreshResult = verifySyncResult({
  syncStart: preRun,
  previousFetchedAt: oldTimestamp,
  syncedResult: {
    status: 'ready',
    data: {
      id: '1000000002',
      title: 'IELTS',
      cards: [{ term: 'term1', definition: 'def1' }],
      fetchedAt: freshTimestamp,
    },
  },
  postSyncSet: {
    id: '1000000002',
    title: 'IELTS',
    cards: [{ term: 'term1', definition: 'def1' }],
    fetchedAt: freshTimestamp,
  },
})
assert.equal(validFreshResult.pass, true)
assert.equal(validFreshResult.status, 'ready')
assert.equal(validFreshResult.newFetchedAt, freshTimestamp)
assert.equal(validFreshResult.cardCount, 1)

// =========================================================================
// Suite A: Production-Flow Single Outstanding Native Wait Tests
// =========================================================================
console.log('Testing Single Outstanding Native Wait & Actionable Handoff Flow...')

class ControlledNativeWaitView implements QuizletWebView {
  public closed = 0
  public opens = 0
  public waitCalls: Array<{ timeoutMs?: number }> = []
  public evaluateCalls: Array<{ script: string }> = []
  public pendingResolvers: Array<{ resolve: (v: { resumed: boolean }) => void; reject: (err: any) => void }> = []
  public currentUrl = 'https://quizlet.com/latest'
  public blocked = false
  public scriptValue: any = null

  async open() { this.opens++ }
  async navigate(opts: { url: string }) { this.currentUrl = opts.url }
  async close() {
    this.closed++
    while (this.pendingResolvers.length > 0) {
      const p = this.pendingResolvers.shift()!
      p.reject(new Error('Quizlet session closed'))
    }
  }
  async logout() {}

  async waitForUserVerification(opts?: { timeoutMs?: number }): Promise<{ resumed: boolean }> {
    if (this.pendingResolvers.length > 0) {
      throw new Error('Verification wait already pending')
    }
    this.waitCalls.push(opts || {})
    return new Promise((resolve, reject) => {
      this.pendingResolvers.push({ resolve, reject })
    })
  }

  async evaluate({ script }: { script: string }): Promise<{ value: string }> {
    this.evaluateCalls.push({ script })
    const isBlocked = this.blocked
    const val = isBlocked ? null : this.scriptValue
    return {
      value: JSON.stringify({
        blocked: isBlocked,
        value: val,
        url: this.currentUrl,
      }),
    }
  }

  resolveActiveWait(val: { resumed: boolean }) {
    assert.ok(this.pendingResolvers.length > 0, 'Must have an active pending wait to resolve')
    const p = this.pendingResolvers.shift()!
    p.resolve(val)
  }

  rejectActiveWait(err: any) {
    assert.ok(this.pendingResolvers.length > 0, 'Must have an active pending wait to reject')
    const p = this.pendingResolvers.shift()!
    p.reject(err)
  }
}

// 1. Proving 1-click 1-recheck / success: single Continue click resolves without second native wait
{
  const view1 = new ControlledNativeWaitView()
  view1.currentUrl = 'https://quizlet.com/login'
  view1.blocked = false
  view1.scriptValue = null
  const scraper1 = new AndroidScraper(view1, 10_000)
  const loginPromise = scraper1.openLogin()

  // Wait for actionable handoff to register in waitForUserVerification
  await new Promise(r => setTimeout(r, 60))
  assert.equal(view1.waitCalls.length, 1, 'Actionable handoff must initiate exactly 1 native wait')

  // User clicks Continue on visible native dialog once
  view1.scriptValue = { username: 'winter_study', name: 'Winter Study' }
  view1.resolveActiveWait({ resumed: true })

  const loginRes = await loginPromise
  assert.equal(loginRes.user?.username, 'winter_study')
  assert.equal(view1.waitCalls.length, 1, '1 click 1 recheck: must NEVER call waitForUserVerification a second time')
}

// 2. Challenge emerges during pending wait: reused without collision (only 1 wait total)
{
  const view2 = new ControlledNativeWaitView()
  view2.currentUrl = 'https://quizlet.com/latest'
  view2.blocked = false
  view2.scriptValue = null
  const scraper2 = new AndroidScraper(view2, 10_000)
  const fetchSetsPromise = scraper2.fetchSets()

  await new Promise(r => setTimeout(r, 60))
  assert.equal(view2.waitCalls.length, 1, 'Initial wait registered')

  // Challenge emerges while pending wait is already active
  view2.blocked = true
  // Let a poll tick happen where evaluate observes blocked: true
  await new Promise(r => setTimeout(r, 600))
  assert.equal(view2.waitCalls.length, 1, 'Challenge emerging while wait active must NOT start a second native wait (no collision)')

  // User solves CF challenge and clicks Continue
  view2.blocked = false
  view2.scriptValue = [{ id: '1000000001', title: 'IELTS READING', url: 'https://quizlet.com/1000000001/', termCount: 67 }]
  view2.resolveActiveWait({ resumed: true })

  const sets = await fetchSetsPromise
  assert.equal(sets.length, 1)
  assert.equal(sets[0].id, '1000000001')
  assert.equal(view2.waitCalls.length, 1, 'Single wait reused cleanly from start to finish')
}

// 3. False / cancel / timeout: no extra wait, rejects promptly
{
  // 3a. resumed: false rejects promptly with CAPTCHA_GATE_TIMEOUT without extra wait
  const view3a = new ControlledNativeWaitView()
  view3a.blocked = true
  const scraper3a = new AndroidScraper(view3a, 10_000)
  const p3a = scraper3a.fetchSets()
  await new Promise(r => setTimeout(r, 60))
  assert.equal(view3a.waitCalls.length, 1)
  view3a.resolveActiveWait({ resumed: false })
  await assert.rejects(p3a, (err: any) => err.code === 'CAPTCHA_GATE_TIMEOUT')
  assert.equal(view3a.waitCalls.length, 1, 'resumed: false must not open extra wait')

  // 3b. timeout rejects promptly with CAPTCHA_GATE_TIMEOUT without extra wait
  const view3b = new ControlledNativeWaitView()
  view3b.blocked = true
  const scraper3b = new AndroidScraper(view3b, 10_000)
  const p3b = scraper3b.fetchSets()
  await new Promise(r => setTimeout(r, 60))
  assert.equal(view3b.waitCalls.length, 1)
  view3b.rejectActiveWait(new Error('Hết thời gian chờ người dùng xác minh Quizlet'))
  await assert.rejects(p3b, (err: any) => err.code === 'CAPTCHA_GATE_TIMEOUT')
  assert.equal(view3b.waitCalls.length, 1, 'timeout must not open extra wait')

  // 3c. cancel rejects promptly with cancellation error
  const view3c = new ControlledNativeWaitView()
  view3c.blocked = true
  const scraper3c = new AndroidScraper(view3c, 10_000)
  const p3c = scraper3c.fetchSets()
  await new Promise(r => setTimeout(r, 60))
  assert.equal(view3c.waitCalls.length, 1)
  await scraper3c.cancel()
  await assert.rejects(p3c, /huỷ|closed/i)
  assert.equal(view3c.waitCalls.length, 1, 'cancel must not open extra wait')
}

// 4. Origin change on resume rejects promptly (prevents phishing / fake data)
{
  const view4 = new ControlledNativeWaitView()
  view4.currentUrl = 'https://quizlet.com/login'
  view4.blocked = true
  const scraper4 = new AndroidScraper(view4, 10_000)
  const p4 = scraper4.openLogin()
  await new Promise(r => setTimeout(r, 60))
  view4.currentUrl = 'https://evil-phishing.com/login'
  view4.resolveActiveWait({ resumed: true })
  await assert.rejects(p4, /địa chỉ khác/i)
}

// 5. Cancel generation / late resume cannot fakeauth or save
{
  const view5 = new ControlledNativeWaitView()
  view5.currentUrl = 'https://quizlet.com/login'
  view5.blocked = false
  view5.scriptValue = null
  const scraper5 = new AndroidScraper(view5, 10_000)
  const p5 = scraper5.openLogin()
  await new Promise(r => setTimeout(r, 60))
  assert.equal(view5.waitCalls.length, 1)
  await scraper5.cancel()
  // Old wait resolves late after cancellation
  view5.scriptValue = { username: 'unauthorized_late_user' }
  await assert.rejects(p5, /huỷ|closed/i)
}

// 6. Native pending wait cleanup on normal exit (no hanging unhandled rejection)
{
  const view6 = new ControlledNativeWaitView()
  view6.currentUrl = 'https://quizlet.com/login'
  view6.blocked = false
  view6.scriptValue = null
  const scraper6 = new AndroidScraper(view6, 10_000)
  const p6 = scraper6.openLogin()
  await new Promise(r => setTimeout(r, 60))
  assert.equal(view6.waitCalls.length, 1)

  // Normal evaluate returns data before wait is resolved
  view6.scriptValue = { username: 'normal_poll_winner' }
  await new Promise(r => setTimeout(r, 600))
  const res6 = await p6
  assert.equal(res6.user?.username, 'normal_poll_winner')
  assert.equal(view6.closed, 1)
}

// =========================================================================
// Suite B: CapacitorSetStore Refetch Metadata & Persistence Lifecycle Tests
// =========================================================================
console.log('Testing CapacitorSetStore Refetch Metadata & Persistence Lifecycle...')

// Ensure in-memory localStorage polyfill for Node.js test environment
if (typeof (globalThis as any).localStorage === 'undefined') {
  const memMap = new Map<string, string>()
  const mockStorage: Storage = {
    getItem: (key: string) => memMap.get(key) ?? null,
    setItem: (key: string, val: string) => { memMap.set(key, String(val)) },
    removeItem: (key: string) => { memMap.delete(key) },
    clear: () => { memMap.clear() },
    key: (index: number) => Array.from(memMap.keys())[index] ?? null,
    get length() { return memMap.size },
  }
  ;(globalThis as any).localStorage = mockStorage
}

const customStoreKey = `custom_test_store_${Date.now()}`
const customStore = new CapacitorSetStore(customStoreKey)

// 1. Initial save of set with initial fetchedAt
const initialFetchedAt = '2026-11-14T01:00:00.000Z'
const setA: SetData = {
  id: 'set_1000000002',
  title: 'IELTS LISTENING TEST 9',
  sourceUrl: 'https://quizlet.com/1000000002/',
  cards: [
    { term: 'lecture', definition: 'bài giảng', starred: false },
    { term: 'assignment', definition: 'bài tập', starred: true },
  ],
  author: 'Teacher',
  origin: 'quizlet',
  fetchedAt: initialFetchedAt,
}
customStore.save(setA)
assert.equal(customStore.get(setA.id)?.fetchedAt, initialFetchedAt)
assert.equal(customStore.list()[0]?.fetchedAt, initialFetchedAt)
const hydrated1 = await customStore.readAllAsync()
assert.equal(hydrated1.find(s => s.id === setA.id)?.fetchedAt, initialFetchedAt)

// 2. Refetch unchanged content with NEW fetchedAt: must persist new timestamp through canonical save
const refetchedTimestamp = '2026-11-14T07:45:00.000Z'
const refetchedSetA: SetData = {
  ...setA,
  fetchedAt: refetchedTimestamp,
}
customStore.save(refetchedSetA)
assert.equal(customStore.get(setA.id)?.fetchedAt, refetchedTimestamp, 'Refetch with identical cards but new fetchedAt must update store.get()')
assert.equal(customStore.list().find(s => s.id === setA.id)?.fetchedAt, refetchedTimestamp, 'Refetch must update store.list()')
const hydrated2 = await customStore.readAllAsync()
assert.equal(hydrated2.find(s => s.id === setA.id)?.fetchedAt, refetchedTimestamp, 'Refetch must update readAllAsync() snapshot')

// 3. True no-op when fetchedAt is identical
customStore.save(refetchedSetA)
assert.equal(customStore.get(setA.id)?.fetchedAt, refetchedTimestamp)

// 4. Ordered mirror & lifecycle mutations retention
// 4a. updateSetTitle retains fetchedAt
await customStore.updateSetTitle(setA.id, 'IELTS LISTENING 9 (Đã đổi tên)')
assert.equal(customStore.get(setA.id)?.title, 'IELTS LISTENING 9 (Đã đổi tên)')
assert.equal(customStore.get(setA.id)?.fetchedAt, refetchedTimestamp, 'updateSetTitle must preserve fetchedAt')

// 4b. updateCardStarred retains fetchedAt
customStore.updateCardStarred(setA.id, 0, true)
assert.equal(customStore.get(setA.id)?.cards[0].starred, true)
assert.equal(customStore.get(setA.id)?.fetchedAt, refetchedTimestamp, 'updateCardStarred must preserve fetchedAt')

// 4c. save(newSet) preserves order and existing sets (list() sorts descending by fetchedAt: newest first)
const setB: SetData = {
  id: 'set_1000000001',
  title: 'IELTS READING TEST 10',
  sourceUrl: 'https://quizlet.com/1000000001/',
  cards: [{ term: 'reading', definition: 'bài đọc' }],
  origin: 'quizlet',
  fetchedAt: '2026-11-14T07:46:00.000Z',
}
customStore.save(setB)
assert.equal(customStore.list().length, 2)
assert.equal(customStore.list()[0].id, setB.id, 'Newer fetchedAt (07:46) must appear first in list()')
assert.equal(customStore.list()[1].id, setA.id, 'Older fetchedAt (07:45) must appear second in list()')

// 4d. remove(setId) deletes target and retains others
customStore.remove(setA.id)
assert.equal(customStore.get(setA.id), null)
assert.equal(customStore.get(setB.id)?.id, setB.id)
const hydrated3 = await customStore.readAllAsync()
assert.equal(hydrated3.length, 1)
assert.equal(hydrated3[0].id, setB.id)

// 5. Provider-level verification: failure / preview / cancel NEVER advances fetchedAt
const baselineFetchedAt = customStore.get(setB.id)!.fetchedAt!
let mockScraperStatus: 'ready' | 'error' = 'ready'
const testScraper: MobileScraper = {
  openLogin: async () => ({ user: { username: 'test' } }),
  getLoginStatus: async () => ({ loggedIn: true }),
  fetchSets: async () => [{ id: setB.id, title: setB.title, url: setB.sourceUrl, termCount: 1 }],
  fetchVocab: async () => {
    if (mockScraperStatus === 'error') return { status: 'error', error: '403 Forbidden' }
    return {
      status: 'ready',
      data: {
        id: setB.id,
        title: setB.title,
        sourceUrl: setB.sourceUrl,
        cards: setB.cards,
        fetchedAt: '2099-01-01T00:00:00.000Z',
      },
    }
  },
  fetchSet: async () => {
    if (mockScraperStatus === 'error') return { status: 'error', error: '403 Forbidden' }
    return {
      status: 'ready',
      data: {
        id: setB.id,
        title: setB.title,
        sourceUrl: setB.sourceUrl,
        cards: setB.cards,
        fetchedAt: '2099-01-01T00:00:00.000Z',
      },
    }
  },
  fetchBatch: async (opts) => {
    if (opts?.previewOnly) {
      return {
        sets: [{ id: setB.id, title: setB.title, url: setB.sourceUrl, termCount: 1 }],
        vocabs: new Map(),
        results: [],
        blockedIds: [],
      }
    }
    return { sets: [], vocabs: new Map(), results: [], blockedIds: [] }
  },
  cancel: async () => {},
}

const testProvider = createMobileProvider({ store: customStore, scraper: testScraper })

// 5a. Preview-only never advances fetchedAt
await testProvider.fetchHocPhanBatch({ previewOnly: true })
assert.equal(customStore.get(setB.id)?.fetchedAt, baselineFetchedAt, 'previewOnly must NEVER advance fetchedAt')

// 5b. Error / 403 failure never advances fetchedAt
mockScraperStatus = 'error'
const errRes = await testProvider.fetchHocPhanVocab(setB.id)
assert.equal(errRes.status, 'error')
assert.equal(customStore.get(setB.id)?.fetchedAt, baselineFetchedAt, 'Failed fetch must NEVER advance fetchedAt')

// 5c. Cancel never advances fetchedAt
mockScraperStatus = 'ready'
const cancelPromise = testProvider.fetchHocPhanVocab(setB.id)
await testProvider.cancelSync!()
await assert.rejects(cancelPromise, /huỷ/i)
assert.equal(customStore.get(setB.id)?.fetchedAt, baselineFetchedAt, 'Cancelled fetch must NEVER advance fetchedAt')

console.log('PASS Android adapter: serialized login/recents, preview/batch, shared parser, URL/redirect guards, 401/403/429, 1000 cap, API fallback, concurrency/cancel/cleanup, handoff resume/timeout/cancel/origin-guard, recentsSnapshot delayed/skeleton/real/explicit-empty fixtures, sync freshness guards, and single-wait & CapacitorSetStore persistence lifecycle tests')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
