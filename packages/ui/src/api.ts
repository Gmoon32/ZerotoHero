/** Renderer API: WebView2 injects a private RPC provider before App loads.
 * Standalone previews and mobile use the existing local provider fallback.
 */
import type { DataProvider } from '@zerotohero/shared'
import { getOsType, isCapacitor, isWebView2 } from '@zerotohero/shared/platform'
import { createSetStore } from '@zerotohero/data'
import type { ISetStore } from '@zerotohero/data'
import { devMock } from './devMock'

declare global {
  interface Window {
    quizletApi?: DataProvider
  }
}
let cachedProvider: DataProvider | null = null
let cached: ISetStore | null = null

export function getDataProvider(): DataProvider {
  const injected = typeof window !== 'undefined' ? window.quizletApi : undefined
  if (injected && injected !== devMock) cachedProvider = injected
  return cachedProvider ?? (cachedProvider = devMock)
}
export const createDataProvider = getDataProvider
export function getSetStore(): ISetStore {
  return cached ?? (cached = createSetStore())
}
export const getDataProviderStore = getSetStore
export const api: DataProvider = getDataProvider()
export function getPlatformInfo() {
  return {
    os: getOsType(),
    isWebView2: isWebView2(),
    isCapacitor: isCapacitor(),
  }
}
export { getOsType, isCapacitor, isWebView2 }
export function resetDataProviderCache(): void {
  cachedProvider = null
  cached = null
}

export async function fetchHocPhanSets(opts?: {
  headless?: boolean
}): Promise<import('@zerotohero/shared').RemoteSet[]> {
  const p = getDataProvider() as unknown as {
    fetchHocPhanSets?: (o?: {
      headless?: boolean
    }) => Promise<import('@zerotohero/shared').RemoteSet[]>
  }
  if (typeof p.fetchHocPhanSets === 'function') {
    const r = await p.fetchHocPhanSets(opts)
    return Array.isArray(r) ? r : []
  }
  return []
}

export async function fetchHocPhanVocab(
  setId: string,
  opts?: { headless?: boolean },
): Promise<import('@zerotohero/shared').FetchResult> {
  const p = getDataProvider() as unknown as {
    fetchHocPhanVocab?: (
      id: string,
      o?: { headless?: boolean },
    ) => Promise<import('@zerotohero/shared').FetchResult>
  }
  if (typeof p.fetchHocPhanVocab === 'function')
    return p.fetchHocPhanVocab(String(setId ?? '').trim(), opts)
  return { status: 'error', error: 'fetchHocPhanVocab chưa hỗ trợ' }
}

export async function fetchHocPhanBatch(opts?: {
  headless?: boolean
  challengeTimeoutMs?: number
  setIds?: string[]
  previewOnly?: boolean
  titles?: Record<string, string>
  concurrency?: number
}): Promise<{
  sets: import('@zerotohero/shared').RemoteSet[]
  vocabs: Map<string, import('@zerotohero/shared').FetchResult>
  results: Array<{
    id: string
    title: string
    cards: import('@zerotohero/shared').Flashcard[]
  }>
  blockedIds: string[]
}> {
  const p = getDataProvider() as unknown as {
    fetchHocPhanBatch?: (o?: {
      headless?: boolean
      challengeTimeoutMs?: number
      setIds?: string[]
      previewOnly?: boolean
      titles?: Record<string, string>
      concurrency?: number
    }) => Promise<{
      sets: import('@zerotohero/shared').RemoteSet[]
      vocabs:
        | Map<string, import('@zerotohero/shared').FetchResult>
        | Record<string, import('@zerotohero/shared').FetchResult>
      results: Array<{
        id: string
        title: string
        cards: import('@zerotohero/shared').Flashcard[]
      }>
      blockedIds: string[]
    }>
    fetchHocPhanSets?: (o?: {
      headless?: boolean
    }) => Promise<import('@zerotohero/shared').RemoteSet[]>
    fetchHocPhanVocab?: (
      id: string,
      o?: { headless?: boolean },
    ) => Promise<import('@zerotohero/shared').FetchResult>
  }
  if (typeof p.fetchHocPhanBatch === 'function') {
    const res = await p.fetchHocPhanBatch(opts)
    if (res && Array.isArray((res as { sets?: unknown }).sets)) {
      let vocabsMap: Map<string, import('@zerotohero/shared').FetchResult>
      if ((res as { vocabs?: unknown }).vocabs instanceof Map)
        vocabsMap = (
          res as {
            vocabs: Map<string, import('@zerotohero/shared').FetchResult>
          }
        ).vocabs
      else if (
        (res as { vocabs?: unknown }).vocabs &&
        typeof (res as { vocabs: unknown }).vocabs === 'object'
      ) {
        vocabsMap = new Map(
          Object.entries(
            (
              res as {
                vocabs: Record<string, import('@zerotohero/shared').FetchResult>
              }
            ).vocabs,
          ),
        )
      } else vocabsMap = new Map()
      return {
        sets: (res as { sets: import('@zerotohero/shared').RemoteSet[] }).sets,
        vocabs: vocabsMap,
        results:
          (
            res as {
              results: Array<{
                id: string
                title: string
                cards: import('@zerotohero/shared').Flashcard[]
              }>
            }
          ).results ?? [],
        blockedIds: (res as { blockedIds: string[] }).blockedIds ?? [],
      }
    }
  }
  console.warn('[api] fetchHocPhanBatch not available')
  return { sets: [], vocabs: new Map(), results: [], blockedIds: [] }
}

export async function cancelSync(): Promise<{ ok: boolean }> {
  const p = getDataProvider() as unknown as {
    cancelSync?: () => Promise<{ ok: boolean }>
    abortCurrentSync?: () => Promise<{ ok: boolean }>
  }
  if (typeof p.cancelSync === 'function') return p.cancelSync()
  if (typeof p.abortCurrentSync === 'function') return p.abortCurrentSync()
  return { ok: true }
}

// Detailed course helpers stay in hocPhan.ts to avoid a circular import.
