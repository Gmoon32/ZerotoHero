import assert from 'node:assert/strict'
import { parseStudiableItems, isCompleteVocabulary } from '../packages/sync-engine/src/fetcher/page-data'
const terms = parseStudiableItems([
  { studiableContainerId: 42, cardSides: [{ label: 'definition', media: [{ plainText: 'trà' }] }, { label: 'word', media: [{ type: 2, url: 'image' }, { plainText: 'tea' }] }] },
  { studiableContainerId: 42, cardSides: [{ sideId: 0, media: [] }, { sideId: 1, media: [{ plainText: 'blank term kept' }] }] },
  { studiableContainerId: 99, term: 'wrong set', definition: 'reject' },
  { studiableContainerId: 42, isDeleted: true, term: 'deleted', definition: 'reject' },
  { studiableContainerId: 42, term: 'tea', definition: 'trà' },
], '42')
assert.deepEqual(terms, [{ term: 'tea', definition: 'trà' }, { term: '', definition: 'blank term kept' }, { term: 'tea', definition: 'trà' }])
assert.equal(isCompleteVocabulary({terms, expectedCount: 3}), true)
assert.equal(isCompleteVocabulary({terms, expectedCount: 30}), false)
assert.equal(isCompleteVocabulary({terms}), false)
assert.deepEqual(parseStudiableItems(null, '42'), [])
console.log('PASS: card side labels/order, image media, blank sides, foreign/deleted items, legitimate duplicates and complete counts')
