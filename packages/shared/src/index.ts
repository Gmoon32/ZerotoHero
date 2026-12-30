import type { AppPreferences, UpdateInfo } from './preferences'
export type { AppPreferences, UpdateInfo } from './preferences'
export * from './update'
export { toErrorMessage, isAbortError, AppError } from './error'
export { getQuizletUserDataDir, getQuizletUserDataDirSync, getRealChromeUserDataDir } from './paths'
export * from './platform'
export {
  CHROME_VERSION,
  CHROME_MAJOR_VERSION,
  CHROME_UA,
  CHROME_SEC_CH_UA,
  CHROME_SEC_CH_UA_FULL_VERSION,
  CHROME_SEC_CH_UA_FULL_VERSION_LIST,
  CHROME_SEC_CH_UA_MOBILE,
  CHROME_SEC_CH_UA_PLATFORM,
  CHROME_SEC_CH_UA_ARCH,
  CHROME_SEC_CH_UA_BITNESS,
  CHROME_SEC_CH_UA_PLATFORM_VERSION,
  CHROME_SEC_CH_UA_MODEL,
  CHROME_ACCEPT_LANGUAGE,
  CHROME_BRANDS,
  CHROME_FULL_VERSION_LIST,
  CHROME_PLATFORM,
  CHROME_ARCH,
  CHROME_BITNESS,
  CHROME_MODEL,
  CHROME_MOBILE,
  CHROME_HIGH_ENTROPY,
} from './chrome'
export type { ChromeBrand } from './chrome'

/** Shared data contract giữa data layer, native RPC và UI. */

export interface Flashcard {
  termId?: string
  term: string
  definition: string
  imageUrl?: string
  starred?: boolean
}

/**
 * Contract: `title` không được là chuỗi số thuần (ví dụ "1234567" hay "  00123  ").
 * - Store tầng `save()` phải chặn title numeric/rỗng và fallback về `'Bộ học chưa đặt tên'`
 *   hoặc giữ `existing.title` hợp lệ.
 * - `list()` phải normalize title numeric thành fallback để UI không hiện số trần.
 * Helpers `isNumericTitle` / `normalizeTitle` bên dưới là source of truth cho contract này.
 */
export const UNTITLED_SET_TITLE = 'Bộ học chưa đặt tên'

/** Trả về true nếu `t` sau khi trim chỉ gồm chữ số (ví dụ "123", "  007  "). */
export function isNumericTitle(t: string): boolean {
  return /^\d+$/.test(t.trim())
}

/** Chuẩn hoá title: trim + nếu rỗng hoặc số thuần → fallback `UNTITLED_SET_TITLE`. */
export function normalizeTitle(t: string): string {
  const trimmed = t.trim()
  if (!trimmed || isNumericTitle(trimmed)) return UNTITLED_SET_TITLE
  return trimmed
}

/**
 * Nguồn gốc bộ học.
 * - `quizlet`: bộ được scrape/đồng bộ từ Quizlet.
 * - `manual`: bộ do người dùng tự tạo/thêm — không được tự động dọn dẹp khi đồng bộ.
 * Bộ cũ trong sets.json không có field này được coi là `quizlet`.
 */
export type SetOrigin = 'quizlet' | 'manual'

export interface SetData {
  /** Số định danh của set (segment số cuối trong URL). */
  id: string
  /**
   * Tiêu đề hiển thị của bộ học.
   * CONTRACT: không được là số thuần — nếu nguồn trả về slug/id số, caller/store
   * phải normalize về `UNTITLED_SET_TITLE` ("Bộ học chưa đặt tên").
   * @see isNumericTitle
   * @see normalizeTitle
   */
  title: string
  sourceUrl: string
  cards: Flashcard[]
  /** Username tác giả bộ học (nếu lấy được từ Quizlet). */
  author?: string
  /** Nguồn gốc bộ học — optional để tương thích sets.json cũ (missing = `quizlet`). */
  origin?: SetOrigin
  /** ISO timestamp */
  fetchedAt: string
  /** Tổng số thẻ trong bộ học — cache từ cards.length, optional để tương thích sets.json cũ. */
  termCount?: number
  /** Hash nội dung cards (djb2 trên term+definition) để skip ghi khi không đổi. */
  contentHash?: string
  /** Thời điểm cập nhật gần nhất (unix ms). Dùng number để dễ so sánh/sort, optional để tương thích cũ. */
  updatedAt?: number
}

export type FetchStatus =
  | 'idle'
  | 'needs_login'
  | 'fetching'
  | 'ready'
  | 'blocked'
  | 'error'

export interface FetchResult {
  status: FetchStatus
  data?: SetData
  error?: string
}

export interface LoginStatus {
  loggedIn: boolean
  /** ISO timestamp */
  checkedAt: string
  /** Thông tin người dùng đã đăng nhập (nếu có). */
  user?: {
    name?: string
    username?: string
    avatarUrl?: string
    email?: string
  }
  /** Thông báo lỗi (ví dụ: hết thời gian, bị hủy). */
  error?: string
}

export interface SetListItem {
  id: string
  title: string
  sourceUrl: string
  cardCount: number
  /** Username tác giả bộ học (optional — sets.json cũ không có field này). */
  author?: string
  /** Nguồn gốc bộ học — optional; missing được UI coi là `quizlet`. */
  origin?: SetOrigin
  /** ISO timestamp */
  fetchedAt: string
}

export type SyncStatus =
  | 'idle'
  | 'needs_login'
  | 'syncing'
  | 'ready'
  | 'error'

export interface SyncResult {
  status: SyncStatus
  /** Các set mới phát hiện trên Quizlet và đã tải về trong lần sync này. */
  newSets?: SetListItem[]
  /** Các set đã có local nhưng nội dung đã cập nhật trên remote và vừa được tải lại. */
  updatedSets?: SetListItem[]
  /** Id các set đã bị xóa trên remote so với local (nếu phát hiện được). */
  removedIds?: string[]
  /** Thời điểm sync hoàn tất (ISO string). */
  syncedAt?: string
  error?: string
}

/**
 * Interface duy nhất giữa app và nguồn dữ liệu.
 * Electron: triển khai bằng PlaywrightProvider (IPC).
 * Web/mobile: triển khai bằng WebViewProvider (Capacitor) về sau.
 */
export type SyncErrorCode =
  | 'CAPTCHA_GATE_TIMEOUT'
  | 'CAPTCHA_EXPAND_BLOCKED'
  | 'CAPTCHA_GATE_FAILED'
  | 'FETCH_TIMEOUT'
  | 'SYNC_ENGINE_EXIT'
  | 'NETWORK_ERROR'
  | 'UNKNOWN'
export const SYNC_ERROR_CODES: readonly SyncErrorCode[] = [
  'CAPTCHA_GATE_TIMEOUT',
  'CAPTCHA_EXPAND_BLOCKED',
  'CAPTCHA_GATE_FAILED',
  'FETCH_TIMEOUT',
  'SYNC_ENGINE_EXIT',
  'NETWORK_ERROR',
  'UNKNOWN',
] as const

export interface RemoteSet {
  id: string
  title: string
  termCount: number
  url: string | null
  author?: string | null
}
export type HocPhanSet = RemoteSet
export type HocPhanRemoteSet = RemoteSet
export type HocPhanFetchResult = FetchResult

export interface DataProvider {
  getPreferences?(): Promise<AppPreferences>
  savePreferences?(input: AppPreferences): Promise<AppPreferences>
  checkForUpdates?(): Promise<UpdateInfo>
  selectStudyFolder?(): Promise<string | null>
  getLoginStatus(opts?: { forceRefresh?: boolean } | boolean): Promise<LoginStatus>
  /** Mở cửa sổ trình duyệt thật để người dùng đăng nhập 1 lần. */
  login(): Promise<LoginStatus>
  /** Xóa phiên đăng nhập (cookie/storage) của Quizlet. */
  logout(): Promise<void>
  /** @deprecated use fetchHocPhanVocab/fetchHocPhanBatch */
  fetchSet?(sourceUrl: string): Promise<FetchResult>
  listSets(): Promise<SetListItem[]>
  getSet(id: string): Promise<SetData | null>
  removeSet(id: string): Promise<void>
  /**
   * Đổi tên hiển thị của bộ học.
   * Tầng store validate: trim, reject rỗng/số thuần/placeholder `Bộ <id>`/`Bộ học chưa đặt tên`.
   * Ném lỗi nếu set không tồn tại hoặc title không hợp lệ.
   */
  updateSetTitle(setId: string, title: string): Promise<void>
  /** @deprecated per-set wrappers — use fetchHocPhanBatch (single-context) */
  fetchHocPhanSets?(opts?: { headless?: boolean }): Promise<RemoteSet[]>
  /** @deprecated per-set wrapper — use fetchHocPhanBatch */
  fetchHocPhanVocab?(setId: string, opts?: { headless?: boolean }): Promise<FetchResult>
  /** Học phần BATCH: single persistentContext for whole operation — 100% parity scripts/fetch-hoc-phan.ts SINGLE-CONTEXT (recommended)
   * Gate fix: previewOnly => chỉ scrape sets (Jump back in), không fetch vocab, không save. Khi user bấm Đồng bộ mới gọi với setIds filtered.
   */
  fetchHocPhanBatch?(opts?: { headless?: boolean; challengeTimeoutMs?: number; onProgress?: (msg: string) => void; setIds?: string[]; previewOnly?: boolean; titles?: Record<string, string>; concurrency?: number }): Promise<{
    sets: RemoteSet[]
    vocabs: Map<string, FetchResult>
    results: Array<{ id: string; title: string; cards: Flashcard[] }>
    blockedIds: string[]
  }>
  /** Mở link ngoài bằng trình duyệt hệ thống (chỉ chấp nhận http/https). */
  openExternal(url: string): Promise<void>
  /**
   * Gắn/bỏ gắn sao cho một thẻ của set.
   * Dùng index trong cards[] vì thẻ không có id ổn định.
   * Ném lỗi nếu set không tồn tại hoặc index vượt phạm vi.
   */
  updateCardStarred(setId: string, cardIndex: number, starred: boolean): Promise<void>
  /**
   * Gắn/bỏ gắn sao cho nhiều thẻ theo danh sách index.
   */
  updateCardsStarred(setId: string, cardIndices: number[], starred: boolean): Promise<void>
  /**
   * Gắn hoặc bỏ gắn sao toàn bộ thẻ trong học phần.
   */
  setAllCardsStarred(setId: string, starred: boolean): Promise<void>
  /** fix-5: lắng nghe enrich login sau optimistic (optional, Electron only) */
  onLoginStatusUpdated?: (callback: (status: LoginStatus) => void) => () => void
  offLoginStatusUpdated?: (callback: (status: LoginStatus) => void) => void
  /** cancel ongoing sync-engine child (used by Huỷ button) */
  cancelSync?: () => Promise<{ ok: boolean }>
  abortCurrentSync?: () => Promise<{ ok: boolean }>
}
