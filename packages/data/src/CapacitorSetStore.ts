import type { ISetStore } from './setStore.js'
import type { Flashcard, SetData, SetListItem } from '@zerotohero/shared'

/**
 * Capacitor-backed store cho mobile (Android/iOS) và fallback web.
 *
 * Ưu tiên storage:
 * 1) @capacitor/preferences (async, native) nếu có — load qua dynamic import để không hard dep.
 * 2) localStorage fallback (sync) — chạy tốt trong Capacitor WebView và browser thuần.
 * 3) In-memory cache nếu cả hai không khả dụng (ví dụ: SSR / Node test).
 *
 * Lưu ý:
 * - ISetStore là sync API (list/get/save...). Do Preferences là async nên sync methods
 *   dùng localStorage + in-memory cache. Các helper async (loadPrefs/readAllAsync...)
 *   được cung cấp để tương lai migrate hoàn toàn sang Preferences/Filesystem.
 * - TODO: nếu cần lưu lượng lớn (> 5MB) hãy chuyển sang @capacitor/filesystem
 *   với file `zth_sets.json` trong Documents/Data directory.
 */

const STORAGE_KEY = 'ZTH_SETS'

// Local helpers — mirror @zerotohero/shared contract (fix-8: NEW rỗng/numeric giữ "" không persist placeholder, UI displayTitle sẽ fallback)
// Exp-9: cũng coi `Bộ 123...` là placeholder invalid (sync parity), để retry lấy tên thật qua scrape/og:title
const UNTITLED_TITLE = 'Bộ học chưa đặt tên'
function isNumericTitleLocal(t: string): boolean {
  const trimmed = t.trim()
  if (/^\d+$/.test(trimmed)) return true
  if (/^Bộ \d+$/.test(trimmed)) return true
  return false
}
function isValidTitle(t: string | undefined | null): boolean {
  if (typeof t !== 'string') return false
  const trimmed = t.trim()
  if (!trimmed) return false
  if (/^\d+$/.test(trimmed)) return false
  if (/^Bộ \d+$/.test(trimmed)) return false
  return true
}
function normalizeTitleLocal(t: string): string {
  const trimmed = t.trim()
  if (!trimmed || isNumericTitleLocal(trimmed)) return UNTITLED_TITLE
  return trimmed
}
/** Validate title do người dùng nhập khi đổi tên — mirror FileSetStore, không cho placeholder ghi đè title thật. */
function validateSetTitle(title: string): string {
  const trimmed = String(title ?? '').trim()
  if (!trimmed) throw new Error('Tiêu đề bộ học không được để trống')
  if (/^\d+$/.test(trimmed)) throw new Error('Tiêu đề bộ học không được chỉ gồm chữ số')
  if (/^Bộ \d+$/.test(trimmed)) throw new Error(`Tiêu đề bộ học không hợp lệ: "${trimmed}"`)
  if (trimmed === UNTITLED_TITLE) throw new Error(`Tiêu đề bộ học không được là "${UNTITLED_TITLE}"`)
  return trimmed
}

type CapacitorPreferences = {
  get(options: { key: string }): Promise<{ value: string | null }>
  set(options: { key: string; value: string }): Promise<void>
  remove(options: { key: string }): Promise<void>
}

/** Wrapper thường (không thenable) quanh plugin proxy. */
type LoadedPreferences = { prefs: CapacitorPreferences }

/**
 * Dynamic import Preferences — không thêm dependency cứng.
 * Nếu chưa cài @capacitor/preferences thì trả về null và dùng localStorage.
 *
 * Trả về object wrapper thay vì chính plugin proxy: plugin Capacitor là thenable,
 * nên nếu async function resolve trực tiếp proxy, JS sẽ gọi `Preferences.then()`
 * và Capacitor reject với UNIMPLEMENTED — khiến mirror Preferences không bao giờ chạy.
 */
async function loadPrefs(): Promise<LoadedPreferences | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore - optional peer dep, may not be installed in web/desktop build
    const mod = await import('@capacitor/preferences')
    const prefs = (mod as unknown as { Preferences?: CapacitorPreferences })?.Preferences
    return prefs ? { prefs } : null
  } catch {
    return null
  }
}

/**
 * Optional Filesystem loader — giữ stub để mở rộng khi cần lưu file lớn.
 * Hiện chưa dùng trong sync path, chỉ comment hướng dẫn.
 */
async function loadFilesystem(): Promise<unknown | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore - optional peer dep
    const mod = await import('@capacitor/filesystem')
    return (mod as unknown as { Filesystem?: unknown })?.Filesystem ?? null
  } catch {
    return null
  }
}
// Mark as used to avoid unused warning (future use)
void loadFilesystem
void loadPrefs

function getLocalStorage(): Storage | null {
  try {
    const g = globalThis as unknown as {
      localStorage?: Storage
      window?: { localStorage?: Storage }
    }
    if (g.localStorage) return g.localStorage
    if (g.window?.localStorage) return g.window.localStorage
  } catch {
    // ignore
  }
  return null
}

function safeJsonParse(raw: string | null): SetData[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed as SetData[]
    return []
  } catch {
    // Corrupted JSON -> reset (avoid infinite parse loop)
    return []
  }
}

/**
 * CapacitorSetStore — implements ISetStore sync với fallback chain:
 * Preferences (async) -> localStorage (sync) -> memory.
 *
 * Đảm bảo type-safe, xử lý JSON parse error, không dùng any bừa.
 */
export class CapacitorSetStore implements ISetStore {
  private cache: SetData[] | null = null
  private readonly storageKey: string
  /** Serialize các lần mirror sang Preferences để snapshot mới nhất luôn thắng. */
  private persistQueue: Promise<void> = Promise.resolve()

  constructor(storageKey = STORAGE_KEY) {
    this.storageKey = storageKey
  }

  /** djb2 hash — đồng bộ với FileSetStore để giữ contentHash nhất quán. */
  private hashCards(cards: Flashcard[]): string {
    const str = JSON.stringify(
      cards.map((c) => `${c.term}\x00${c.definition}\x00${c.starred ? '1' : '0'}\x00${c.imageUrl ?? ''}`),
    )
    let h = 5381
    for (let i = 0; i < str.length; i++) {
      h = ((h * 33) ^ str.charCodeAt(i)) >>> 0
    }
    return h.toString(16).padStart(8, '0')
  }

  // ---------------------------------------------------------------------------
  // Sync helpers (dùng cho ISetStore sync API)
  // ---------------------------------------------------------------------------

  private readAllSync(): SetData[] {
    if (this.cache !== null) return this.cache

    const ls = getLocalStorage()
    if (ls) {
      try {
        const raw = ls.getItem(this.storageKey)
        const data = safeJsonParse(raw)
        this.cache = data
        // Nếu raw tồn tại nhưng parse fail (corrupted) -> đã trả về [], xóa key để tránh lặp lỗi
        if (raw !== null && data.length === 0) {
          try {
            const maybeCorrupted = raw.trim()
            if (maybeCorrupted.length > 0 && maybeCorrupted !== '[]') {
              // Attempts to detect corrupted JSON: if raw not empty and not "[]", but parsed as []
              // Could be due to parse error — optionally clear
              // Keep behaviour conservative: don't auto-clear unless JSON.parse threw
              // safeJsonParse already handled throw -> return []
              // We explicitly check if raw is not valid JSON
              try {
                JSON.parse(raw)
              } catch {
                ls.removeItem(this.storageKey)
              }
            }
          } catch {
            // ignore removal error
          }
        }
        return this.cache
      } catch {
        this.cache = []
        return this.cache
      }
    }

    // No localStorage (e.g., Node test) -> memory only
    this.cache = []
    return this.cache
  }

  private writeAllSync(data: SetData[]): void {
    this.cache = data
    const json = JSON.stringify(data)
    const ls = getLocalStorage()
    if (ls) {
      try {
        ls.setItem(this.storageKey, json)
      } catch {
        // QuotaExceededError or SecurityError — ignore, keep in memory
      }
    }
    // Fire-and-forget sync to Capacitor Preferences nếu có (không block sync API).
    // Xếp hàng tuần tự để lần ghi sau không bị lần ghi chậm trước đó đè lên.
    // Không await để giữ ISetStore sync.
    this.persistQueue = this.persistQueue
      .then(async () => {
        const loaded = await loadPrefs()
        if (loaded) {
          await loaded.prefs.set({ key: this.storageKey, value: json })
        }
      })
      .catch(() => {
        // ignore async persist error — localStorage/memory vẫn là source of truth cho sync path
      })
  }

  // ---------------------------------------------------------------------------
  // Async helpers (để future mobile code dùng trực tiếp Preferences)
  // ---------------------------------------------------------------------------

  /**
   * Đọc async: localStorage là bản mới nhất (ghi sync ở mọi mutation), Preferences
   * chỉ là mirror bền dùng khi localStorage trống/bị xoá.
   *
   * Bug cũ: luôn đọc Preferences trước rồi gán `cache`, nên một mirror write đang
   * chờ (hoặc CapacitorStorage.* cũ trên web) có thể đè lên dữ liệu mới hơn trong
   * localStorage/cache. Giờ chỉ hydrate từ Preferences khi localStorage chưa có key,
   * và mirror ngược lại localStorage để các lần đọc sync sau thấy dữ liệu.
   */
  async readAllAsync(): Promise<SetData[]> {
    const ls = getLocalStorage()
    if (ls) {
      try {
        if (ls.getItem(this.storageKey) !== null) return this.readAllSync()
      } catch {
        // localStorage bị chặn — thử Preferences bên dưới
      }
    }

    // localStorage chưa có snapshot -> thử mirror bền từ Preferences.
    try {
      const loaded = await loadPrefs()
      if (loaded) {
        const { value } = await loaded.prefs.get({ key: this.storageKey })
        if (value !== null) {
          const data = safeJsonParse(value)
          this.cache = data
          if (ls) {
            try {
              ls.setItem(this.storageKey, value)
            } catch {
              // quota/security — vẫn giữ cache in-memory
            }
          }
          return data
        }
      }
    } catch {
      // ignore prefs error -> fallback sync path
    }

    return this.readAllSync()
  }

  async writeAllAsync(data: SetData[]): Promise<void> {
    this.cache = data
    const json = JSON.stringify(data)

    // Try Preferences
    try {
      const loaded = await loadPrefs()
      if (loaded) {
        await loaded.prefs.set({ key: this.storageKey, value: json })
        // Also mirror to localStorage for sync readers
        const ls = getLocalStorage()
        if (ls) {
          try {
            ls.setItem(this.storageKey, json)
          } catch {}
        }
        return
      }
    } catch {
      // fallthrough to localStorage
    }

    // Fallback localStorage
    const ls = getLocalStorage()
    if (ls) {
      try {
        ls.setItem(this.storageKey, json)
      } catch {}
    }
  }

  async clearAsync(): Promise<void> {
    this.cache = []
    try {
      const loaded = await loadPrefs()
      if (loaded) {
        await loaded.prefs.remove({ key: this.storageKey })
      }
    } catch {}
    const ls = getLocalStorage()
    if (ls) {
      try {
        ls.removeItem(this.storageKey)
      } catch {}
    }
  }

  // ---------------------------------------------------------------------------
  // ISetStore impl (sync) — khớp FileSetStore
  // ---------------------------------------------------------------------------

  list(): SetListItem[] {
    return this.readAllSync()
      .slice()
      .sort((a, b) => (a.fetchedAt < b.fetchedAt ? 1 : -1))
      .map((s) => ({
        id: s.id,
        title: isValidTitle(s.title) ? s.title.trim() : (s.title?.trim() && !isNumericTitleLocal(s.title) ? s.title.trim() : ''),
        sourceUrl: s.sourceUrl,
        cardCount: s.cards.length,
        ...(s.author ? { author: s.author } : {}),
        origin: s.origin ?? 'quizlet',
        fetchedAt: s.fetchedAt,
      }))
  }

  get(id: string): SetData | null {
    return this.readAllSync().find((s) => s.id === id) ?? null
  }

  save(data: SetData): void {
    const contentHash = this.hashCards(data.cards)
    const termCount = data.cards.length
    const updatedAt = Date.now()
    const enriched: SetData = { ...data, contentHash, termCount, updatedAt }

    const all = this.readAllSync()
    const idx = all.findIndex((s) => s.id === enriched.id)

    // Fix numeric title bug (fix-8): KHÔNG persist placeholder cho NEW — giữ "" để retry, UI displayTitle fallback
    if (!enriched.title?.trim() || isNumericTitleLocal(enriched.title)) {
      if (idx >= 0) {
        const existing = all[idx] as SetData
        if (isValidTitle(existing.title)) {
          console.warn(
            `[CapacitorSetStore] Bỏ qua title số thuần/rỗng "${enriched.title}" cho set ${enriched.id}, giữ title cũ "${existing.title}"`,
          )
          enriched.title = existing.title
        } else {
          console.warn(
            `[CapacitorSetStore] Title số thuần/rỗng "${enriched.title}" cho set ${enriched.id}, giữ rỗng để retry (không lưu placeholder)`,
          )
          enriched.title = ''
        }
      } else {
        console.warn(
          `[CapacitorSetStore] Title số thuần/rỗng "${enriched.title}" cho set mới ${enriched.id}, giữ rỗng để retry — UI sẽ hiện "Bộ ${enriched.id}"`,
        )
        enriched.title = ''
      }
    }

    if (idx >= 0) {
      const existing = all[idx] as SetData
      const existingHash = existing.contentHash ?? this.hashCards(existing.cards)
      // Giữ origin manual nếu caller cũ không truyền origin (missing = quizlet chỉ áp dụng cho sets.json cũ).
      if (enriched.origin === undefined && existing.origin !== undefined) enriched.origin = existing.origin
      if (
        existingHash === contentHash &&
        existing.title === enriched.title &&
        existing.sourceUrl === enriched.sourceUrl &&
        existing.author === enriched.author &&
        (existing.origin ?? 'quizlet') === (enriched.origin ?? 'quizlet') &&
        existing.cards.length === enriched.cards.length &&
        existing.fetchedAt === enriched.fetchedAt
      ) {
        return
      }
      all[idx] = enriched
    } else {
      all.push(enriched)
    }
    this.writeAllSync(all)
  }

  remove(id: string): void {
    const all = this.readAllSync()
    const filtered = all.filter((s) => s.id !== id)
    if (filtered.length === all.length) return
    this.writeAllSync(filtered)
  }

  async updateSetTitle(setId: string, title: string): Promise<void> {
    const set = this.get(setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    const trimmed = validateSetTitle(title)
    // save() chỉ fallback khi title rỗng/numeric/placeholder → title hợp lệ luôn được giữ nguyên
    this.save({ ...set, title: trimmed })
  }

  updateCardStarred(setId: string, cardIndex: number, starred: boolean): void {
    const set = this.get(setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= set.cards.length) {
      throw new Error(`Chỉ số thẻ không hợp lệ: ${cardIndex} (bộ học "${setId}" có ${set.cards.length} thẻ)`)
    }
    const cards = set.cards.map((c, i) => (i === cardIndex ? { ...c, starred } : c))
    this.save({ ...set, cards })
  }

  updateCardsStarred(setId: string, cardIndices: number[], starred: boolean): void {
    const set = this.get(setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    const targetSet = new Set(cardIndices)
    const cards = set.cards.map((c, i) => (targetSet.has(i) ? { ...c, starred } : c))
    this.save({ ...set, cards })
  }

  setAllCardsStarred(setId: string, starred: boolean): void {
    const set = this.get(setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    const cards = set.cards.map((c) => ({ ...c, starred }))
    this.save({ ...set, cards })
  }

  // ---------------------------------------------------------------------------
  // Compatibility aliases cho spec cũ (listSets/getSet/createSet... ) — async
  // Mỗi thao tác đọc/ghi JSON qua Preferences/localStorage như yêu cầu.
  // ---------------------------------------------------------------------------

  /** Alias async cho list() — dùng Preferences nếu có, else localStorage */
  async listSets(): Promise<SetListItem[]> {
    const all = await this.readAllAsync()
    return all
      .slice()
      .sort((a, b) => (a.fetchedAt < b.fetchedAt ? 1 : -1))
      .map((s) => ({
        id: s.id,
        title: isValidTitle(s.title) ? s.title.trim() : (s.title?.trim() && !isNumericTitleLocal(s.title) ? s.title.trim() : ''),
        sourceUrl: s.sourceUrl,
        cardCount: s.cards.length,
        ...(s.author ? { author: s.author } : {}),
        origin: s.origin ?? 'quizlet',
        fetchedAt: s.fetchedAt,
      }))
  }

  async getSet(id: string): Promise<SetData | null> {
    const all = await this.readAllAsync()
    return all.find((s) => s.id === id) ?? null
  }

  async createSet(data: SetData): Promise<void> {
    const all = await this.readAllAsync()
    const contentHash = this.hashCards(data.cards)
    const enriched: SetData = { ...data, contentHash, termCount: data.cards.length, updatedAt: Date.now() }
    // Sanitize numeric/rỗng title for new set — giữ "" để retry, UI displayTitle fallback
    if (!enriched.title?.trim() || isNumericTitleLocal(enriched.title)) {
      console.warn(
        `[CapacitorSetStore] Title số thuần/rỗng "${enriched.title}" trong createSet ${enriched.id}, giữ rỗng để retry — UI sẽ hiện "Bộ ${enriched.id}"`,
      )
      enriched.title = ''
    }
    all.push(enriched)
    await this.writeAllAsync(all)
  }

  async updateSet(data: SetData): Promise<void> {
    const all = await this.readAllAsync()
    const idx = all.findIndex((s) => s.id === data.id)
    const contentHash = this.hashCards(data.cards)
    const enriched: SetData = { ...data, contentHash, termCount: data.cards.length, updatedAt: Date.now() }
    // Sanitize numeric/rỗng title — giữ existing nếu hợp lệ, else giữ "" để retry (fix-8)
    if (!enriched.title?.trim() || isNumericTitleLocal(enriched.title)) {
      if (idx >= 0) {
        const existing = all[idx] as SetData
        if (isValidTitle(existing.title)) {
          console.warn(
            `[CapacitorSetStore] Bỏ qua title số thuần/rỗng "${enriched.title}" trong updateSet ${enriched.id}, giữ title cũ "${existing.title}"`,
          )
          enriched.title = existing.title
        } else {
          console.warn(
            `[CapacitorSetStore] Title số thuần/rỗng "${enriched.title}" trong updateSet ${enriched.id}, giữ rỗng để retry`,
          )
          enriched.title = ''
        }
      } else {
        console.warn(
          `[CapacitorSetStore] Title số thuần/rỗng "${enriched.title}" trong updateSet mới ${enriched.id}, giữ rỗng để retry — UI sẽ hiện "Bộ ${enriched.id}"`,
        )
        enriched.title = ''
      }
    }
    if (idx >= 0) all[idx] = enriched
    else all.push(enriched)
    await this.writeAllAsync(all)
  }

  async deleteSet(id: string): Promise<void> {
    const all = await this.readAllAsync()
    const filtered = all.filter((s) => s.id !== id)
    if (filtered.length !== all.length) await this.writeAllAsync(filtered)
  }

  async addTerm(setId: string, term: Flashcard): Promise<void> {
    const all = await this.readAllAsync()
    const set = all.find((s) => s.id === setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    set.cards = [...set.cards, term]
    set.termCount = set.cards.length
    set.contentHash = this.hashCards(set.cards)
    set.updatedAt = Date.now()
    await this.writeAllAsync(all)
  }

  async upsertTerm(setId: string, index: number, term: Flashcard): Promise<void> {
    const all = await this.readAllAsync()
    const set = all.find((s) => s.id === setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    if (!Number.isInteger(index) || index < 0) throw new Error(`Chỉ số thẻ không hợp lệ: ${index}`)
    if (index >= set.cards.length) {
      set.cards = [...set.cards, term]
    } else {
      set.cards = set.cards.map((c, i) => (i === index ? { ...c, ...term } : c))
    }
    set.termCount = set.cards.length
    set.contentHash = this.hashCards(set.cards)
    set.updatedAt = Date.now()
    await this.writeAllAsync(all)
  }

  async deleteTerm(setId: string, index: number): Promise<void> {
    const all = await this.readAllAsync()
    const set = all.find((s) => s.id === setId)
    if (!set) throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    if (!Number.isInteger(index) || index < 0 || index >= set.cards.length) {
      throw new Error(`Chỉ số thẻ không hợp lệ: ${index} (bộ học "${setId}" có ${set.cards.length} thẻ)`)
    }
    set.cards = set.cards.filter((_, i) => i !== index)
    set.termCount = set.cards.length
    set.contentHash = this.hashCards(set.cards)
    set.updatedAt = Date.now()
    await this.writeAllAsync(all)
  }

  /** Flush alias — Capacitor localStorage ghi ngay, không cần debounce như FileSetStore */
  flush(): void {
    // No-op: writeAllSync already flushes synchronously.
    // Giữ method để tương thích factory/tests gọi flush() trước khi thoát app.
  }
}
