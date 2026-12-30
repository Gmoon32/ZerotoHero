import { useEffect, useState } from 'react'

export type Dictionary = Record<string, string>
type DictionaryName = 'ipa' | 'pos'

// Load each local file independently so one missing asset doesn't hide the other.
const dictionaries: Partial<Record<DictionaryName, Promise<Dictionary | null>>> = {}

function loadDictionary(name: DictionaryName) {
  dictionaries[name] ??= fetch(`./english-${name}.json`)
    .then((response) => {
      if (!response.ok) throw new Error('Dictionary unavailable')
      return response.json() as Promise<Dictionary>
    })
    .catch(() => {
      delete dictionaries[name] // Retry the next time a set opens.
      return null
    })
  return dictionaries[name]
}

export function useEnglishDictionary(name: DictionaryName) {
  const [entries, setEntries] = useState<Dictionary | null>(null)
  useEffect(() => {
    let active = true
    loadDictionary(name).then((data) => {
      if (active) setEntries(data)
    })
    return () => {
      active = false
    }
  }, [name])
  return entries
}

const labels: Record<string, string> = {
  N: 'Danh từ',
  V: 'Động từ',
  ADJ: 'Tính từ',
  ADV: 'Trạng từ',
  PRON: 'Đại từ',
  PREP: 'Giới từ',
  CONJ: 'Liên từ',
  DET: 'Từ hạn định',
  INT: 'Thán từ',
  NUM: 'Số từ',
  MOD: 'Động từ khuyết thiếu',
  PART: 'Tiểu từ',
  NP: 'Cụm danh từ',
  VP: 'Cụm động từ',
  'PHR V': 'Cụm động từ (phrasal verb)',
  PHR: 'Cụm từ',
  idiom: 'Thành ngữ',
}

const aliases: Record<string, string> = {
  NOUN: 'N',
  VERB: 'V',
  ADJECTIVE: 'ADJ',
  ADVERB: 'ADV',
  PREPOSITION: 'PREP',
  CONJUNCTION: 'CONJ',
  PRONOUN: 'PRON',
  PHRASE: 'PHR',
  'PHRASAL VERB': 'PHR V',
  IDIOM: 'idiom',
  'THÀNH NGỮ': 'idiom',
  'DANH TỪ': 'N',
  'ĐỘNG TỪ': 'V',
  'TÍNH TỪ': 'ADJ',
  'TRẠNG TỪ': 'ADV',
}

function annotation(raw?: string) {
  if (!raw) return null
  const tags = new Set<string>()
  for (const part of raw.split(/[/,;&|]/)) {
    const name = part.replace(/[()[\].:]/g, '').trim().toUpperCase()
    const tag = aliases[name] ?? name
    // Never remove a note that only partially matches a word class.
    if (!Object.hasOwn(labels, tag)) return null
    tags.add(tag)
  }
  return [...tags]
}

export function normalizeEnglish(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[‐‑]/g, '-')
    .replace(/[.!?,;:]+$/, '')
    .replace(/\s+/g, ' ')
}

function lookup(entries: Dictionary, key: string) {
  return Object.hasOwn(entries, key) ? entries[key] : null
}

const particles = new Set(
  'up out off on in away down back over after through forward'.split(' '),
)

function inferClass(entries: Dictionary, text: string) {
  const key = normalizeEnglish(text).replace(/\s+\/[^/]+\/$/, '')
  const exact = lookup(entries, key)
  if (exact) return exact // Includes complete idioms, before any phrase rules.
  const words = key.split(' ')
  const infinitive = words[0] === 'to'
  if (infinitive) {
    words.shift()
    if (lookup(entries, words.join(' ')) === 'idiom') return 'idiom'
  }

  const tags: string[] = []
  for (const word of words) {
    const codes = lookup(entries, word)
    if (!codes) return null
    const options = codes.split('|')
    if (infinitive && !tags.length && !options.includes('V')) return null
    tags.push(options[0])
  }
  if (words.length === 1) return infinitive ? 'V' : null
  if (tags[0] === 'MOD' && tags[1] === 'V') return 'VP'
  if (infinitive || tags[0] === 'V') {
    return words.length <= 3 && particles.has(words[1]) ? 'PHR V' : 'VP'
  }
  if (tags.at(-1) === 'N' && ['N', 'DET', 'ADJ'].includes(tags[0])) {
    return 'NP'
  }
  return 'PHR'
}

export function describeTerm(entries: Dictionary | null, term: string, definition: string) {
  // Explicit tags on the card override the lexicon, e.g. "book (v.)".
  const suffix = term.trimEnd().match(/(?:\([^()]+\)|\[[^\]]+\])$/)?.[0]
  const prefix = term.trimStart().match(/^(?:\([^()]+\)|\[[^\]]+\])/)?.[0]
  const suffixTags = annotation(suffix)
  const marker = suffixTags ? suffix : prefix
  const explicit = suffixTags ?? annotation(prefix)
  const text = explicit && marker ? term.replace(marker, '').trim() || term : term
  const hint = definition
    .trimStart()
    .match(/^(?:\([^()]+\)|\[[^\]]+\]|[a-z]{1,8}[.:]\s)/i)?.[0]
  const marked = explicit ?? annotation(hint)
  const tags = marked ?? (entries && inferClass(entries, text)?.split('|'))
  if (!tags) return { text, pos: null }
  const tag = tags[0]
  const label = marked ? marked.join('/') : tag
  const title = tags.map((code) => labels[code]).join(' · ')
  return { text, pos: { tag, label, title } }
}
