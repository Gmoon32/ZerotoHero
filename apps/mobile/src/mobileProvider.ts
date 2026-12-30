/**
 * mobileProvider — adapter từ `CapacitorSetStore` (ISetStore) sang `DataProvider`
 * cho app Capacitor Android/iOS.
 *
 * Nguyên tắc:
 * - Sets dùng `CapacitorSetStore`: localStorage là nguồn sync tức thời, Preferences
 *   là bản mirror bền (hydrate async khi localStorage trống) — reload không mất dữ liệu.
 * - Preferences riêng cho cấu hình (`ZTH_PREFERENCES`) và trạng thái đăng nhập
 *   (`ZTH_LOGIN_STATUS`); không throw "desktop-only".
 * - Fetch Quizlet uỷ quyền cho `MobileScraper`; Android đăng ký native WebView,
 *   platform chưa hỗ trợ báo lỗi và không tự rơi về `devMock`.
 * - Bảo toàn data integrity:
 *   1. Giữ nguyên title người dùng đã đổi tên (không bị remote placeholder/rỗng ghi đè).
 *   2. Giữ nguyên trạng thái gắn sao của thẻ khi refetch/batch (hỗ trợ duplicate terms và stable termId).
 *   3. Không bao giờ lưu/ghi đè bằng dữ liệu rỗng, dở dang, hoặc lỗi.
 *   4. Bảo vệ set thủ công (origin: 'manual') không bị sync Quizlet ghi đè.
 *   5. Phân tách rạch ròi preview và save: previewOnly tuyệt đối không ghi store.
 *   6. Bảo vệ thế hệ huỷ (cancellation generation): huỷ kịp thời, không lưu kết quả muộn.
 *   7. Phân biệt rõ lỗi mạng với hết hạn phiên/đăng xuất thật; không tạo phiên đăng nhập giả.
 *   8. Tương thích UI contract về batch status, partial failures và progress events (onSyncProgress).
 * - `checkForUpdates` / `selectStudyFolder` cố ý bỏ trống (optional trong contract):
 *   mobile không có auto-updater/File System Access; UI đã có fallback thông báo
 *   desktop-only và auto-update tự đóng khi lỗi, nên không làm vỡ profile.
 */
import { Browser } from '@capacitor/browser'
import { Preferences } from '@capacitor/preferences'
import { CapacitorSetStore } from '../../../packages/data/src/CapacitorSetStore'
import type {
  AppPreferences,
  DataProvider,
  FetchResult,
  Flashcard,
  LoginStatus,
  RemoteSet,
  SetData,
  SetListItem,
  UpdateInfo,
} from '@zerotohero/shared'
import { UNTITLED_SET_TITLE, checkForUpdates as checkSharedUpdates } from '@zerotohero/shared'
import {
  getMobileScraper,
  type MobileBatchOptions,
  type MobileBatchResult,
  type MobileLoginResult,
  type MobileScraper,
  type MobileSyncProgress,
} from './mobileScraper'

export type MobileFetchBatchOptions = MobileBatchOptions
export type MobileFetchBatchResult = MobileBatchResult
export type SyncProgressData = MobileSyncProgress

export interface MobileDataProvider extends DataProvider {
  onSyncProgress?(callback: (data: SyncProgressData) => void): () => void
  offSyncProgress?(callback: (data: SyncProgressData) => void): void
}

export const MOBILE_PREFERENCES_KEY = 'ZTH_PREFERENCES'
export const MOBILE_LOGIN_STATUS_KEY = 'ZTH_LOGIN_STATUS'

/** Cùng shape mặc định với `packages/ui/src/preferences.ts`. */
export const DEFAULT_MOBILE_PREFERENCES: AppPreferences = {
  displayName: '',
  avatarUrl: '',
  studyFolder: '',
  autoSync: true,
  autoUpdate: false,
}

export interface MobileProviderOptions {
  /** Cho phép test/truyền store khác; mặc định `new CapacitorSetStore()`. */
  store?: CapacitorSetStore
  /** Cố định scraper; mặc định đọc `getMobileScraper()` mỗi lần gọi để lane native đăng ký muộn. */
  scraper?: MobileScraper
  preferencesKey?: string
  loginStatusKey?: string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return String(error)
}

function normalizeUser(value: unknown): NonNullable<LoginStatus['user']> | null {
  const record = asRecord(value)
  if (!record) return null
  const user: NonNullable<LoginStatus['user']> = {}
  if (typeof record.name === 'string' && record.name.trim()) user.name = record.name.trim()
  if (typeof record.username === 'string' && record.username.trim()) user.username = record.username.trim()
  if (typeof record.avatarUrl === 'string' && record.avatarUrl.trim()) user.avatarUrl = record.avatarUrl.trim()
  if (typeof record.email === 'string' && record.email.trim()) user.email = record.email.trim()
  return Object.keys(user).length > 0 ? user : null
}

function normalizePreferences(value: unknown): AppPreferences {
  const record = asRecord(value)
  if (!record) return { ...DEFAULT_MOBILE_PREFERENCES }
  return {
    displayName:
      typeof record.displayName === 'string'
        ? record.displayName
        : DEFAULT_MOBILE_PREFERENCES.displayName,
    avatarUrl:
      typeof record.avatarUrl === 'string'
        ? record.avatarUrl
        : DEFAULT_MOBILE_PREFERENCES.avatarUrl,
    studyFolder:
      typeof record.studyFolder === 'string'
        ? record.studyFolder
        : DEFAULT_MOBILE_PREFERENCES.studyFolder,
    autoSync:
      typeof record.autoSync === 'boolean'
        ? record.autoSync
        : DEFAULT_MOBILE_PREFERENCES.autoSync,
    autoUpdate:
      typeof record.autoUpdate === 'boolean'
        ? record.autoUpdate
        : DEFAULT_MOBILE_PREFERENCES.autoUpdate,
  }
}

function normalizeLoginStatus(value: unknown): LoginStatus | null {
  const record = asRecord(value)
  if (!record || typeof record.loggedIn !== 'boolean') return null
  const user = normalizeUser(record.user)
  const checkedAt =
    typeof record.checkedAt === 'string' && record.checkedAt
      ? record.checkedAt
      : new Date().toISOString()
  const status: LoginStatus = { loggedIn: record.loggedIn, checkedAt }
  if (user) status.user = user
  if (typeof record.error === 'string' && record.error) status.error = record.error
  return status
}

function loggedOutStatus(error?: string): LoginStatus {
  return {
    loggedIn: false,
    checkedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  }
}

/**
 * Kiểm tra xem title có phải là tiêu đề hợp lệ để hiển thị/lưu hay không.
 * Title không được rỗng, số thuần, placeholder dạng `Bộ <id>`, generic `UNTITLED_SET_TITLE`,
 * hoặc trùng với ID của bộ học.
 */
export function isUsableSetTitle(title: unknown, id?: string): title is string {
  if (typeof title !== 'string') return false
  const trimmed = title.trim()
  if (!trimmed) return false
  if (/^\d+$/.test(trimmed)) return false
  if (/^Bộ(\s+học)?\s+\d+$/i.test(trimmed)) return false
  if (trimmed === UNTITLED_SET_TITLE || trimmed === 'Bộ học mới') return false
  if (id !== undefined && trimmed === String(id).trim()) return false
  return true
}

/**
 * Xác định tiêu đề chuẩn khi lưu:
 * 1. Nếu set đã có title hợp lệ (người dùng đổi tên hoặc đã lưu), giữ nguyên tuyệt đối.
 * 2. Nếu chưa có hoặc title cũ không hợp lệ, lấy title mới từ scraper nếu hợp lệ.
 * 3. Nếu scraper không có title hợp lệ, dùng title từ options (preview/batch) nếu hợp lệ.
 * 4. Fallback về chuỗi rỗng để Store xử lý an toàn.
 */
export function resolveSetTitle(
  id: string,
  existing?: SetData | null,
  incomingTitle?: string,
  optsTitle?: string,
): string {
  if (existing && isUsableSetTitle(existing.title, id)) {
    return existing.title.trim()
  }
  if (isUsableSetTitle(incomingTitle, id)) {
    return incomingTitle.trim()
  }
  if (isUsableSetTitle(optsTitle, id)) {
    return optsTitle.trim()
  }
  return ''
}

/**
 * Hợp nhất trạng thái gắn sao của thẻ khi refetch hoặc batch:
 * - Ưu tiên khớp theo `termId` ổn định (kể cả khi thứ tự thẻ thay đổi).
 * - Nếu không có `termId`, khớp theo vị trí index và nội dung thuật ngữ + định nghĩa.
 * - Hỗ trợ các thẻ trùng lặp nội dung (duplicate terms) mà trạng thái sao khác nhau
 *   bằng hàng đợi phân bổ theo từng key `${term}\x00${definition}`.
 */
export function mergeStarredCards(
  incomingCards: Flashcard[],
  existingCards?: Flashcard[],
): Flashcard[] {
  if (!existingCards || existingCards.length === 0) {
    return incomingCards.map((c) => ({
      ...c,
      starred: Boolean(c.starred),
    }))
  }

  const byTermId = new Map<string, Flashcard>()
  const byKey = new Map<string, Flashcard[]>()

  for (const c of existingCards) {
    if (c.termId) {
      byTermId.set(c.termId, c)
    }
    const key = `${c.term}\x00${c.definition}`
    const list = byKey.get(key)
    if (list) {
      list.push(c)
    } else {
      byKey.set(key, [c])
    }
  }

  return incomingCards.map((c, i) => {
    // 1. Ưu tiên khớp theo stable termId
    if (c.termId && byTermId.has(c.termId)) {
      const hit = byTermId.get(c.termId)!
      if (hit.starred !== undefined) {
        return { ...c, starred: hit.starred }
      }
    }

    const key = `${c.term}\x00${c.definition}`

    // 2. Khớp cùng vị trí index nếu nội dung giống nhau
    const atIndex = existingCards[i]
    if (
      atIndex &&
      atIndex.term === c.term &&
      atIndex.definition === c.definition &&
      atIndex.starred !== undefined
    ) {
      const pool = byKey.get(key)
      if (pool) {
        const poolIdx = pool.indexOf(atIndex)
        if (poolIdx >= 0) pool.splice(poolIdx, 1)
      }
      return { ...c, starred: atIndex.starred }
    }

    // 3. Khớp từ hàng đợi duplicate pool cho cùng key
    const pool = byKey.get(key)
    if (pool && pool.length > 0) {
      const hit = pool.shift()!
      if (hit.starred !== undefined) {
        return { ...c, starred: hit.starred }
      }
    }

    // 4. Fallback khớp theo term cùng index
    if (atIndex && atIndex.term === c.term && atIndex.starred !== undefined) {
      return { ...c, starred: atIndex.starred }
    }

    // 5. Mặc định giữ giá trị hiện tại của thẻ hoặc false
    return { ...c, starred: Boolean(c.starred) }
  })
}

/**
 * Tạo provider bền vững cho shell Capacitor.
 * Hàm này chạy đồng bộ (không chặn render); hydrate Preferences diễn ra nền.
 */
export function createMobileProvider(options: MobileProviderOptions = {}): MobileDataProvider {
  const store = options.store ?? new CapacitorSetStore()
  const fixedScraper = options.scraper
  const resolveScraper: () => MobileScraper = fixedScraper
    ? () => fixedScraper
    : getMobileScraper
  const preferencesKey = options.preferencesKey ?? MOBILE_PREFERENCES_KEY
  const loginStatusKey = options.loginStatusKey ?? MOBILE_LOGIN_STATUS_KEY

  // Cache sync (localStorage) đã sẵn sàng ngay; Promise này chỉ bổ sung dữ liệu
  // từ Preferences khi localStorage bị xoá/trống (native first boot, eviction).
  const ready: Promise<void> = store
    .readAllAsync()
    .then(() => undefined)
    .catch((error: unknown) => {
      console.warn('[mobileProvider] hydrate Preferences thất bại, dùng localStorage', error)
    })

  const loginListeners = new Set<(status: LoginStatus) => void>()
  const progressListeners = new Set<(data: SyncProgressData) => void>()
  let syncGeneration = 0

  function assertCurrentSync(generation: number): void {
    if (generation !== syncGeneration) {
      throw Object.assign(new Error('Đã huỷ tải dữ liệu'), { code: 'CANCELLED' })
    }
  }

  function emitLoginStatus(status: LoginStatus): void {
    for (const listener of loginListeners) {
      try {
        listener(status)
      } catch (error) {
        console.warn('[mobileProvider] login listener lỗi', error)
      }
    }
  }

  function emitSyncProgress(data: SyncProgressData): void {
    for (const listener of progressListeners) {
      try {
        listener(data)
      } catch (error) {
        console.warn('[mobileProvider] progress listener lỗi', error)
      }
    }
  }

  async function readStoredJson(key: string): Promise<unknown> {
    try {
      const { value } = await Preferences.get({ key })
      if (value === null || value === '') return null
      return JSON.parse(value) as unknown
    } catch (error) {
      console.warn(`[mobileProvider] không đọc được ${key}`, error)
      return null
    }
  }

  async function persistLoginStatus(status: LoginStatus): Promise<void> {
    try {
      await Preferences.set({ key: loginStatusKey, value: JSON.stringify(status) })
    } catch (error) {
      // Không chặn luồng chỉ vì mirror thất bại — trạng thái vẫn trả về UI.
      console.warn('[mobileProvider] không lưu được trạng thái đăng nhập', error)
    }
  }

  function persistFetchedSet(
    data: SetData,
    fallbackSourceUrl: string,
  ): boolean {
    if (
      !data ||
      !data.id ||
      typeof data.id !== 'string' ||
      !data.id.trim() ||
      !Array.isArray(data.cards) ||
      data.cards.length === 0
    ) {
      return false
    }
    const existing = store.get(data.id)
    if (existing?.origin === 'manual') {
      return false
    }
    const finalTitle = resolveSetTitle(
      data.id,
      existing,
      data.title,
      undefined,
    )
    const mergedCards = mergeStarredCards(data.cards, existing?.cards)
    const author = data.author ?? existing?.author
    const newFetchedAt = new Date().toISOString()

    store.save({
      id: data.id,
      title: finalTitle,
      sourceUrl: data.sourceUrl || existing?.sourceUrl || fallbackSourceUrl,
      cards: mergedCards,
      ...(author ? { author } : {}),
      origin: existing?.origin ?? data.origin ?? 'quizlet',
      fetchedAt: newFetchedAt,
    })
    return true
  }

  return {
    // ---------------------------------------------------------------------
    // Preferences (persistent, không desktop-only)
    // ---------------------------------------------------------------------
    async getPreferences(): Promise<AppPreferences> {
      return normalizePreferences(await readStoredJson(preferencesKey))
    },

    async savePreferences(input: AppPreferences): Promise<AppPreferences> {
      const next = normalizePreferences(input)
      try {
        await Preferences.set({ key: preferencesKey, value: JSON.stringify(next) })
      } catch (error) {
        throw new Error(`Không lưu được thiết lập trên thiết bị: ${errorMessage(error)}`)
      }
      return next
    },

    // ---------------------------------------------------------------------
    // Login status (persistent) — phân biệt rõ lỗi mạng vs hết hạn/đăng xuất
    // ---------------------------------------------------------------------
    async getLoginStatus(opts?: { forceRefresh?: boolean } | boolean): Promise<LoginStatus> {
      const forceRefresh = typeof opts === 'boolean' ? opts : opts?.forceRefresh === true
      const stored = normalizeLoginStatus(await readStoredJson(loginStatusKey))

      if (forceRefresh) {
        const activeScraper = resolveScraper()
        if (typeof activeScraper.getLoginStatus === 'function') {
          try {
            const rawLive = await activeScraper.getLoginStatus()
            const live = normalizeLoginStatus(rawLive)
            if (live) {
              await persistLoginStatus(live)
              emitLoginStatus(live)
              return live
            }
          } catch (error) {
            const msg = errorMessage(error)
            const isAuthExpired =
              /needs_login|unauthorized|401|auth_required|hết hạn|not logged in/i.test(msg)
            if (isAuthExpired) {
              // Hết hạn phiên thực sự trên Quizlet: chuyển thành loggedOut
              const expiredStatus = loggedOutStatus(msg)
              await persistLoginStatus(expiredStatus)
              emitLoginStatus(expiredStatus)
              return expiredStatus
            }
            // Lỗi mạng hoặc timeout probe tạm thời:
            // Phân biệt với đăng xuất/hết hạn: giữ phiên đã lưu kèm cờ verifyFailed
            console.warn('[mobileProvider] không xác minh được phiên đăng nhập (lỗi mạng)', error)
            if (stored && stored.loggedIn) {
              return {
                ...stored,
                verifyFailed: true,
                error: msg,
              } as LoginStatus & { verifyFailed?: boolean }
            }
            return loggedOutStatus(msg)
          }
        }
      }

      return stored ?? loggedOutStatus()
    },

    async login(): Promise<LoginStatus> {
      let result: MobileLoginResult
      try {
        result = await resolveScraper().openLogin()
      } catch (error) {
        const status = loggedOutStatus(errorMessage(error))
        await persistLoginStatus(status)
        emitLoginStatus(status)
        return status
      }
      const user = normalizeUser(result?.user)
      if (!user) {
        // Tuyệt đối không giả lập đăng nhập thành công nếu không nhận được user thật
        const status = loggedOutStatus('Không nhận được thông tin tài khoản Quizlet')
        await persistLoginStatus(status)
        emitLoginStatus(status)
        return status
      }
      const status: LoginStatus = {
        loggedIn: true,
        checkedAt: new Date().toISOString(),
        user,
      }
      await persistLoginStatus(status)
      emitLoginStatus(status)
      return status
    },

    async logout(): Promise<void> {
      ++syncGeneration
      try {
        await resolveScraper().logout?.()
      } catch (error) {
        console.warn('[mobileProvider] scraper.logout lỗi, vẫn xoá trạng thái cục bộ', error)
      }
      const status = loggedOutStatus()
      try {
        await Preferences.remove({ key: loginStatusKey })
      } catch (error) {
        console.warn('[mobileProvider] không xoá được trạng thái đăng nhập', error)
      }
      emitLoginStatus(status)
    },

    onLoginStatusUpdated(callback: (status: LoginStatus) => void): () => void {
      loginListeners.add(callback)
      return () => {
        loginListeners.delete(callback)
      }
    },

    offLoginStatusUpdated(callback: (status: LoginStatus) => void): void {
      loginListeners.delete(callback)
    },

    // ---------------------------------------------------------------------
    // Sets (CapacitorSetStore: localStorage sync + Preferences mirror)
    // ---------------------------------------------------------------------
    async listSets(): Promise<SetListItem[]> {
      await ready
      return store.list()
    },

    async getSet(id: string): Promise<SetData | null> {
      await ready
      return store.get(id)
    },

    async removeSet(id: string): Promise<void> {
      await ready
      store.remove(id)
    },

    async updateSetTitle(setId: string, title: string): Promise<void> {
      await ready
      await store.updateSetTitle(setId, title)
    },

    async updateCardStarred(setId: string, cardIndex: number, starred: boolean): Promise<void> {
      await ready
      store.updateCardStarred(setId, cardIndex, starred)
    },

    async updateCardsStarred(
      setId: string,
      cardIndices: number[],
      starred: boolean,
    ): Promise<void> {
      await ready
      store.updateCardsStarred(setId, cardIndices, starred)
    },

    async setAllCardsStarred(setId: string, starred: boolean): Promise<void> {
      await ready
      store.setAllCardsStarred(setId, starred)
    },

    // ---------------------------------------------------------------------
    // Scraper (Android WebView; platform khác dùng stub báo lỗi rõ ràng)
    // ---------------------------------------------------------------------
    async fetchHocPhanSets(opts?: { headless?: boolean }): Promise<RemoteSet[]> {
      const generation = syncGeneration
      assertCurrentSync(generation)
      const sets = await resolveScraper().fetchSets(opts)
      assertCurrentSync(generation)
      return sets
    },

    async fetchHocPhanVocab(
      setId: string,
      opts?: { headless?: boolean },
    ): Promise<FetchResult> {
      const generation = syncGeneration
      assertCurrentSync(generation)
      const sid = String(setId ?? '').trim()
      const result = await resolveScraper().fetchVocab(sid, opts)
      await ready
      assertCurrentSync(generation)
      if (result.status === 'ready' && result.data) {
        if (Array.isArray(result.data.cards) && result.data.cards.length > 0) {
          const saved = persistFetchedSet(
            result.data,
            `https://quizlet.com/${result.data.id}-flash-cards/`,
          )
          if (saved) {
            const persisted = store.get(result.data.id)
            if (persisted) {
              return { status: 'ready', data: persisted }
            }
          }
        }
      }
      return result
    },

    async fetchHocPhanBatch(opts?: MobileBatchOptions): Promise<MobileBatchResult> {
      const generation = syncGeneration
      assertCurrentSync(generation)

      const wrappedOpts: MobileBatchOptions | undefined = opts
        ? {
            ...opts,
            onProgress: (msg: string) => {
              opts.onProgress?.(msg)
              emitSyncProgress({ step: 0, total: 0, message: msg })
            },
          }
        : undefined

      const batch = await resolveScraper().fetchBatch(wrappedOpts ?? opts)
      await ready
      assertCurrentSync(generation)

      let vocabs = batch.vocabs
      if (!(vocabs instanceof Map)) {
        vocabs = new Map(Object.entries(vocabs || {}))
        batch.vocabs = vocabs
      }

      // Preview-versus-save protection: previewOnly tuyệt đối không ghi store
      if (opts?.previewOnly) {
        return batch
      }

      const remoteById = new Map((batch.sets || []).map((set) => [set.id, set] as const))
      const resultsToSave = batch.results ?? []

      for (let i = 0; i < resultsToSave.length; i++) {
        assertCurrentSync(generation)
        const item = resultsToSave[i]
        // Never write empty/incomplete/error results
        if (!item || !item.id || !Array.isArray(item.cards) || item.cards.length === 0) {
          continue
        }
        const existing = store.get(item.id)
        // Preserve manual sets
        if (existing?.origin === 'manual') {
          continue
        }

        const remote = remoteById.get(item.id)
        const finalTitle = resolveSetTitle(
          item.id,
          existing,
          item.title,
          opts?.titles?.[item.id] || remote?.title,
        )
        const mergedCards = mergeStarredCards(item.cards, existing?.cards)
        const author = remote?.author ?? existing?.author

        const newFetchedAt = new Date().toISOString()
        const setData: SetData = {
          id: item.id,
          title: finalTitle,
          sourceUrl:
            remote?.url ||
            existing?.sourceUrl ||
            `https://quizlet.com/${item.id}-flash-cards/`,
          cards: mergedCards,
          ...(author ? { author } : {}),
          origin: existing?.origin ?? 'quizlet',
          fetchedAt: newFetchedAt,
        }
        store.save(setData)

        // Đồng bộ kết quả SetData mới (đã merge sao và title) vào vocabs map
        const curVocab = vocabs.get(item.id)
        if (curVocab?.status === 'ready') {
          vocabs.set(item.id, { status: 'ready', data: setData })
        }

        emitSyncProgress({
          step: i + 1,
          total: resultsToSave.length,
          currentId: item.id,
          message: `Đã lưu ${i + 1}/${resultsToSave.length} học phần`,
        })
      }

      // Cung cấp direct property access trên vocabs để tương thích cả Map lẫn Object
      for (const [k, v] of vocabs.entries()) {
        ;(vocabs as unknown as Record<string, unknown>)[k] = v
      }

      return batch
    },

    async fetchSet(sourceUrl: string): Promise<FetchResult> {
      const generation = syncGeneration
      assertCurrentSync(generation)
      const result = await resolveScraper().fetchSet(sourceUrl)
      await ready
      assertCurrentSync(generation)
      if (result.status === 'ready' && result.data) {
        if (Array.isArray(result.data.cards) && result.data.cards.length > 0) {
          const saved = persistFetchedSet(result.data, sourceUrl)
          if (saved) {
            const persisted = store.get(result.data.id)
            if (persisted) {
              return { status: 'ready', data: persisted }
            }
          }
        }
      }
      return result
    },

    // ---------------------------------------------------------------------
    // Progress Hooks (tương thích UI event onSyncProgress)
    // ---------------------------------------------------------------------
    onSyncProgress(callback: (data: SyncProgressData) => void): () => void {
      progressListeners.add(callback)
      return () => {
        progressListeners.delete(callback)
      }
    },

    offSyncProgress(callback: (data: SyncProgressData) => void): void {
      progressListeners.delete(callback)
    },

    // ---------------------------------------------------------------------
    // Khác
    // ---------------------------------------------------------------------
    async checkForUpdates(): Promise<UpdateInfo> {
      return checkSharedUpdates({ platform: 'android' })
    },

    async openExternal(url: string): Promise<void> {
      const trimmed = String(url ?? '').trim()
      if (!/^https?:\/\//i.test(trimmed)) {
        throw new Error('Chỉ hỗ trợ mở liên kết http/https')
      }
      await Browser.open({ url: trimmed })
    },

    async cancelSync(): Promise<{ ok: boolean }> {
      ++syncGeneration
      try {
        await resolveScraper().cancel()
        return { ok: true }
      } catch (error) {
        console.warn('[mobileProvider] không huỷ được thao tác tải', error)
        return { ok: false }
      }
    },

    async abortCurrentSync(): Promise<{ ok: boolean }> {
      ++syncGeneration
      try {
        await resolveScraper().cancel()
        return { ok: true }
      } catch (error) {
        console.warn('[mobileProvider] không huỷ được thao tác tải', error)
        return { ok: false }
      }
    },
  }
}
