import { normalizeEnglish, type Dictionary } from './englishDictionary'

// Prefer a matching CMUdict variant for common homographs. If an entry
// changes, fall back to the first sound available in the packaged dictionary.
const preferredByClass: Record<string, Record<string, string>> = {
  close: { V: 'kloʊz' },
  conduct: { V: 'kɑnˈdʌkt' },
  content: { ADJ: 'kənˈtɛnt', V: 'kənˈtɛnt' },
  contract: { V: 'kənˈtrækt' },
  convert: { V: 'kənˈvɝt' },
  decrease: { N: 'ˈdiˌkris' },
  desert: { V: 'dɪˈzɝt' },
  discount: { N: 'ˈdɪskaʊnt', ADJ: 'ˈdɪskaʊnt' },
  import: { N: 'ˈɪmˌpɔrt' },
  increase: { N: 'ˈɪnˌkris' },
  insult: { N: 'ˈɪnˌsʌlt' },
  lead: { V: 'lid', ADJ: 'lid' },
  live: { V: 'lɪv' },
  minute: { ADJ: 'maɪˈnut' },
  object: { V: 'əbˈdʒɛkt' },
  permit: { N: 'ˈpɝˌmɪt' },
  present: { V: 'priˈzɛnt' },
  produce: { N: 'ˈproʊdus' },
  progress: { V: 'prəˈɡrɛs' },
  project: { V: 'prəˈdʒɛkt' },
  read: { V: 'rid', N: 'rid' },
  record: { N: 'ˈrɛkɚd', ADJ: 'ˈrɛkɚd', V: 'rɪˈkɔrd' },
  refuse: { N: 'ˈrɛˌfjuz', V: 'rɪˈfjuz' },
  subject: { N: 'ˈsʌbdʒɪkt', ADJ: 'ˈsʌbdʒɪkt' },
  suspect: { N: 'ˈsʌˌspɛkt', ADJ: 'ˈsʌˌspɛkt' },
  use: { V: 'juz' },
  wind: { N: 'wɪnd' },
}

export function englishIpa(entries: Dictionary | null, term: string, tag?: string) {
  if (!entries) return null
  const words = normalizeEnglish(term).split(' ')

  const sounds: string[] = []
  let title = words.length === 1 ? 'IPA Anh–Mỹ' : 'IPA Anh–Mỹ · Phiên âm theo từng từ'
  for (const [index, word] of words.entries()) {
    // Never show a partial transcription or silently skip non-English text.
    if (!Object.hasOwn(entries, word)) return null
    const variants = entries[word].split('|')
    const isInfinitive = words.length === 2 && words[0] === 'to' && index === 1
    const role = words.length === 1 ? tag : isInfinitive ? 'V' : undefined
    const preferred = role && preferredByClass[word]?.[role]
    const selected = preferred && variants.includes(preferred) ? preferred : variants[0]
    if (words.length === 1 && variants.length > 1) {
      const other = variants
        .filter((ipa) => ipa !== selected)
        .map((ipa) => `/${ipa}/`)
        .join(', ')
      title += ` · Cũng có thể đọc là ${other}`
    }
    // Use the unstressed form of "of" before its complement.
    const sound = word === 'of' && index < words.length - 1 ? 'əv' : selected
    sounds.push(`/${sound}/`)
  }
  return { text: sounds.join('; '), title }
}
