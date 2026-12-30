import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Flashcard, SetData, SetListItem } from '@zerotohero/shared'

// Local helpers — mirror @zerotohero/shared contract to avoid runtime cross-package import issues
// Contract mới (fix-8): title rỗng/số thuần cho NEW không persist placeholder "Bộ học chưa đặt tên" — giữ "" để retry/detail lấy lại, UI displayTitle sẽ hiện "Bộ ${id}"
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
/** Validate title do người dùng nhập khi đổi tên — không cho placeholder/generic ghi đè title thật. */
function validateSetTitle(title: string): string {
  const trimmed = String(title ?? '').trim()
  if (!trimmed) throw new Error('Tiêu đề bộ học không được để trống')
  if (/^\d+$/.test(trimmed)) throw new Error('Tiêu đề bộ học không được chỉ gồm chữ số')
  if (/^Bộ \d+$/.test(trimmed)) throw new Error(`Tiêu đề bộ học không hợp lệ: "${trimmed}"`)
  if (trimmed === UNTITLED_TITLE) throw new Error(`Tiêu đề bộ học không được là "${UNTITLED_TITLE}"`)
  return trimmed
}

// Backward-compat aliases cho factory/provider spec cũ (spec yêu cầu StoredSet/Term)
export type StoredSet = SetData
export type Term = Flashcard

/**
 * Interface trừu tượng cho store — chuẩn bị cho 4 OS (Windows/Mac/Android/iOS).
 * FileSetStore: Node/Electron (JSON file). CapacitorSetStore: mobile (Filesystem/IndexedDB).
 */
export interface ISetStore {
  list(): SetListItem[]
  get(id: string): SetData | null
  save(data: SetData): void
  remove(id: string): void
  updateSetTitle(setId: string, title: string): Promise<void>
  updateCardStarred(setId: string, cardIndex: number, starred: boolean): void
  updateCardsStarred(setId: string, cardIndices: number[], starred: boolean): void
  setAllCardsStarred(setId: string, starred: boolean): void
}

/**
 * Lưu trữ các set đã fetch dưới dạng file JSON (sets.json) trong storeDir.
 * Ghi atomic: ghi file tạm rồi rename để tránh hỏng file khi crash.
 * Có cache in-memory + debounce 200ms để tránh ghi liên tục khi updateCardStarred nhanh.
 */
export class FileSetStore implements ISetStore {
  private readonly filePath: string
  private cache: SetData[] | null = null
  private dirty = false
  private writeTimer: ReturnType<typeof setTimeout> | null = null
  private readonly WRITE_DEBOUNCE_MS = 200

  constructor(storeDir: string) {
    this.filePath = join(storeDir, 'sets.json')
  }

  /** djb2 hash trên term+definition+starred của cards, trả về hex string. */
  private hashCards(cards: Flashcard[]): string {
    const str = JSON.stringify(
      cards.map((c) => `${c.term}\x00${c.definition}\x00${c.starred ? '1' : '0'}\x00${c.imageUrl ?? ''}`)
    )
    let h = 5381
    for (let i = 0; i < str.length; i++) {
      h = ((h * 33) ^ str.charCodeAt(i)) >>> 0
    }
    return h.toString(16).padStart(8, '0')
  }

  private readAll(): SetData[] {
    if (this.cache !== null) return this.cache
    if (!existsSync(this.filePath)) {
      this.cache = []
      return this.cache
    }
    try {
      const raw = readFileSync(this.filePath, 'utf-8')
      const parsed: unknown = JSON.parse(raw)
      this.cache = Array.isArray(parsed) ? (parsed as SetData[]) : []
      return this.cache
    } catch {
      this.cache = []
      return this.cache
    }
  }

  private writeAll(data: SetData[]): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    const tmpPath = `${this.filePath}.tmp-${Date.now()}`
    writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
    renameSync(tmpPath, this.filePath)
  }

  private flushSync(): void {
    if (this.cache === null || !this.dirty) return
    this.writeAll(this.cache)
    this.dirty = false
  }

  private scheduleFlush(): void {
    if (this.writeTimer) clearTimeout(this.writeTimer)
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null
      this.flushSync()
    }, this.WRITE_DEBOUNCE_MS)
  }

  /** Ép ghi ngay lập tức (hữu ích cho test hoặc trước khi thoát app). */
  flush(): void {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer)
      this.writeTimer = null
    }
    this.flushSync()
  }

  /** Danh sách set, mới nhất (theo fetchedAt) lên trước. */
  list(): SetListItem[] {
    return this.readAll()
      .slice()
      .sort((a, b) => (a.fetchedAt < b.fetchedAt ? 1 : -1))
      .map((s) => ({
        id: s.id,
        // KHÔNG persist placeholder: nếu title rỗng/numeric thì trả "" để UI displayTitle hiện "Bộ ${id}" và lần sau có thể cập nhật
        title: isValidTitle(s.title) ? s.title.trim() : (s.title?.trim() && !isNumericTitleLocal(s.title) ? s.title.trim() : ''),
        sourceUrl: s.sourceUrl,
        cardCount: s.cards.length,
        ...(s.author ? { author: s.author } : {}),
        origin: s.origin ?? 'quizlet',
        fetchedAt: s.fetchedAt,
      }))
  }

  get(id: string): SetData | null {
    return this.readAll().find((s) => s.id === id) ?? null
  }

  /** Upsert theo id. Tự tính contentHash/termCount/updatedAt nếu thiếu; skip ghi nếu hash không đổi. */
  save(data: SetData): void {
    const contentHash = this.hashCards(data.cards)
    const termCount = data.cards.length
    const updatedAt = Date.now()
    const enriched: SetData = { ...data, contentHash, termCount, updatedAt }

    const all = this.readAll()
    const idx = all.findIndex((s) => s.id === enriched.id)

    // Fix numeric title bug (fix-8): KHÔNG persist "Bộ học chưa đặt tên" cho NEW — giữ "" để retry/detail lấy lại, UI displayTitle sẽ hiện "Bộ ${id}"
    if (!enriched.title?.trim() || isNumericTitleLocal(enriched.title)) {
      if (idx >= 0) {
        const existing = all[idx] as SetData
        if (isValidTitle(existing.title)) {
          console.warn(
            `[FileSetStore] Bỏ qua title số thuần/rỗng "${enriched.title}" cho set ${enriched.id}, giữ title cũ "${existing.title}"`,
          )
          enriched.title = existing.title
        } else {
          console.warn(
            `[FileSetStore] Title số thuần/rỗng "${enriched.title}" cho set ${enriched.id}, giữ rỗng để retry (không lưu placeholder)`,
          )
          enriched.title = ''
        }
      } else {
        console.warn(
          `[FileSetStore] Title số thuần/rỗng "${enriched.title}" cho set mới ${enriched.id}, giữ rỗng để retry — UI sẽ hiện "Bộ ${enriched.id}"`,
        )
        enriched.title = ''
      }
    }

    if (idx >= 0) {
      const existing = all[idx] as SetData
      const existingHash = existing.contentHash ?? this.hashCards(existing.cards)
      // Giữ origin manual nếu caller cũ không truyền origin (missing = quizlet chỉ áp dụng cho sets.json cũ).
      if (enriched.origin === undefined && existing.origin !== undefined) enriched.origin = existing.origin
      // Optimization: skip write nếu hash + các field hiển thị không đổi
      if (
        existingHash === contentHash &&
        existing.title === enriched.title &&
        existing.sourceUrl === enriched.sourceUrl &&
        existing.author === enriched.author &&
        (existing.origin ?? 'quizlet') === (enriched.origin ?? 'quizlet') &&
        existing.cards.length === enriched.cards.length
      ) {
        return
      }
      all[idx] = enriched
    } else {
      all.push(enriched)
    }
    this.cache = all
    this.dirty = true
    this.scheduleFlush()
  }

  remove(id: string): void {
    const all = this.readAll()
    const filtered = all.filter((s) => s.id !== id)
    if (filtered.length === all.length) return
    this.cache = filtered
    this.dirty = true
    this.scheduleFlush()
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
      throw new Error(
        `Chỉ số thẻ không hợp lệ: ${cardIndex} (bộ học "${setId}" có ${set.cards.length} thẻ)`
      )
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
}

/**
 * Giữ `export class SetStore` để không break import cũ:
 * `apps/desktop/electron/electronProvider.ts:2 import { SetStore } from '@zerotohero/data'`
 * SetStore kế thừa toàn bộ caching/debounce logic từ FileSetStore.
 */
export class SetStore extends FileSetStore {}

// CapacitorSetStore implementation moved to ./CapacitorSetStore.ts để tách OS-specific logic.
// Re-export ở index.ts để giữ public API `import { CapacitorSetStore } from '@zerotohero/data'`.
// (Không re-export tại đây để tránh circular dependency type-only: CapacitorSetStore -> ISetStore -> setStore)

