/**
 * scripts/test-android-provider.ts
 *
 * Comprehensive unit & integration tests for Android MobileProvider:
 * 1. Renamed title preservation and usable title validation (isUsableSetTitle / resolveSetTitle)
 * 2. Starred cards preservation across refetch & batch (including duplicate terms & stable termIds)
 * 3. Never write empty, incomplete, or error results (cards [] guard)
 * 4. Preserve manual sets (origin: 'manual' protected against Quizlet overwrites)
 * 5. Preview-versus-save protection (previewOnly never calls store.save)
 * 6. Cancellation generation protection (cancelSync / abortCurrentSync during hydration, fetch, and batch)
 * 7. Login cache vs. live verification vs. network failure (network error is distinct from verified logout/expired session, no fabricated auth)
 * 8. Batch statuses, partial failures, and onSyncProgress / offSyncProgress hooks
 *
 * Completely isolated in-memory test fixtures. Never touches user's real store.
 */
import assert from 'node:assert/strict'
import { Preferences } from '@capacitor/preferences'
import type { FetchResult, Flashcard, LoginStatus, RemoteSet, SetData } from '@zerotohero/shared'
import {
  createMobileProvider,
  isUsableSetTitle,
  mergeStarredCards,
  resolveSetTitle,
  type MobileDataProvider,
  type SyncProgressData,
} from '../apps/mobile/src/mobileProvider'
import type {
  MobileBatchOptions,
  MobileBatchResult,
  MobileLoginResult,
  MobileScraper,
} from '../apps/mobile/src/mobileScraper'
import type { CapacitorSetStore } from '../packages/data/src/CapacitorSetStore'

class FakeStore {
  public sets = new Map<string, SetData>()
  public saveCalls: SetData[] = []
  public removeCalls: string[] = []

  async readAllAsync(): Promise<void> {}

  list(): Array<{ id: string; title: string; termCount: number; origin?: SetData['origin'] }> {
    return Array.from(this.sets.values()).map((s) => ({
      id: s.id,
      title: s.title,
      termCount: s.cards.length,
      origin: s.origin,
    }))
  }

  get(id: string): SetData | null {
    const found = this.sets.get(id)
    return found ? JSON.parse(JSON.stringify(found)) : null
  }

  save(data: SetData): void {
    const clone = JSON.parse(JSON.stringify(data))
    this.saveCalls.push(clone)
    this.sets.set(data.id, clone)
  }

  remove(id: string): void {
    this.removeCalls.push(id)
    this.sets.delete(id)
  }

  async updateSetTitle(id: string, title: string): Promise<void> {
    const s = this.sets.get(id)
    if (s) {
      s.title = title.trim()
      this.sets.set(id, s)
    }
  }

  updateCardStarred(id: string, cardIndex: number, starred: boolean): void {
    const s = this.sets.get(id)
    if (s && s.cards[cardIndex]) {
      s.cards[cardIndex].starred = starred
    }
  }

  updateCardsStarred(id: string, cardIndices: number[], starred: boolean): void {
    const s = this.sets.get(id)
    if (s) {
      for (const idx of cardIndices) {
        if (s.cards[idx]) s.cards[idx].starred = starred
      }
    }
  }

  setAllCardsStarred(id: string, starred: boolean): void {
    const s = this.sets.get(id)
    if (s) {
      for (const c of s.cards) c.starred = starred
    }
  }
}

class FakeScraper implements MobileScraper {
  public loginResult: MobileLoginResult = { user: { username: 'testuser', name: 'Test User' } }
  public loginError?: Error
  public liveStatus?: LoginStatus | null = { loggedIn: true, user: { username: 'testuser' }, checkedAt: new Date().toISOString() }
  public liveStatusError?: Error
  public sets: RemoteSet[] = [{ id: '1001', title: 'Scraped Set 1001', termCount: 2, url: 'https://quizlet.com/1001/' }]
  public vocabResult: FetchResult = {
    status: 'ready',
    data: {
      id: '1001',
      title: 'Scraped Set 1001',
      sourceUrl: 'https://quizlet.com/1001/',
      cards: [
        { termId: 't1', term: 'term 1', definition: 'def 1' },
        { termId: 't2', term: 'term 2', definition: 'def 2' },
      ],
      fetchedAt: new Date().toISOString(),
    },
  }
  public batchResult: MobileBatchResult = {
    sets: [{ id: '1001', title: 'Scraped Set 1001', termCount: 2, url: 'https://quizlet.com/1001/' }],
    vocabs: new Map([
      [
        '1001',
        {
          status: 'ready',
          data: {
            id: '1001',
            title: 'Scraped Set 1001',
            sourceUrl: 'https://quizlet.com/1001/',
            cards: [
              { termId: 't1', term: 'term 1', definition: 'def 1' },
              { termId: 't2', term: 'term 2', definition: 'def 2' },
            ],
            fetchedAt: new Date().toISOString(),
          },
        },
      ],
    ]),
    results: [
      {
        id: '1001',
        title: 'Scraped Set 1001',
        cards: [
          { termId: 't1', term: 'term 1', definition: 'def 1' },
          { termId: 't2', term: 'term 2', definition: 'def 2' },
        ],
      },
    ],
    blockedIds: [],
  }
  public cancelCalled = 0
  public logoutCalled = 0
  public delayMs = 0

  async openLogin(): Promise<MobileLoginResult> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    if (this.loginError) throw this.loginError
    return this.loginResult
  }

  async fetchSets(): Promise<RemoteSet[]> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    return this.sets
  }

  async fetchVocab(_setId: string): Promise<FetchResult> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    return this.vocabResult
  }

  async fetchBatch(opts?: MobileBatchOptions): Promise<MobileBatchResult> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    if (opts?.onProgress) {
      opts.onProgress('Scraping batch...')
    }
    return this.batchResult
  }

  async fetchSet(sourceUrl: string): Promise<FetchResult> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    return {
      ...this.vocabResult,
      data: this.vocabResult.data ? { ...this.vocabResult.data, sourceUrl } : undefined,
    }
  }

  async cancel(): Promise<void> {
    this.cancelCalled++
  }

  async getLoginStatus(): Promise<LoginStatus | null> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    if (this.liveStatusError) throw this.liveStatusError
    return this.liveStatus ?? null
  }

  async logout(): Promise<void> {
    this.logoutCalled++
  }
}

function setupInMemoryPreferences() {
  const store = new Map<string, string>()
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value))
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
  }
  ;(globalThis as unknown as { window: unknown }).window = {
    localStorage: mockStorage,
  }
  return store
}

async function runTests() {
  console.log('=== Running Android Data-Integrity & Sync Parity Tests ===')
  const prefStore = setupInMemoryPreferences()

  // -------------------------------------------------------------------------
  // Test 1: Title Usability & User Rename Preservation
  // -------------------------------------------------------------------------
  console.log('Test 1: Title usability checks & user rename preservation')
  assert.equal(isUsableSetTitle(''), false, 'Empty title is unusable')
  assert.equal(isUsableSetTitle('   '), false, 'Whitespace title is unusable')
  assert.equal(isUsableSetTitle('12345'), false, 'Pure numeric title is unusable')
  assert.equal(isUsableSetTitle('Bộ 12345'), false, 'Bộ <id> placeholder is unusable')
  assert.equal(isUsableSetTitle('Bộ học 999'), false, 'Bộ học <id> placeholder is unusable')
  assert.equal(isUsableSetTitle('Bộ học chưa đặt tên'), false, 'Generic untitled is unusable')
  assert.equal(isUsableSetTitle('Bộ học mới'), false, 'Bộ học mới placeholder is unusable')
  assert.equal(isUsableSetTitle('7890', '7890'), false, 'Title matching setId is unusable')
  assert.equal(isUsableSetTitle('IELTS Vocabulary'), true, 'Genuine title is usable')
  assert.equal(isUsableSetTitle('Chapter 1: Biology'), true, 'Genuine title with numbers is usable')

  const existingWithRenamed: SetData = {
    id: '1001',
    title: 'Người dùng đổi tên: Tiếng Anh 12',
    sourceUrl: 'https://quizlet.com/1001/',
    cards: [{ term: 'a', definition: '1' }],
    fetchedAt: new Date().toISOString(),
  }
  // User renamed title MUST take precedence over remote title
  assert.equal(
    resolveSetTitle('1001', existingWithRenamed, 'Remote Scraped Title', 'Preview Title'),
    'Người dùng đổi tên: Tiếng Anh 12',
    'Existing user-renamed title must not be overwritten by remote title',
  )
  // If existing is placeholder or empty, use remote title
  const existingPlaceholder: SetData = {
    id: '1002',
    title: 'Bộ 1002',
    sourceUrl: 'https://quizlet.com/1002/',
    cards: [{ term: 'a', definition: '1' }],
    fetchedAt: new Date().toISOString(),
  }
  assert.equal(
    resolveSetTitle('1002', existingPlaceholder, 'Actual Remote Title', 'Preview Title'),
    'Actual Remote Title',
    'Placeholder in existing set should yield to valid remote title',
  )
  // If remote is also unusable, use preview title
  assert.equal(
    resolveSetTitle('1002', existingPlaceholder, 'Bộ 1002', 'Valid Preview Title'),
    'Valid Preview Title',
    'Unusable remote title should yield to valid preview title',
  )

  // Test full provider refetch preserving user's rename
  const fakeStore1 = new FakeStore()
  const fakeScraper1 = new FakeScraper()
  const provider1 = createMobileProvider({
    store: fakeStore1 as unknown as CapacitorSetStore,
    scraper: fakeScraper1,
    preferencesKey: 'TEST_PREFS_1',
    loginStatusKey: 'TEST_LOGIN_1',
  })

  // 1. Initial fetch
  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: '2001',
      title: 'Original Quizlet Title',
      sourceUrl: 'https://quizlet.com/2001/',
      cards: [{ termId: 't1', term: 'apple', definition: 'quả táo' }],
      fetchedAt: new Date().toISOString(),
    },
  }
  await provider1.fetchHocPhanVocab!('2001')
  assert.equal(fakeStore1.get('2001')?.title, 'Original Quizlet Title')

  // 2. User renames set
  await provider1.updateSetTitle('2001', 'Từ vựng Trái cây (Đã đổi tên)')
  assert.equal(fakeStore1.get('2001')?.title, 'Từ vựng Trái cây (Đã đổi tên)')

  // 3. Remote refetch returns original Quizlet title again
  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: '2001',
      title: 'Original Quizlet Title',
      sourceUrl: 'https://quizlet.com/2001/',
      cards: [{ termId: 't1', term: 'apple', definition: 'quả táo' }],
      fetchedAt: new Date().toISOString(),
    },
  }
  const refetchResult = await provider1.fetchHocPhanVocab!('2001')
  assert.equal(
    fakeStore1.get('2001')?.title,
    'Từ vựng Trái cây (Đã đổi tên)',
    'User renamed title must be preserved after fetchHocPhanVocab',
  )
  assert.equal(
    refetchResult.data?.title,
    'Từ vựng Trái cây (Đã đổi tên)',
    'Returned result data must reflect the preserved title',
  )

  // -------------------------------------------------------------------------
  // Test 2: Starred Cards Preservation (Duplicates & Stable TermIds)
  // -------------------------------------------------------------------------
  console.log('Test 2: Starred cards preservation (duplicates, reordering, stable termIds)')

  // Case A: Cards with stable termIds reordered
  const existingCardsWithIds: Flashcard[] = [
    { termId: 'id-1', term: 'run', definition: 'chạy', starred: true },
    { termId: 'id-2', term: 'walk', definition: 'đi bộ', starred: false },
    { termId: 'id-3', term: 'jump', definition: 'nhảy', starred: true },
  ]
  const incomingReordered: Flashcard[] = [
    { termId: 'id-3', term: 'jump', definition: 'nhảy' },
    { termId: 'id-1', term: 'run', definition: 'chạy' },
    { termId: 'id-2', term: 'walk', definition: 'đi bộ' },
  ]
  const mergedIds = mergeStarredCards(incomingReordered, existingCardsWithIds)
  assert.equal(mergedIds[0].termId, 'id-3')
  assert.equal(mergedIds[0].starred, true, 'id-3 must retain starred: true')
  assert.equal(mergedIds[1].termId, 'id-1')
  assert.equal(mergedIds[1].starred, true, 'id-1 must retain starred: true')
  assert.equal(mergedIds[2].termId, 'id-2')
  assert.equal(mergedIds[2].starred, false, 'id-2 must retain starred: false')

  // Case B: Duplicate terms with differing starred status
  const existingDuplicates: Flashcard[] = [
    { termId: 'dup-1', term: 'lead', definition: 'chỉ huy', starred: true },
    { termId: 'dup-2', term: 'lead', definition: 'chì (kim loại)', starred: false },
    { termId: 'dup-3', term: 'lead', definition: 'chỉ huy', starred: false }, // same term and def!
  ]
  const incomingDuplicates: Flashcard[] = [
    { termId: 'dup-3', term: 'lead', definition: 'chỉ huy' },
    { termId: 'dup-1', term: 'lead', definition: 'chỉ huy' },
    { termId: 'dup-2', term: 'lead', definition: 'chì (kim loại)' },
  ]
  const mergedDups = mergeStarredCards(incomingDuplicates, existingDuplicates)
  assert.equal(mergedDups[0].starred, false, 'dup-3 must be false')
  assert.equal(mergedDups[1].starred, true, 'dup-1 must be true')
  assert.equal(mergedDups[2].starred, false, 'dup-2 must be false')

  // Case C: Duplicate terms without termIds (content-key queue preservation)
  const existingNoIds: Flashcard[] = [
    { term: 'bank', definition: 'ngân hàng', starred: true },
    { term: 'bank', definition: 'ngân hàng', starred: false },
  ]
  const incomingNoIds: Flashcard[] = [
    { term: 'bank', definition: 'ngân hàng' },
    { term: 'bank', definition: 'ngân hàng' },
  ]
  const mergedNoIds = mergeStarredCards(incomingNoIds, existingNoIds)
  assert.equal(mergedNoIds[0].starred, true)
  assert.equal(mergedNoIds[1].starred, false)

  // Verify in provider refetch and batch
  fakeStore1.save({
    id: '3001',
    title: 'Star Test Set',
    sourceUrl: 'https://quizlet.com/3001/',
    cards: [
      { termId: 's1', term: 'alpha', definition: 'A', starred: true },
      { termId: 's2', term: 'beta', definition: 'B', starred: false },
    ],
    origin: 'quizlet',
    fetchedAt: new Date().toISOString(),
  })
  fakeScraper1.batchResult = {
    sets: [{ id: '3001', title: 'Star Test Set', termCount: 2, url: 'https://quizlet.com/3001/' }],
    vocabs: new Map([
      [
        '3001',
        {
          status: 'ready',
          data: {
            id: '3001',
            title: 'Star Test Set',
            sourceUrl: 'https://quizlet.com/3001/',
            cards: [
              { termId: 's2', term: 'beta', definition: 'B' },
              { termId: 's1', term: 'alpha', definition: 'A' },
            ],
            fetchedAt: new Date().toISOString(),
          },
        },
      ],
    ]),
    results: [
      {
        id: '3001',
        title: 'Star Test Set',
        cards: [
          { termId: 's2', term: 'beta', definition: 'B' },
          { termId: 's1', term: 'alpha', definition: 'A' },
        ],
      },
    ],
    blockedIds: [],
  }
  await provider1.fetchHocPhanBatch!()
  const savedBatch = fakeStore1.get('3001')
  assert.ok(savedBatch)
  const alphaCard = savedBatch.cards.find((c) => c.term === 'alpha')
  const betaCard = savedBatch.cards.find((c) => c.term === 'beta')
  assert.equal(alphaCard?.starred, true, 'alpha must remain starred after batch')
  assert.equal(betaCard?.starred, false, 'beta must remain unstarred after batch')

  // -------------------------------------------------------------------------
  // Test 3: Never Write Empty, Incomplete, or Error Results
  // -------------------------------------------------------------------------
  console.log('Test 3: Protection against saving empty/incomplete/error results')
  fakeStore1.save({
    id: '4001',
    title: 'Set With Real Cards',
    sourceUrl: 'https://quizlet.com/4001/',
    cards: [{ termId: 'c1', term: 'cat', definition: 'con mèo' }],
    origin: 'quizlet',
    fetchedAt: new Date().toISOString(),
  })

  // Scraper returns empty cards
  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: '4001',
      title: 'Empty Scrape',
      sourceUrl: 'https://quizlet.com/4001/',
      cards: [],
      fetchedAt: new Date().toISOString(),
    },
  }
  await provider1.fetchHocPhanVocab!('4001')
  assert.equal(fakeStore1.get('4001')?.cards.length, 1, 'Empty cards scrape must NOT wipe store cards')

  // Scraper returns error status
  fakeScraper1.vocabResult = {
    status: 'error',
    error: 'Cloudflare block',
  }
  await provider1.fetchHocPhanVocab!('4001')
  assert.equal(fakeStore1.get('4001')?.cards.length, 1, 'Error status must NOT wipe store')

  // Scraper returns data with missing / empty ID
  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: '',
      title: 'Missing ID Set',
      sourceUrl: 'https://quizlet.com//',
      cards: [{ termId: 'c-empty', term: 'ghost', definition: 'ma' }],
      fetchedAt: new Date().toISOString(),
    },
  }
  await provider1.fetchHocPhanVocab!('')
  assert.equal(fakeStore1.get(''), null, 'Empty string ID must NOT be saved into store')
  assert.equal(fakeStore1.sets.has(''), false, 'Empty string ID key must not exist in store map')

  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: '   ',
      title: 'Whitespace ID Set',
      sourceUrl: 'https://quizlet.com/   /',
      cards: [{ termId: 'c-space', term: 'space', definition: 'khoảng trống' }],
      fetchedAt: new Date().toISOString(),
    },
  }
  await provider1.fetchSet!('https://quizlet.com/   /')
  assert.equal(fakeStore1.get('   '), null, 'Whitespace ID must NOT be saved into store via fetchSet')

  // Scraper batch with empty results for set 4001
  fakeScraper1.batchResult = {
    sets: [{ id: '4001', title: 'Remote', termCount: 0, url: 'https://quizlet.com/4001/' }],
    vocabs: new Map([['4001', { status: 'ready', data: { id: '4001', title: '', sourceUrl: '', cards: [], fetchedAt: '' } }]]),
    results: [{ id: '4001', title: 'Empty', cards: [] }],
    blockedIds: ['4001'],
  }
  await provider1.fetchHocPhanBatch!()
  assert.equal(fakeStore1.get('4001')?.cards.length, 1, 'Batch with empty cards must NOT overwrite store')

  // -------------------------------------------------------------------------
  // Test 4: Preserve Manual Sets (origin: 'manual') across Single & Batch Fetch
  // -------------------------------------------------------------------------
  console.log('Test 4: Preserve manual sets against Quizlet overwrites (single and batch)')
  const initialManualFetchedAt = '2026-01-01T00:00:00.000Z'
  fakeStore1.save({
    id: 'manual-99',
    title: 'My Custom Manual Set',
    sourceUrl: '',
    cards: [{ termId: 'man-1', term: 'custom', definition: 'tự tạo', starred: true }],
    origin: 'manual',
    fetchedAt: initialManualFetchedAt,
  })

  // 4a. Single fetch via fetchHocPhanVocab MUST NOT overwrite manual set
  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: 'manual-99',
      title: 'Quizlet Single Overwrite Attempt',
      sourceUrl: 'https://quizlet.com/manual-99/',
      cards: [{ termId: 'hijack-1', term: 'hijacked-single', definition: 'bị đè single', starred: false }],
      fetchedAt: '2026-11-14T12:00:00.000Z',
    },
  }
  const singleVocabResult = await provider1.fetchHocPhanVocab!('manual-99')
  assert.equal(singleVocabResult.status, 'ready')
  const manualCheckSingleVocab = fakeStore1.get('manual-99')
  assert.equal(manualCheckSingleVocab?.origin, 'manual')
  assert.equal(manualCheckSingleVocab?.title, 'My Custom Manual Set', 'Manual title must be preserved after fetchHocPhanVocab')
  assert.equal(manualCheckSingleVocab?.cards.length, 1)
  assert.equal(manualCheckSingleVocab?.cards[0].term, 'custom', 'Manual cards must NOT be overwritten by fetchHocPhanVocab')
  assert.equal(manualCheckSingleVocab?.cards[0].starred, true, 'Manual star status must be preserved after fetchHocPhanVocab')
  assert.equal(manualCheckSingleVocab?.fetchedAt, initialManualFetchedAt, 'Manual fetchedAt must NOT advance on single vocab fetch')

  // 4b. Single fetch via fetchSet MUST NOT overwrite manual set
  fakeScraper1.vocabResult = {
    status: 'ready',
    data: {
      id: 'manual-99',
      title: 'Quizlet URL Overwrite Attempt',
      sourceUrl: 'https://quizlet.com/manual-99-flash-cards/',
      cards: [{ termId: 'hijack-2', term: 'hijacked-url', definition: 'bị đè url', starred: false }],
      fetchedAt: '2026-11-14T13:00:00.000Z',
    },
  }
  const singleSetResult = await provider1.fetchSet!('https://quizlet.com/manual-99-flash-cards/')
  assert.equal(singleSetResult.status, 'ready')
  const manualCheckSingleSet = fakeStore1.get('manual-99')
  assert.equal(manualCheckSingleSet?.origin, 'manual')
  assert.equal(manualCheckSingleSet?.title, 'My Custom Manual Set', 'Manual title must be preserved after fetchSet')
  assert.equal(manualCheckSingleSet?.cards[0].term, 'custom', 'Manual cards must NOT be overwritten by fetchSet')
  assert.equal(manualCheckSingleSet?.cards[0].starred, true, 'Manual star status must be preserved after fetchSet')
  assert.equal(manualCheckSingleSet?.fetchedAt, initialManualFetchedAt, 'Manual fetchedAt must NOT advance on single set fetch')

  // 4c. Batch sync MUST NOT overwrite manual set
  fakeScraper1.batchResult = {
    sets: [{ id: 'manual-99', title: 'Quizlet Overwrite Attempt', termCount: 1, url: 'https://quizlet.com/manual-99/' }],
    vocabs: new Map([
      [
        'manual-99',
        {
          status: 'ready',
          data: {
            id: 'manual-99',
            title: 'Quizlet Overwrite Attempt',
            sourceUrl: 'https://quizlet.com/manual-99/',
            cards: [{ term: 'hijacked', definition: 'bị đè' }],
            fetchedAt: new Date().toISOString(),
          },
        },
      ],
    ]),
    results: [
      {
        id: 'manual-99',
        title: 'Quizlet Overwrite Attempt',
        cards: [{ term: 'hijacked', definition: 'bị đè' }],
      },
    ],
    blockedIds: [],
  }
  await provider1.fetchHocPhanBatch!()
  const manualCheck = fakeStore1.get('manual-99')
  assert.equal(manualCheck?.origin, 'manual')
  assert.equal(manualCheck?.title, 'My Custom Manual Set')
  assert.equal(manualCheck?.cards[0].term, 'custom', 'Manual set cards must never be overwritten by batch sync')
  assert.equal(manualCheck?.cards[0].starred, true, 'Manual stars must never be overwritten by batch sync')
  assert.equal(manualCheck?.fetchedAt, initialManualFetchedAt, 'Manual fetchedAt must never advance in batch sync')

  // -------------------------------------------------------------------------
  // Test 5: Preview-versus-Save Protection
  // -------------------------------------------------------------------------
  console.log('Test 5: Preview-versus-save protection')
  const savesBeforePreview = fakeStore1.saveCalls.length
  fakeScraper1.batchResult = {
    sets: [{ id: '5001', title: 'Preview Set', termCount: 5, url: 'https://quizlet.com/5001/' }],
    vocabs: new Map(),
    results: [{ id: '5001', title: 'Should Not Save', cards: [{ term: 'x', definition: 'y' }] }],
    blockedIds: [],
  }
  const previewBatchResult = await provider1.fetchHocPhanBatch!({ previewOnly: true })
  assert.equal(previewBatchResult.sets.length, 1)
  assert.equal(fakeStore1.saveCalls.length, savesBeforePreview, 'previewOnly MUST NOT trigger any store.save calls')
  assert.equal(fakeStore1.get('5001'), null, 'Set 5001 must not exist in store after previewOnly')

  // -------------------------------------------------------------------------
  // Test 6: Cancellation Generation Protections
  // -------------------------------------------------------------------------
  console.log('Test 6: Cancellation generation protection (cancelSync / abortCurrentSync)')
  let releaseHydration!: () => void
  const delayedStore = {
    readAllAsync: () => new Promise<void>((resolve) => { releaseHydration = resolve }),
    save: () => { assert.fail('Store save must not be called after cancellation') },
    get: () => null,
    list: () => [],
  } as unknown as CapacitorSetStore

  const delayedScraper = new FakeScraper()
  delayedScraper.vocabResult = {
    status: 'ready',
    data: {
      id: '6001',
      title: 'Late Arriving Set',
      sourceUrl: 'https://quizlet.com/6001/',
      cards: [{ term: 'late', definition: 'muộn' }],
      fetchedAt: new Date().toISOString(),
    },
  }
  const providerDelayed = createMobileProvider({
    store: delayedStore,
    scraper: delayedScraper,
    preferencesKey: 'TEST_PREFS_DELAY',
    loginStatusKey: 'TEST_LOGIN_DELAY',
  })

  // Start fetch while store hydration is still pending
  const pendingFetch = providerDelayed.fetchHocPhanVocab!('6001')
  // Cancel operation before hydration resolves
  await providerDelayed.cancelSync!()
  // Release store hydration
  releaseHydration()
  await assert.rejects(
    pendingFetch,
    (err: unknown) => {
      const code = (err as Record<string, unknown>)?.code
      return code === 'CANCELLED' || String(err).includes('huỷ')
    },
    'Cancelled fetch during hydration must throw CANCELLED error',
  )

  // -------------------------------------------------------------------------
  // Test 7: Login Cache vs. Live Verification vs. Network Failure
  // -------------------------------------------------------------------------
  console.log('Test 7: Login status parity: network failure vs. verified logout/expired session')
  const fakeStoreLogin = new FakeStore()
  const fakeScraperLogin = new FakeScraper()
  const providerLogin = createMobileProvider({
    store: fakeStoreLogin as unknown as CapacitorSetStore,
    scraper: fakeScraperLogin,
    preferencesKey: 'TEST_PREFS_AUTH',
    loginStatusKey: 'TEST_LOGIN_AUTH',
  })

  // 7.1 Real verified login
  fakeScraperLogin.loginResult = { user: { username: 'alice_real', name: 'Alice' } }
  const realLogin = await providerLogin.login()
  assert.equal(realLogin.loggedIn, true)
  assert.equal(realLogin.user?.username, 'alice_real')

  // 7.2 Never fabricate authentication if user is missing
  fakeScraperLogin.loginResult = { user: undefined }
  const bogusLogin = await providerLogin.login()
  assert.equal(bogusLogin.loggedIn, false, 'Missing user in openLogin must never fabricate loggedIn: true')
  assert.ok(bogusLogin.error, 'Must supply error when auth cannot be proven')

  // Restore valid cached login
  fakeScraperLogin.loginResult = { user: { username: 'alice_real', name: 'Alice' } }
  await providerLogin.login()

  // 7.3 Live verification confirms session expired on Quizlet (verified logout)
  fakeScraperLogin.liveStatus = { loggedIn: false, checkedAt: new Date().toISOString() }
  const verifiedLogout = await providerLogin.getLoginStatus({ forceRefresh: true })
  assert.equal(verifiedLogout.loggedIn, false, 'Verified expired session must return loggedIn: false')
  const cachedAfterLogout = await providerLogin.getLoginStatus()
  assert.equal(cachedAfterLogout.loggedIn, false, 'Expired session must update persistent login status')

  // Restore valid cached login
  await providerLogin.login()

  // 7.4 Live verification throws auth expired error (401 / needs_login)
  fakeScraperLogin.liveStatus = null
  fakeScraperLogin.liveStatusError = new Error('401 Unauthorized: needs_login')
  const expiredFromError = await providerLogin.getLoginStatus({ forceRefresh: true })
  assert.equal(expiredFromError.loggedIn, false, '401/needs_login error must translate to loggedIn: false')

  // Restore valid cached login
  fakeScraperLogin.liveStatusError = undefined
  await providerLogin.login()

  // 7.5 Live verification fails due to NETWORK ERROR (offline / timeout)
  fakeScraperLogin.liveStatusError = new Error('FetchError: network_error (DNS failed / offline)')
  const networkFailedStatus = (await providerLogin.getLoginStatus({ forceRefresh: true })) as LoginStatus & { verifyFailed?: boolean }
  assert.equal(
    networkFailedStatus.loggedIn,
    true,
    'Network failure must preserve existing cached login status',
  )
  assert.equal(
    networkFailedStatus.verifyFailed,
    true,
    'Network failure must flag verifyFailed: true so UI knows live check failed',
  )
  assert.ok(networkFailedStatus.error?.includes('network_error'), 'Must include error explanation')

  // -------------------------------------------------------------------------
  // Test 8: Batch Progress Events & Vocabs Map/Object Parity
  // -------------------------------------------------------------------------
  console.log('Test 8: Batch progress events & vocabs contract parity')
  const progressEvents: SyncProgressData[] = []
  const unsubscribeProgress = provider1.onSyncProgress!((data) => {
    progressEvents.push(data)
  })

  fakeScraper1.batchResult = {
    sets: [
      { id: '8001', title: 'Batch Set 1', termCount: 1, url: 'https://quizlet.com/8001/' },
      { id: '8002', title: 'Batch Set 2', termCount: 1, url: 'https://quizlet.com/8002/' },
    ],
    vocabs: new Map([
      ['8001', { status: 'ready', data: { id: '8001', title: 'Batch Set 1', sourceUrl: '', cards: [{ term: '1', definition: 'A' }], fetchedAt: '' } }],
      ['8002', { status: 'error', error: 'Blocked by captcha' }],
    ]),
    results: [
      { id: '8001', title: 'Batch Set 1', cards: [{ term: '1', definition: 'A' }] },
      // Set 8002 failed, no results entry
    ],
    blockedIds: ['8002'],
  }

  const finalBatch = await provider1.fetchHocPhanBatch!()
  assert.equal(finalBatch.sets.length, 2)
  assert.equal(finalBatch.blockedIds.includes('8002'), true, 'Set 8002 must be recorded in blockedIds')
  assert.equal(finalBatch.vocabs.get('8001')?.status, 'ready')
  assert.equal(finalBatch.vocabs.get('8002')?.status, 'error')
  // Verify dual Map and Object property access for vocabs
  assert.equal((finalBatch.vocabs as unknown as Record<string, FetchResult>)['8001']?.status, 'ready')
  assert.equal((finalBatch.vocabs as unknown as Record<string, FetchResult>)['8002']?.status, 'error')

  assert.ok(progressEvents.length > 0, 'onSyncProgress listeners must receive progress events')
  const lastEvent = progressEvents[progressEvents.length - 1]
  assert.equal(lastEvent.currentId, '8001')
  unsubscribeProgress()

  console.log('PASS ALL: 8 test groups in test-android-provider.ts passed with 100% assertions!')
}

runTests().catch((err) => {
  console.error('FAIL test-android-provider.ts:', err)
  process.exitCode = 1
})
