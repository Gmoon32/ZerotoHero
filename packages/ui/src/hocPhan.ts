/**
 * hocPhan.ts — helper wrapper cho renderer sử dụng provider pipeline đã tích hợp.
 * - Ưu tiên window.quizletApi (Electron IPC) qua getDataProvider() singleton
 * - Fallback devMock nếu chạy ngoài Electron
 * - Không tạo logic riêng, 100% reuse ElectronProvider.fetchHocPhanSets/fetchHocPhanVocab
 * - Standalone CLI scripts/fetch-hoc-phan.ts giữ nguyên nhưng khi chạy trong Electron
 *   sẽ gọi window.quizletApi.fetchHocPhanSets() qua helper này.
 */
import type { FetchResult, RemoteSet } from '@zerotohero/shared'
import { getDataProvider } from './api'

export async function fetchHocPhanSets(opts?: { headless?: boolean }): Promise<RemoteSet[]> {
  const provider = getDataProvider() as unknown as {
    fetchHocPhanSets?: (o?: { headless?: boolean }) => Promise<RemoteSet[]>
  }
  if (typeof provider.fetchHocPhanSets === 'function') {
    const res = (await provider.fetchHocPhanSets(opts)) as unknown as RemoteSet[] | { error?: string }
    if (Array.isArray(res)) return res as RemoteSet[]
    // IPC error shape { error: string } — trả rỗng để UI không crash, log warn
    if (res && typeof res === 'object' && 'error' in (res as unknown as Record<string, unknown>)) {
      console.warn('[hocPhan] fetchHocPhanSets error', (res as { error?: string }).error)
      return []
    }
    return []
  }
  console.warn('[hocPhan] fetchHocPhanSets not available on provider')
  return []
}

export async function fetchHocPhanVocab(setId: string, opts?: { headless?: boolean }): Promise<FetchResult> {
  const sid = String(setId ?? '').trim()
  if (!sid) return { status: 'error', error: 'setId rỗng' }
  const provider = getDataProvider() as unknown as {
    fetchHocPhanVocab?: (id: string, o?: { headless?: boolean }) => Promise<FetchResult>
  }
  if (typeof provider.fetchHocPhanVocab === 'function') {
    try {
      const res = (await provider.fetchHocPhanVocab(sid, opts)) as unknown as FetchResult | { error?: string }
      if (res && typeof res === 'object' && 'status' in (res as unknown as Record<string, unknown>)) {
        return res as FetchResult
      }
      if (res && typeof res === 'object' && 'error' in (res as unknown as Record<string, unknown>)) {
        return { status: 'error', error: String((res as { error?: string }).error ?? 'unknown') }
      }
      return { status: 'error', error: 'fetchHocPhanVocab: invalid response' }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return { status: 'error', error: msg }
    }
  }
  return { status: 'error', error: 'fetchHocPhanVocab chưa hỗ trợ trên provider này' }
}

export async function fetchHocPhanBatch(opts?: { headless?: boolean; challengeTimeoutMs?: number; setIds?: string[]; previewOnly?: boolean; titles?: Record<string, string>; concurrency?: number }): Promise<{
  sets: RemoteSet[]
  vocabs: Map<string, FetchResult>
  results: Array<{ id: string; title: string; cards: import('@zerotohero/shared').Flashcard[] }>
  blockedIds: string[]
}> {
  const provider = getDataProvider() as unknown as {
    fetchHocPhanBatch?: (o?: { headless?: boolean; challengeTimeoutMs?: number; setIds?: string[]; previewOnly?: boolean; titles?: Record<string, string>; concurrency?: number }) => Promise<unknown>
    fetchHocPhanSets?: (o?: { headless?: boolean }) => Promise<RemoteSet[]>
    fetchHocPhanVocab?: (id: string, o?: { headless?: boolean }) => Promise<FetchResult>
  }
  if (typeof provider.fetchHocPhanBatch === 'function') {
    const res = (await provider.fetchHocPhanBatch(opts)) as unknown as {
      sets?: RemoteSet[]
      vocabs?: Map<string, FetchResult> | Record<string, FetchResult>
      results?: Array<{ id: string; title: string; cards: import('@zerotohero/shared').Flashcard[] }>
      blockedIds?: string[]
      error?: string
    }
    if (res && typeof res === 'object' && 'error' in (res as Record<string, unknown>) && !('sets' in (res as Record<string, unknown>))) {
      console.warn('[hocPhan] fetchHocPhanBatch error', (res as { error?: string }).error)
      return { sets: [], vocabs: new Map(), results: [], blockedIds: [] }
    }
    if (res && Array.isArray((res as { sets?: unknown }).sets)) {
      const sets = (res.sets ?? []) as RemoteSet[]
      // normalize vocabs: Map vs Record
      let vocabsMap: Map<string, FetchResult>
      if (res.vocabs instanceof Map) vocabsMap = res.vocabs as Map<string, FetchResult>
      else if (res.vocabs && typeof res.vocabs === 'object') {
        vocabsMap = new Map(Object.entries(res.vocabs as Record<string, FetchResult>))
      } else vocabsMap = new Map()
      const results = (res.results ?? []) as Array<{ id: string; title: string; cards: import('@zerotohero/shared').Flashcard[] }>
      const blockedIds = (res.blockedIds ?? []) as string[]
      return { sets, vocabs: vocabsMap, results, blockedIds }
    }
    console.warn('[hocPhan] fetchHocPhanBatch invalid response')
  }
  console.warn('[hocPhan] fetchHocPhanBatch not available')
  return { sets: [], vocabs: new Map(), results: [], blockedIds: [] }
}

// Re-export types for convenience
export type { RemoteSet, FetchResult }
