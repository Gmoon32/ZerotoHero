import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { stagePath } from '../apps/webview2/stage-path.mjs'
const dir = await mkdtemp(join(tmpdir(), 'zth-sidecar-'))
await writeFile(
  join(dir, 'sets.json'),
  JSON.stringify([
    {
      id: '10001',
      title: 'Fixture học phần',
      sourceUrl: 'https://quizlet.com/10001/',
      cards: [
        { term: 'tea', definition: 'trà' },
        { term: 'milk', definition: 'sữa' },
      ],
      origin: 'manual',
      fetchedAt: new Date().toISOString(),
    },
  ]),
)
const fixture = fileURLToPath(new URL('./fixtures/sync-browser.cjs', import.meta.url))
const child = spawn(
  process.execPath,
  ['--require', fixture, join(stagePath(), 'sidecar.cjs')],
  {
    env: { ...process.env, APPDATA: dir, ZTH_STORE_DIR: dir },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  },
)
const pending = new Map()
let serial = 0
child.stderr.on('data', () => {})
createInterface({ input: child.stdout }).on('line', (line) => {
  const m = JSON.parse(line)
  pending.get(m.id)?.(m)
  pending.delete(m.id)
})
const request = (method, ...args) =>
  new Promise((resolve, reject) => {
    const id = String(++serial)
    const timer = setTimeout(
      () => reject(new Error('RPC timeout: ' + method)),
      method.startsWith('fetch') ? 45_000 : 5000,
    )
    pending.set(id, (m) => {
      clearTimeout(timer)
      resolve(m)
    })
    child.stdin.write(JSON.stringify({ id, method, args }) + '\n')
  })
try {
  const prefs = (await request('getPreferences')).result
  assert.equal(prefs.studyFolder, dir)
  assert.equal(prefs.autoSync, true)
  const newFolder = join(dir, 'courses')
  const savedPrefs = (await request('savePreferences', { ...prefs, displayName: 'Local learner', autoSync: false, autoUpdate: true, studyFolder: newFolder })).result
  assert.equal(savedPrefs.studyFolder, newFolder)
  assert.equal((await request('getPreferences')).result.autoSync, false)
  assert.equal(JSON.parse(await readFile(join(dir, 'preferences.json'), 'utf8')).displayName, 'Local learner')
  assert.equal(JSON.parse(await readFile(join(dir, 'sets.json'), 'utf8'))[0].cards[0].term, 'tea')
  assert.equal((await request('listSets')).result[0].cardCount, 2)
  assert.equal(
    (await request('getSet', '10001')).result.title,
    'Fixture học phần',
  )
  assert.equal(
    (await request('updateSetTitle', '10001', '12345')).error.length > 0,
    true,
  )
  await request('updateSetTitle', '10001', 'Tea vocabulary')
  await request('updateCardStarred', '10001', 1, true)
  assert.equal((await request('getSet', '10001')).result.cards[1].starred, true)
  await request('setAllCardsStarred', '10001', true)
  assert.equal(
    (await request('getSet', '10001')).result.cards.every((c) => c.starred),
    true,
  )
  assert.equal(typeof (await request('__proto__')).error, 'string')
  assert.equal(
    typeof (await request('updateCardStarred', '10001', 999, true)).error,
    'string',
  )
  const saved = JSON.parse(await readFile(join(newFolder, 'sets.json'), 'utf8'))
  assert.equal(saved[0].title, 'Tea vocabulary')
  assert.equal(saved[0].origin, 'manual')
  await request('removeSet', '10001')
  assert.deepEqual((await request('listSets')).result, [])
  console.log(
    'PASS: native sidecar CRUD and preferences/folder migration checks; fixture store only; no remote login/fetch',
  )
  if (process.platform === 'win32') {
    const profile = join(dir, '@quizlet', 'desktop')
    await mkdir(profile, { recursive: true })
    await writeFile(join(profile, 'session.json'), JSON.stringify({
      loggedIn: true, cookies: [{ name: 'qtkn', value: 'fixture', expires: -1 }],
    }))
    const log = async () => (await readFile(join(dir, 'browser.log'), 'utf8')).trim().split('\n')
    const single = await request('fetchHocPhanVocab', '123456')
    assert.equal(single.result?.status, 'ready', single.error || single.result?.error)
    assert.equal((await request('getSet', '123456')).result.cards[0].term, 'tea')
    const hidden = ['open hidden', 'close hidden', 'exit hidden']
    const fallback = [...hidden, 'open visible', 'close visible', 'exit visible']
    assert.deepEqual(await log(), fallback)
    console.log('PASS: visible fallback browser closed before single fetch completed')

    const preview = await request('fetchHocPhanSets')
    assert.equal(preview.result?.[0]?.id, '123456', preview.error)
    assert.deepEqual(await log(), [...fallback, 'open hidden'])
    const batch = await request('fetchHocPhanBatch', { setIds: ['234567', '345678'] })
    assert.deepEqual(batch.result?.results.map(row => row.id), ['234567', '345678'], batch.error)
    assert.deepEqual(await log(), [...fallback, ...hidden])
    console.log('PASS: hidden preview reused through the last set, then closed')

    await writeFile(join(dir, 'verify-preview'), '')
    const verified = await request('fetchHocPhanSets')
    assert.equal(verified.result?.[0]?.id, '123456', verified.error)
    assert.deepEqual(await log(), [...fallback, ...hidden, ...fallback])
    console.log('PASS: visible preview closed after verification, even without a follow-up batch')
  }
} finally {
  const closed = once(child, 'close')
  child.stdin.end()
  await closed
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
