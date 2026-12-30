import { Capacitor, registerPlugin } from '@capacitor/core'
import type { FetchResult, LoginStatus, RemoteSet } from '@zerotohero/shared'
import { isCompleteVocabulary, parseStudiableItems, parseVocabularySnapshot, vocabularySnapshot } from '../../../packages/sync-engine/src/fetcher/page-data'
import { challengeSnapshot } from '../../../packages/sync-engine/src/challenge/detector'
import type { MobileBatchOptions, MobileBatchResult, MobileScraper } from './mobileScraper'

export interface QuizletWebView {
  open(options: { url: string }): Promise<void>
  navigate(options: { url: string }): Promise<void>
  evaluate(options: { script: string }): Promise<{ value: string }>
  close(): Promise<void>
  logout(): Promise<void>
  waitForUserVerification?(options?: { timeoutMs?: number }): Promise<{ resumed: boolean }>
}

const native = registerPlugin<QuizletWebView>('QuizletWebView')
const pause = () => new Promise(resolve => setTimeout(resolve, 500))

// Only account state, never set authors or recommendations.
function accountSnapshot() {
  let props: any
  try { props = JSON.parse(document.querySelector('#__NEXT_DATA__')?.textContent || 'null')?.props?.pageProps } catch {}
  let state = props?.dehydratedReduxStateKey
  if (typeof state === 'string') { try { state = JSON.parse(state) } catch { state = null } }
  const w = window as any
  const account = [state?.core?.user, state?.globalNav?.user, w.Quizlet?.coreData?.user, w.Quizlet?.userData, w.__INITIAL_STATE__?.user]
    .find(user => user && /^\d+$/.test(String(user.id ?? '')) && Number(user.id) > 0)
  return account ? { username: String(account.username || ''), name: String(account.name || account.username || ''), avatarUrl: String(account.avatarUrl || account.imageUrl || '') } : null
}

export function recentsSnapshot(): RemoteSet[] | null {
  const roots = Array.from(document.querySelectorAll('[aria-label]')).filter(el =>
    /^(Jump back in|Tiếp tục)/i.test(el.getAttribute('aria-label') || ''),
  )

  // Missing or unrecognized roots: return null so polling continues until recognized roots appear
  if (!roots.length) {
    return null
  }

  const sets = new Map<string, RemoteSet>()
  for (const root of roots) {
    for (const link of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      const url = new URL(link.href, location.href)
      const id = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(\d{5,})(?:\/|-|$)/i)?.[1]
      if (url.hostname !== 'quizlet.com' || !id || sets.has(id)) continue
      let title = (link.closest('.c1r2oxp2')?.querySelector('.t120yzn0')?.textContent || link.innerText || link.getAttribute('aria-label') || '').split('\n')[0].trim().slice(0, 120)
      if (/^(tiếp tục|continue|study|học|view set|xem học phần)$/i.test(title)) {
        title = ''
      }
      sets.set(id, { id, title, url: url.href, termCount: 0 })
    }
  }

  // Root skeleton with zero recognized links: return null so polling continues
  if (!sets.size) {
    return null
  }

  return [...sets.values()]
}

// Same term selectors as the Windows DOM fallback; count guard remains mandatory.
function visibleVocabulary() {
  const legacy = (window as any).Quizlet?.setPageData?.setData?.terms
  if (Array.isArray(legacy)) return legacy.map(t => ({term: String(t.term || '').trim(), definition: String(t.definition || '').trim()})).filter(t => t.term || t.definition)
  const nodes = document.querySelectorAll('.SetPageTerm, .SetPageTermsList-term')
  return Array.from(nodes).map(node => {
    const texts = node.querySelectorAll('.TermText')
    return {
      term: (node.querySelector('.SetPageTerm-termText')?.textContent || texts[0]?.textContent || node.getAttribute('data-term') || '').trim(),
      definition: (node.querySelector('.SetPageTerm-definitionText')?.textContent || texts[1]?.textContent || node.getAttribute('data-definition') || '').trim(),
    }
  }).filter(t => t.term || t.definition)
}

export function quizletSetId(input: string): string {
  if (/^\d{5,}$/.test(input)) return input
  const url = new URL(input)
  const id = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(\d{5,})(?:\/|-|$)/i)?.[1]
  if (url.origin !== 'https://quizlet.com' || url.username || url.password || input.includes('@') || !id) throw new Error('Liên kết học phần Quizlet không hợp lệ')
  return id
}

export class AndroidScraper implements MobileScraper {
  private generation = 0
  private busy = false
  constructor(private view: QuizletWebView = native, private challengeTimeoutMs = 120_000) {}

  private assertActive(token: number) {
    if (token !== this.generation) throw new Error('Đã huỷ tải dữ liệu')
  }
  private async evaluate<T>(script: string, token: number): Promise<T> {
    this.assertActive(token)
    const { value } = await this.view.evaluate({ script })
    this.assertActive(token)
    return JSON.parse(value) as T
  }
  private async session<T>(url: string, work: (token: number) => Promise<T>): Promise<T> {
    if (this.busy) throw new Error('Một thao tác Quizlet đang chạy')
    this.busy = true
    const token = ++this.generation
    try { await this.view.open({ url }); this.assertActive(token); return await work(token) }
    finally { await this.view.close().catch(() => {}); this.busy = false }
  }
  private async recheckAfterResume<T>(
    script: string,
    token: number,
  ): Promise<{ blocked: boolean; value: T | null; url: string }> {
    this.assertActive(token)
    const resumed = await this.evaluate<any>(
      `(() => {
         const blocked = (${challengeSnapshot.toString()})() !== 'none' || /just a moment|access denied|access to this page has been denied/i.test(document.title);
         return {
           blocked,
           value: !blocked ? (${script}) : null,
           url: location.href
         };
       })()`,
      token,
    )
    this.assertActive(token)
    const urlStr = String((resumed && typeof resumed === 'object' && resumed.url) || 'https://quizlet.com/')
    const url = new URL(urlStr)
    if (url.origin !== 'https://quizlet.com') {
      throw new Error('Trang đã chuyển sang địa chỉ khác')
    }
    const blocked = Boolean(resumed && typeof resumed === 'object' && resumed.blocked)
    const value: T | null = (resumed && typeof resumed === 'object' && 'value' in resumed)
      ? (resumed.value as T | null)
      : (resumed as T | null)
    return { blocked, value, url: urlStr }
  }

  private async handleVerificationHandoff<T>(
    script: string,
    token: number,
    timeoutMs: number,
    existingWait?: Promise<{ resumed?: boolean }>,
  ): Promise<T | null> {
    if (typeof this.view.waitForUserVerification !== 'function') {
      await pause()
      return null
    }

    try {
      const res = existingWait
        ? await existingWait
        : await this.view.waitForUserVerification({ timeoutMs: Math.max(1000, timeoutMs) })
      if (res && res.resumed === false) {
        throw Object.assign(
          new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
          { code: 'CAPTCHA_GATE_TIMEOUT' },
        )
      }
    } catch (err: any) {
      this.assertActive(token)
      if (err?.message?.includes('session closed') || err?.message?.includes('cancelled')) {
        throw err
      }
      throw Object.assign(
        new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
        { code: 'CAPTCHA_GATE_TIMEOUT' },
      )
    }

    this.assertActive(token)
    const resumed = await this.recheckAfterResume<T>(script, token)

    if (resumed.blocked) {
      throw Object.assign(
        new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
        { code: 'CAPTCHA_GATE_TIMEOUT' },
      )
    }

    return resumed.value
  }

  private async poll<T>(
    script: string,
    token: number,
    timeout = 120_000,
    options?: { actionableHandoff?: boolean },
  ): Promise<T> {
    const end = Date.now() + timeout
    let challengeActive = false
    let pendingWait: Promise<{ resumed?: boolean }> | null = null

    try {
      while (Date.now() < end) {
        this.assertActive(token)
        const page = await this.evaluate<any>(
          `(() => {
             const blocked = (${challengeSnapshot.toString()})() !== 'none' || /just a moment|access denied|access to this page has been denied/i.test(document.title);
             return {
               blocked,
               value: !blocked ? (${script}) : null,
               url: location.href
             };
           })()`,
          token,
        )
        this.assertActive(token)
        const isWrapped = page && typeof page === 'object' && 'blocked' in page && 'value' in page
        challengeActive = isWrapped ? Boolean(page.blocked) : false
        const currentValue: T | null = isWrapped ? (page.value as T | null) : (page as T | null)

        if (!challengeActive && currentValue !== null) {
          return currentValue
        }

        const hasVerifier = typeof this.view.waitForUserVerification === 'function'

        if (challengeActive) {
          if (hasVerifier) {
            const waitToUse = pendingWait ?? undefined
            pendingWait = null
            const resumedValue = await this.handleVerificationHandoff<T>(script, token, end - Date.now(), waitToUse)
            if (resumedValue !== null) {
              return resumedValue
            }
          } else {
            await pause()
            continue
          }
        } else if (options?.actionableHandoff && hasVerifier) {
          if (!pendingWait) {
            pendingWait = this.view.waitForUserVerification!({ timeoutMs: Math.max(1000, end - Date.now()) })
          }
          let outcome: { type: 'handoff'; r: any } | { type: 'tick' }
          try {
            outcome = await Promise.race([
              pendingWait.then((r) => ({ type: 'handoff' as const, r })),
              pause().then(() => ({ type: 'tick' as const })),
            ])
          } catch (waitErr: any) {
            pendingWait = null
            this.assertActive(token)
            if (waitErr?.message?.includes('session closed') || waitErr?.message?.includes('cancelled')) {
              throw waitErr
            }
            throw Object.assign(
              new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
              { code: 'CAPTCHA_GATE_TIMEOUT' },
            )
          }

          if (outcome.type === 'handoff') {
            pendingWait = null
            this.assertActive(token)
            if (outcome.r && outcome.r.resumed === false) {
              throw Object.assign(
                new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
                { code: 'CAPTCHA_GATE_TIMEOUT' },
              )
            }
            const resumed = await this.recheckAfterResume<T>(script, token)
            if (resumed.blocked) {
              throw Object.assign(
                new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
                { code: 'CAPTCHA_GATE_TIMEOUT' },
              )
            }
            if (resumed.value !== null) {
              return resumed.value
            }
          }
          continue
        }

        if (currentValue !== null) return currentValue
        await pause()
      }
      if (challengeActive) {
        throw Object.assign(
          new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'),
          { code: 'CAPTCHA_GATE_TIMEOUT' },
        )
      }
      throw new Error('Hết thời gian chờ Quizlet. Hãy đăng nhập hoặc hoàn tất xác minh rồi thử lại.')
    } finally {
      if (pendingWait) {
        pendingWait.catch(() => {})
        pendingWait = null
      }
    }
  }
  async openLogin() {
    return this.session('https://quizlet.com/login', async token => ({
      user: await this.poll<NonNullable<LoginStatus['user']>>(`(${accountSnapshot.toString()})()`, token, 300_000, { actionableHandoff: true }),
    }))
  }
  async getLoginStatus(): Promise<LoginStatus> {
    return this.session('https://quizlet.com/latest', async token => {
      // Give hydration time; absence is never treated as a successful login.
      try {
        const user = await this.poll<NonNullable<LoginStatus['user']>>(`(${accountSnapshot.toString()})()`, token, 15_000, { actionableHandoff: true })
        return { loggedIn: true, checkedAt: new Date().toISOString(), user }
      } catch (error) { this.assertActive(token); throw error }
    })
  }
  async fetchSets(): Promise<RemoteSet[]> {
    return this.session('https://quizlet.com/latest', token => this.poll(`(${recentsSnapshot.toString()})()`, token, 120_000, { actionableHandoff: true }))
  }
  private async vocab(id: string, token: number, navigate = true): Promise<FetchResult> {
    if (navigate) await this.view.navigate({ url: `https://quizlet.com/${id}/` })
    const end = Date.now() + this.challengeTimeoutMs
    let challengeActive = false
    let apiStarted = false
    let apiError: string | undefined
    const hydrationDeadline = Date.now() + 8_000
    while (Date.now() < end) {
      const page = await this.evaluate<any>(`(() => ({url: location.href, title: document.querySelector('meta[property="og:title"]')?.content || document.querySelector('h1')?.textContent || document.title, dom: (${visibleVocabulary.toString()})(), blocked: (${challengeSnapshot.toString()})() !== 'none' || /just a moment|access denied|access to this page has been denied/i.test(document.title), snapshot: (${vocabularySnapshot.toString()})()}))()`, token)
      challengeActive = page.blocked
      if (challengeActive) {
        if (typeof this.view.waitForUserVerification === 'function') {
          const resumedPage = await this.handleVerificationHandoff<any>(
            `(() => ({url: location.href, title: document.querySelector('meta[property="og:title"]')?.content || document.querySelector('h1')?.textContent || document.title, dom: (${visibleVocabulary.toString()})(), blocked: (${challengeSnapshot.toString()})() !== 'none' || /just a moment|access denied|access to this page has been denied/i.test(document.title), snapshot: (${vocabularySnapshot.toString()})()}))()`,
            token,
            end - Date.now(),
          )
          if (resumedPage) {
            // Re-check origin & set ID
            if (quizletSetId(resumedPage.url) !== id) {
              throw new Error('Trang đã chuyển sang học phần khác')
            }
            // Re-check completeness
            const resumedEmbedded = parseVocabularySnapshot(resumedPage.snapshot, id)
            let resumedCards = isCompleteVocabulary(resumedEmbedded) ? resumedEmbedded.terms : null
            if (!resumedCards && resumedPage.dom?.length && resumedPage.dom.length === resumedEmbedded.expectedCount) {
              resumedCards = resumedPage.dom
            }
            if (resumedCards) {
              const title = String(resumedEmbedded.title || resumedPage.title || '').replace(/^(?:Thẻ ghi nhớ|Flashcards|Thẻ|Learn):\s*/i, '').replace(/\s*(?:\|\s*Quizlet|-\s*Quizlet|\|\s*Flashcards)\s*$/i, '').trim().slice(0, 120)
              return { status: 'ready', data: { id, title, sourceUrl: `https://quizlet.com/${id}/`, cards: resumedCards, fetchedAt: new Date().toISOString(), origin: 'quizlet' } }
            }
          }
        } else {
          await pause()
          continue
        }
      }
      // Wait for the requested navigation; never read the previous page's data.
      if (quizletSetId(page.url) !== id) throw new Error('Trang đã chuyển sang học phần khác')
      const embedded = parseVocabularySnapshot(page.snapshot, id)
      let cards = isCompleteVocabulary(embedded) ? embedded.terms : null
      if (!cards && page.dom?.length && page.dom.length === embedded.expectedCount) cards = page.dom
      if (!cards && !apiStarted) {
        apiStarted = true
        // WebView evaluateJavascript does not await Promises. Poll a page-local mailbox.
        await this.evaluate(`(() => { window.__zthVocab = null; fetch('https://quizlet.com/webapi/3.9/studiable-item-documents?filters[studiableContainerId]=${id}&filters[studiableContainerType]=1&perPage=1000', {credentials:'include', headers:{accept:'application/json'}, signal:AbortSignal.timeout(15000)}).then(async r => { const j = r.ok ? await r.json() : null; window.__zthVocab = {status:r.status, items:j?.responses?.[0]?.models?.studiableItem ?? j?.responses?.[0]?.models?.studiable_item ?? []} }).catch(() => {window.__zthVocab = {status:0,items:[]}}); return true })()`, token)
      }
      if (!cards && apiStarted) {
        const api = await this.evaluate<any>('window.__zthVocab ?? null', token)
        if (api?.status === 429) throw new Error('Quizlet giới hạn yêu cầu (429). Hãy thử lại sau.')
        if (api?.status === 401) apiError = 'Phiên Quizlet hết hạn. Hãy đăng nhập lại.'
        if (api?.status === 403) apiError = 'Quizlet từ chối API (403); chưa lưu dữ liệu không đầy đủ.'
        if (api?.items?.length >= 1000) throw new Error('Học phần chạm giới hạn 1000 thẻ; cần phân trang trước khi lưu.')
        const terms = parseStudiableItems(api?.status === 200 ? api.items : [], id)
        if (terms.length && (embedded.expectedCount == null || terms.length === embedded.expectedCount)) cards = terms
      }
      if (cards) {
        const title = String(embedded.title || page.title || '').replace(/^(?:Thẻ ghi nhớ|Flashcards|Thẻ|Learn):\s*/i, '').replace(/\s*(?:\|\s*Quizlet|-\s*Quizlet|\|\s*Flashcards)\s*$/i, '').trim().slice(0, 120)
        return { status: 'ready', data: { id, title, sourceUrl: `https://quizlet.com/${id}/`, cards, fetchedAt: new Date().toISOString(), origin: 'quizlet' } }
      }
      if (apiError && Date.now() >= hydrationDeadline) throw Object.assign(new Error(apiError), {code: apiError.includes('hết hạn') ? 'needs_login' : 'ACCESS_DENIED'})
      await pause()
    }
    if (challengeActive) throw Object.assign(new Error('Quizlet chưa hoàn tất xác minh Cloudflare/CAPTCHA trong WebView Android. Chưa lưu học phần; dữ liệu cũ được giữ nguyên.'), { code: 'CAPTCHA_GATE_TIMEOUT' })
    throw new Error('Chưa đọc đủ thẻ Quizlet; dữ liệu cũ được giữ nguyên.')
  }
  async fetchVocab(setId: string) {
    const id = quizletSetId(setId)
    return this.session(`https://quizlet.com/${id}/`, token => this.vocab(id, token, false))
  }
  async fetchSet(url: string) { return this.fetchVocab(quizletSetId(url)) }
  async fetchBatch(opts: MobileBatchOptions = {}): Promise<MobileBatchResult> {
    // One persistent WebView, sequential requests, same preview -> select -> fetch flow.
    return this.session('https://quizlet.com/latest', async token => {
      const sets = opts.setIds && !opts.previewOnly
        ? [...new Set(opts.setIds)].map(id => ({ id: quizletSetId(id), title: opts.titles?.[id] || '', termCount: 0, url: `https://quizlet.com/${id}/` }))
        : await this.poll<RemoteSet[]>(`(${recentsSnapshot.toString()})()`, token)
      const batch: MobileBatchResult = { sets, vocabs: new Map(), results: [], blockedIds: [] }
      if (!opts.previewOnly) for (const set of sets) {
        this.assertActive(token)
        opts.onProgress?.(`Đang tải ${batch.results.length + 1}/${sets.length}: ${set.title || set.id}`)
        const result = await this.vocab(set.id, token)
        batch.vocabs.set(set.id, result)
        if (result.data) batch.results.push({ id: set.id, title: result.data.title || set.title, cards: result.data.cards })
      }
      this.assertActive(token)
      return batch
    })
  }
  async cancel() { ++this.generation; await this.view.close() }
  async logout() { await this.cancel(); await this.view.logout() }
}

export const isAndroid = () => Capacitor.getPlatform() === 'android'
