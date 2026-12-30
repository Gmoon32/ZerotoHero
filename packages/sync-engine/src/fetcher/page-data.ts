/** Read only the requested set's hydrated data, never recommendations or account state. */
import type { Page } from 'playwright'
declare const document: any
declare const window: any
export type Term = { term: string; definition: string }
export interface PageVocabulary {
  terms: Term[]
  expectedCount?: number
  title?: string
}

export function parseStudiableItems(items: unknown, setId: string): Term[] {
  if (!Array.isArray(items)) return []
  return items.filter(item => item && !item.isDeleted && (item.studiableContainerId == null || String(item.studiableContainerId) === setId)).map(item => {
    const text = (media: any): string => Array.isArray(media)
      ? media.filter(m => m && (typeof m.plainText === 'string' || typeof m.text === 'string')).map(m => String(m.plainText ?? m.text).trim()).join('\n') : ''
    if (Array.isArray(item.cardSides)) {
      const word = item.cardSides.find((s: any) => s.label === 'word') ?? item.cardSides.find((s: any) => s.sideId === 0)
      const definition = item.cardSides.find((s: any) => s.label === 'definition') ?? item.cardSides.find((s: any) => s.sideId === 1)
      return { term: text(word?.media), definition: text(definition?.media) }
    }
    if (typeof item.term === 'string' || typeof item.definition === 'string') return { term: String(item.term ?? '').trim(), definition: String(item.definition ?? '').trim() }
    const media = Array.isArray(item.media) ? item.media : []
    return { term: String(media[0]?.plainText ?? media[0]?.text ?? '').trim(), definition: String(media[1]?.plainText ?? media[1]?.text ?? '').trim() }
  }).filter(t => t.term || t.definition)
}

// Self-contained: both Playwright and Android WebView serialize this function.
export function vocabularySnapshot() {
    let props: any = null
    try { props = JSON.parse(document.querySelector('#__NEXT_DATA__')?.textContent ?? 'null')?.props?.pageProps } catch {}
    let redux: any = props?.dehydratedReduxStateKey
    if (typeof redux === 'string') { try { redux = JSON.parse(redux) } catch { redux = null } }
    const data = redux?.studyModesCommon?.studiableData
    const container = data?.studiableContainer
    const legacy = window.Quizlet?.setPageData?.setData
    const countMatch = (document.body?.innerText ?? '').match(/(?:thuật ngữ trong học phần này|terms in this set)\s*\((\d+)\)/i)
    return {
      candidates: [
        { id: container?.id, total: container?.numTerms, title: container?.title ?? props?.setTitle, items: data?.studiableItems },
        { id: legacy?.id ?? legacy?.setId, total: legacy?.numTerms, title: legacy?.title, items: legacy?.terms },
      ].filter(c => c.id != null),
      visibleCount: countMatch ? Number(countMatch[1]) : undefined,
    }
}

export async function readPageVocabulary(page: Page, setId: string): Promise<PageVocabulary> {
  const snapshot = await page.evaluate(vocabularySnapshot)
  return parseVocabularySnapshot(snapshot, setId)
}

export function parseVocabularySnapshot(snapshot: ReturnType<typeof vocabularySnapshot>, setId: string): PageVocabulary {
  let best: PageVocabulary = { terms: [], expectedCount: snapshot.visibleCount }
  for (const candidate of snapshot.candidates) {
    if (String(candidate.id) !== setId) continue
    const total = Number(candidate.total)
    const terms = parseStudiableItems(candidate.items, setId)
    const expectedCount = Number.isSafeInteger(total) && total > 0 ? total : snapshot.visibleCount
    if (terms.length > best.terms.length || best.expectedCount == null) best = { terms, expectedCount, title: candidate.title }
  }
  return best
}

export function isCompleteVocabulary(data: PageVocabulary): boolean {
  return data.terms.length > 0 && data.expectedCount != null && data.terms.length === data.expectedCount
}
