/**
 * devMock — nguồn dữ liệu giả lập để UI chạy standalone trong Vite preview
 * khi chưa có Electron bơm `window.quizletApi`.
 *
 * - fetchSet mô phỏng delay 800ms rồi trả về bộ mẫu.
 * - Trạng thái demo: URL chứa "blocked" -> blocked; "bad|error|fail" -> error.
 * - Chưa đăng nhập -> mọi yêu cầu fetchSet trả về needs_login (đúng thực tế
 *   vì Quizlet yêu cầu xác thực khi tải bộ học).
 */

import type {
  DataProvider,
  FetchResult,
  Flashcard,
  LoginStatus,
  SetData,
  SetListItem,
  SyncResult,
  UpdateInfo,
} from '@zerotohero/shared'
import { checkForUpdates } from '@zerotohero/shared'

/* ---------- Dữ liệu mẫu: từ vựng IELTS thật ---------- */

const IELTS_WRITING: Flashcard[] = [
  {
    term: 'cohesive',
    definition: 'Gắn kết, mạch lạc (về văn bản/lập luận).',
  },
  {
    term: 'coherence',
    definition: 'Tính logic, nhất quán và dễ theo dõi của văn bản/lập luận.',
  },
  {
    term: 'integrate',
    definition: 'Kết hợp hai hay nhiều thứ để chúng hoạt động hiệu quả cùng nhau.',
  },
  {
    term: 'paraphrase',
    definition: 'Diễn đạt lại một ý bằng từ ngữ khác, thường để rõ ràng hoặc ngắn gọn hơn.',
  },
  {
    term: 'mitigate',
    definition: 'Làm giảm mức độ gây hại, nghiêm trọng hoặc đau đớn của điều gì đó.',
  },
  {
    term: 'exacerbate',
    definition: 'Làm cho một vấn đề, tình huống xấu hoặc cảm xúc tiêu cực trở nên tồi tệ hơn.',
  },
  {
    term: 'feasible',
    definition: 'Khả thi; có thể thực hiện hoặc đạt được một cách thực tế.',
  },
  {
    term: 'ambiguous',
    definition: 'Có nhiều hơn một cách hiểu; không rõ ràng hoặc không xác định.',
  },
  {
    term: 'meticulous',
    definition: 'Cẩn thận và chính xác, chú ý kỹ lưỡng đến từng chi tiết.',
  },
  {
    term: 'plausible',
    definition: 'Có vẻ hợp lý hoặc có khả năng đúng.',
  },
]

const IELTS_SPEAKING: Flashcard[] = [
  {
    term: 'moreover',
    definition: 'Hơn nữa; dùng để bổ sung thông tin củng cố cho luận điểm trước đó.',
  },
  {
    term: 'nevertheless',
    definition: 'Tuy nhiên; dùng để giới thiệu một ý trái ngược với ý đã nêu.',
  },
  {
    term: 'consequently',
    definition: 'Do đó; dùng để chỉ kết quả xảy ra vì một điều gì đó trước đó.',
  },
  {
    term: 'arguably',
    definition: 'Có thể nói rằng; dùng để nêu quan điểm mà người khác có thể tranh cãi.',
  },
  {
    term: 'conversely',
    definition: 'Ngược lại; dùng khi giới thiệu một quan điểm đảo ngược.',
  },
  {
    term: 'notably',
    definition: 'Đặc biệt là; theo cách quan trọng hoặc đáng chú ý rõ ràng.',
  },
]

/* ---------- Kho dữ liệu nội bộ ---------- */

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

let loggedIn = false

const store = new Map<string, SetData>()

function seed() {
  const now = Date.now()
  const writing: SetData = {
    id: '1234567',
    title: 'IELTS Writing — Từ vựng cốt lõi',
    sourceUrl:
      'https://quizlet.com/vn/1234567-ielts-writing-vocabulary-flash-cards/',
    cards: IELTS_WRITING,
    author: 'Winter_Study',
    origin: 'quizlet',
    fetchedAt: new Date(now - 86_400_000).toISOString(), // hôm qua
  }
  const speaking: SetData = {
    id: '7654321',
    title: 'IELTS Speaking — Từ nối & Cụm từ',
    sourceUrl:
      'https://quizlet.com/vn/7654321-ielts-speaking-linkers-flash-cards/',
    cards: IELTS_SPEAKING,
    author: 'Winter_Study',
    origin: 'quizlet',
    fetchedAt: new Date(now).toISOString(),
  }
  store.set(writing.id, writing)
  store.set(speaking.id, speaking)
}

seed()

/* ---------- Triển khai DataProvider ---------- */

export const devMock: DataProvider = {
  async getLoginStatus(): Promise<LoginStatus> {
    return {
      loggedIn,
      checkedAt: new Date().toISOString(),
      ...(loggedIn ? { user: { name: 'Người dùng Demo', username: 'demo_user' } } : {}),
    }
  },

  async login(): Promise<LoginStatus> {
    await delay(500)
    loggedIn = true
    return {
      loggedIn: true,
      checkedAt: new Date().toISOString(),
      user: { name: 'Người dùng Demo', username: 'demo_user' },
    }
  },

  async logout(): Promise<void> {
    loggedIn = false
  },

  async fetchSet(sourceUrl: string): Promise<FetchResult> {
    const url = sourceUrl.trim()
    await delay(800)

    if (!/^https?:\/\//i.test(url)) {
      return { status: 'error', error: 'URL không hợp lệ. Hãy dán đường dẫn đầy đủ của bộ học Quizlet.' }
    }

    // Các mốc demo để kiểm thử trạng thái lỗi
    if (/blocked/i.test(url)) {
      return { status: 'blocked', error: 'Quizlet đã chặn yêu cầu này.' }
    }
    if (/bad|error|fail/i.test(url)) {
      return { status: 'error', error: 'Không thể tải bộ học từ URL này.' }
    }

    if (!loggedIn) {
      return { status: 'needs_login', error: 'Cần đăng nhập để tải bộ học.' }
    }

    const id = url.match(/(\d{4,})/)?.[1] ?? String(Date.now()).slice(-7)
    const existing = store.get(id)
    if (existing) {
      return { status: 'ready', data: existing }
    }

    // Fix slug numeric bug: với URL https://quizlet.com/1000000003/1234567 thì pop="1234567" → slug số thuần → title số
    // Derive rawPop an toàn (strip query), loại prefix số- , normalize dashes, kiểm tra numeric
    const rawPop = (url.split('?')[0].split('/').filter(Boolean).pop() ?? '').trim()
    let slug = rawPop.replace(/^\d+-/, '').replace(/[-_]+/g, ' ').trim()
    if (/^\d+$/.test(slug) || !slug) {
      slug = ''
    } else {
      // Capitalize từng từ (giữ behaviour cũ, chỉ áp dụng khi slug hợp lệ)
      slug = slug.replace(/\b\w/g, (c) => c.toUpperCase())
    }
    // Đảm bảo title không bao giờ là số thuần và không trùng id
    if (/^\d+$/.test(slug) || slug === id) slug = ''
    const title = slug || 'Bộ học mới'

    const set: SetData = {
      id,
      title,
      sourceUrl: url,
      cards: [...IELTS_WRITING],
      author: 'Winter_Study',
      origin: 'quizlet',
      fetchedAt: new Date().toISOString(),
    }
    store.set(id, set)
    return { status: 'ready', data: set }
  },

  async listSets(): Promise<SetListItem[]> {
    await delay(400)
    return [...store.values()].map((s) => ({
      id: s.id,
      title: s.title,
      sourceUrl: s.sourceUrl,
      cardCount: s.cards.length,
      ...(s.author ? { author: s.author } : {}),
      origin: s.origin ?? 'quizlet',
      fetchedAt: s.fetchedAt,
    }))
  },

  async getSet(id: string): Promise<SetData | null> {
    await delay(300)
    return store.get(id) ?? null
  },

  async removeSet(id: string): Promise<void> {
    await delay(250)
    store.delete(id)
  },

  async updateSetTitle(setId: string, title: string): Promise<void> {
    await delay(150)
    const set = store.get(setId)
    if (!set) {
      throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    }
    const trimmed = String(title ?? '').trim()
    if (!trimmed) throw new Error('Tiêu đề bộ học không được để trống')
    if (/^\d+$/.test(trimmed)) throw new Error('Tiêu đề bộ học không được chỉ gồm chữ số')
    if (/^Bộ \d+$/.test(trimmed)) throw new Error(`Tiêu đề bộ học không hợp lệ: "${trimmed}"`)
    if (trimmed === 'Bộ học chưa đặt tên') {
      throw new Error('Tiêu đề bộ học không được là "Bộ học chưa đặt tên"')
    }
    store.set(setId, { ...set, title: trimmed, updatedAt: Date.now() })
  },

  async fetchHocPhanSets(_opts?: { headless?: boolean }): Promise<import('@zerotohero/shared').RemoteSet[]> {
    void _opts
    await delay(400)
    // demo: return all seeded sets as RemoteSet
    return [...store.values()].map((s) => ({ id: s.id, title: s.title, termCount: s.cards.length, url: s.sourceUrl, author: s.author ?? null }))
  },

  async fetchHocPhanVocab(setId: string, _opts?: { headless?: boolean }): Promise<FetchResult> {
    void _opts
    await delay(400)
    const s = store.get(String(setId))
    if (s) return { status: 'ready', data: s }
    return { status: 'error', error: `Không tìm thấy set ${setId} trong devMock` }
  },

  async fetchHocPhanBatch(_opts?: { headless?: boolean; challengeTimeoutMs?: number; setIds?: string[]; previewOnly?: boolean; titles?: Record<string, string>; concurrency?: number }): Promise<{
    sets: import('@zerotohero/shared').RemoteSet[]
    vocabs: Map<string, FetchResult>
    results: Array<{ id: string; title: string; cards: Flashcard[] }>
    blockedIds: string[]
  }> {
    // Gate fix: previewOnly => chỉ trả sets, không trả vocabs/results để mô phỏng không fetch trước confirm
    if (_opts?.previewOnly) {
      await delay(200)
      const sets: import('@zerotohero/shared').RemoteSet[] = [...store.values()].map((s) => ({ id: s.id, title: s.title, termCount: s.cards.length, url: s.sourceUrl, author: s.author ?? null }))
      return { sets, vocabs: new Map(), results: [], blockedIds: [] }
    }
    void _opts
    await delay(400)
    const allSets: import('@zerotohero/shared').RemoteSet[] = [...store.values()].map((s) => ({ id: s.id, title: s.title, termCount: s.cards.length, url: s.sourceUrl, author: s.author ?? null }))
    // Gate fix: nếu có setIds thì chỉ trả vocabs/results cho filtered ids
    let filteredIds: string[] | null = null
    try {
      const maybe = (_opts as unknown as { setIds?: string[] })?.setIds
      if (Array.isArray(maybe) && maybe.length > 0) filteredIds = maybe.map((x) => String(x).trim())
    } catch {}
    const sets = filteredIds ? allSets.filter((s) => filteredIds!.includes(s.id)) : allSets
    const vocabs = new Map<string, FetchResult>()
    const results: Array<{ id: string; title: string; cards: Flashcard[] }> = []
    const blockedIds: string[] = []
    for (const s of store.values()) {
      if (filteredIds && !filteredIds.includes(s.id)) continue
      const res: FetchResult = { status: 'ready', data: s }
      vocabs.set(s.id, res)
      results.push({ id: s.id, title: s.title, cards: s.cards })
    }
    // Nếu caller chỉ định ids không có trong store, vẫn trả sets nhưng vocabs rỗng cho ids đó (giữ API shape)
    return { sets, vocabs, results, blockedIds }
  },

  async openExternal(_url: string): Promise<void> {
    // No-op trong môi trường dev (không có shell Electron).
  },

  async updateCardStarred(setId: string, cardIndex: number, starred: boolean): Promise<void> {
    await delay(150)
    const set = store.get(setId)
    if (!set) {
      throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    }
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= set.cards.length) {
      throw new Error(
        `Chỉ số thẻ không hợp lệ: ${cardIndex} (bộ học "${setId}" có ${set.cards.length} thẻ)`
      )
    }
    set.cards[cardIndex] = { ...set.cards[cardIndex], starred }
  },

  async updateCardsStarred(setId: string, cardIndices: number[], starred: boolean): Promise<void> {
    await delay(150)
    const set = store.get(setId)
    if (!set) {
      throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    }
    const targetSet = new Set(cardIndices)
    set.cards = set.cards.map((c, i) => (targetSet.has(i) ? { ...c, starred } : c))
  },

  async setAllCardsStarred(setId: string, starred: boolean): Promise<void> {
    await delay(150)
    const set = store.get(setId)
    if (!set) {
      throw new Error(`Không tìm thấy bộ học với id: ${setId}`)
    }
    set.cards = set.cards.map((c) => ({ ...c, starred }))
  },

  async checkForUpdates(): Promise<UpdateInfo> {
    return checkForUpdates()
  },

  async cancelSync(): Promise<{ ok: true }> {
    return { ok: true }
  },

  async abortCurrentSync(): Promise<{ ok: true }> {
    return { ok: true }
  },
}

