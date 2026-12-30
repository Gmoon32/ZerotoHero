/**
 * MobileScraper — ranh giới giữa `DataProvider` mobile và phần fetch Quizlet native.
 *
 * Lane WebView native (Kotlin/Swift plugin) chỉ cần implement interface này rồi gọi
 * `setMobileScraper(...)` (hoặc thay implementation trong `getMobileScraper`) mà
 * không phải sửa `mobileProvider.ts` hay UI.
 *
 * Android đăng ký AndroidScraper trong mobileBridge trước UI; platform khác dùng
 * stub báo lỗi rõ ràng, tránh âm thầm rơi về `devMock`.
 */
import type { FetchResult, Flashcard, LoginStatus, RemoteSet } from '@zerotohero/shared'

/** Kết quả `openLogin` khi scraper native mở được phiên Quizlet thật. */
export interface MobileLoginResult {
  user?: NonNullable<LoginStatus['user']>
}

export interface MobileScraperOptions {
  headless?: boolean
}

export interface MobileSyncProgress {
  step: number
  total: number
  currentId?: string
  message?: string
}

export interface MobileBatchOptions extends MobileScraperOptions {
  challengeTimeoutMs?: number
  onProgress?: (message: string) => void
  setIds?: string[]
  previewOnly?: boolean
  titles?: Record<string, string>
  concurrency?: number
}

export interface MobileBatchResult {
  sets: RemoteSet[]
  vocabs: Map<string, FetchResult>
  results: Array<{ id: string; title: string; cards: Flashcard[] }>
  blockedIds: string[]
}

/**
 * Hợp đồng tối thiểu provider cần. Implementation thật nằm ở lane native:
 * - `openLogin`: mở WebView/custom tab có UI đăng nhập Quizlet và resolve khi xong.
 * - `fetchSets` / `fetchVocab` / `fetchBatch` / `fetchSet`: scrape bằng WebView native.
 * - `cancel`: huỷ thao tác đang chạy (nút Huỷ trên UI).
 * - `getLoginStatus` (optional): xác minh lại phiên đã lưu khi UI yêu cầu forceRefresh.
 * - `logout` (optional): xoá cookie/storage Quizlet trong WebView native.
 */
export interface MobileScraper {
  openLogin(): Promise<MobileLoginResult>
  fetchSets(opts?: MobileScraperOptions): Promise<RemoteSet[]>
  fetchVocab(setId: string, opts?: MobileScraperOptions): Promise<FetchResult>
  fetchBatch(opts?: MobileBatchOptions): Promise<MobileBatchResult>
  fetchSet(sourceUrl: string): Promise<FetchResult>
  cancel(): Promise<void>
  getLoginStatus?(): Promise<LoginStatus | null>
  logout?(): Promise<void>
  onProgress?(callback: (data: MobileSyncProgress) => void): () => void
}

export const MOBILE_FETCH_UNSUPPORTED_MESSAGE = 'Chưa hỗ trợ tải Quizlet trên Android'
export const MOBILE_LOGIN_UNSUPPORTED_MESSAGE =
  'Đăng nhập Quizlet sẽ được hỗ trợ qua WebView mobile'

/** Stub tạm thời — không giả lập dữ liệu, chỉ báo chưa hỗ trợ. */
class StubMobileScraper implements MobileScraper {
  async openLogin(): Promise<MobileLoginResult> {
    throw new Error(MOBILE_LOGIN_UNSUPPORTED_MESSAGE)
  }

  async fetchSets(_opts?: MobileScraperOptions): Promise<RemoteSet[]> {
    throw new Error(MOBILE_FETCH_UNSUPPORTED_MESSAGE)
  }

  async fetchVocab(_setId: string, _opts?: MobileScraperOptions): Promise<FetchResult> {
    throw new Error(MOBILE_FETCH_UNSUPPORTED_MESSAGE)
  }

  async fetchBatch(_opts?: MobileBatchOptions): Promise<MobileBatchResult> {
    throw new Error(MOBILE_FETCH_UNSUPPORTED_MESSAGE)
  }

  async fetchSet(_sourceUrl: string): Promise<FetchResult> {
    throw new Error(MOBILE_FETCH_UNSUPPORTED_MESSAGE)
  }

  async cancel(): Promise<void> {
    // Không có thao tác native nào đang chạy.
  }
}

let currentScraper: MobileScraper = new StubMobileScraper()

/** Provider gọi hàm này mỗi lần fetch để lane native có thể đăng ký muộn. */
export function getMobileScraper(): MobileScraper {
  return currentScraper
}

/** Lane native đăng ký implementation thật (thay cho stub) mà không đổi provider. */
export function setMobileScraper(scraper: MobileScraper): void {
  currentScraper = scraper
}
