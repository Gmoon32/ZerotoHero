import { preferencesStore } from './preferences'
import { checkForUpdates } from './updates'
/** Private stdio RPC: no TCP listener, renderer filesystem access or Electron. */
import { createInterface } from 'node:readline'
import { fork, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { forwardSyncEvent } from './sync-events'
import { requestWithHeadedFallback } from './headless-fallback'
import { mergeAccountProfile } from './account-profile'
import { FileSetStore } from '../../../packages/data/src/setStore'
import { getQuizletUserDataDir } from '../../../packages/shared/src/paths'
import {
  checkStandaloneLoginStatus,
  performStandaloneLogin,
  clearSavedSession,
  findChromePath,
  loadSavedSession,
  saveSession,
} from '../../../packages/data/src/auth/standaloneLogin'
import type {
  SetData,
  FetchResult,
  RemoteSet,
  Flashcard,
} from '@zerotohero/shared'

// stdout belongs exclusively to the protocol. Core diagnostics go to stderr.
const send = (value: unknown) =>
  process.stdout.write(JSON.stringify(value) + '\n')
console.log = (...args: unknown[]) => console.error(...args)
const preferences = preferencesStore(process.env.ZTH_STORE_DIR || getQuizletUserDataDir())
let store = new FileSetStore(preferences.get().studyFolder)
let worker: ChildProcess | null = null
let active = false
let loginActive = false
let signedOut = false
let workerHeadless = true
let idleTimer: ReturnType<typeof setTimeout> | undefined
let stoppingWorker: Promise<void> = Promise.resolve()
let cancellationEpoch = 0
const cancelled = () => Object.assign(new Error('Đồng bộ đã hủy'), { code: 'CANCELLED' })
const event = (name: string, data: unknown) => send({ event: name, data })
function acceptAccountProfile(profile: unknown) {
  if (signedOut) return
  const saved = loadSavedSession()
  if (!saved?.loggedIn) return
  const user = mergeAccountProfile(saved.user, profile)
  if (!user || JSON.stringify(user) === JSON.stringify(saved.user)) return
  // Update metadata only; cookies and other saved session fields remain intact.
  const checkedAt = new Date().toISOString()
  saveSession({ ...saved, user, checkedAt })
  event('onLoginStatusUpdated', { loggedIn: true, checkedAt, user })
}
const pending = new Map<
  string,
  {
    resolve: (v: any) => void
    reject: (e: Error) => void
    timer: ReturnType<typeof setTimeout>
  }
>()
function stopWorker(): Promise<void> {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = undefined
  const child = worker
  worker = null
  if (child) {
    stoppingWorker = new Promise(resolve => {
      if (child.exitCode !== null || child.signalCode !== null) { resolve(); return }
      const timer = setTimeout(() => child.kill(), 2000)
      timer.unref()
      child.once('close', () => { clearTimeout(timer); resolve() })
    })
  }
  if (child?.connected)
    child.send({
      id: randomUUID(),
      type: 'cancel',
      payload: {},
      timestamp: Date.now(),
    })
  for (const p of pending.values()) {
    clearTimeout(p.timer)
    p.reject(Object.assign(new Error('Đồng bộ đã hủy'), { code: 'CANCELLED' }))
  }
  pending.clear()
  return stoppingWorker
}
function request(type: string, payload: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = randomUUID()
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('Hết thời gian chờ đồng bộ'))
      stopWorker()
    }, 600_000)
    pending.set(id, { resolve, reject, timer })
    worker!.send({ id, type, payload, timestamp: Date.now() })
  })
}
async function startWorker(headless = true, expectedEpoch = cancellationEpoch) {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = undefined
  await stoppingWorker
  if (expectedEpoch !== cancellationEpoch) throw cancelled()
  if (worker?.connected) return
  worker = fork(join(__dirname, 'worker.cjs'), [], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  const child = worker
  workerHeadless = headless
  child.stdout?.on('data', () => {}) // Never echo page content/cookies to the RPC channel.
  child.stderr?.on('data', () => {})
  child.on('message', (m: any) => {
    if (worker !== child) return
    if (m.type === 'result') acceptAccountProfile(m.payload?.user)
    forwardSyncEvent(m, event, reply => { if (child.connected) child.send(reply as any) })
    const p = pending.get(m.id)
    if (p && (m.type === 'result' || m.type === 'error')) {
      pending.delete(m.id)
      clearTimeout(p.timer)
      if (m.type === 'error')
        p.reject(
          Object.assign(new Error(m.payload?.message || 'Đồng bộ lỗi'), {
            code: m.payload?.code,
          }),
        )
      else p.resolve(m.payload)
    }
  })
  child.once('error', () => {
    if (worker === child) stopWorker()
  })
  child.once('exit', () => {
    if (worker === child) stopWorker()
  })
  await request('init', {
    headless,
    challengeTimeoutMs: 120_000,
    executablePath: findChromePath(),
  })
}
async function fetchInSession(type: string, payload: unknown) {
  const expectedEpoch = cancellationEpoch
  return requestWithHeadedFallback(type, payload, {
    isHeadless: () => workerHeadless,
    request,
    reopenHeaded: async () => {
      event('onSyncProgress', { step: 0, total: 0, message: 'Quizlet cần xác minh. Đang mở trình duyệt…' })
      await stopWorker()
      await startWorker(false, expectedEpoch)
    },
  })
}
type BatchOptions = {
  previewOnly?: boolean
  setIds?: string[]
  titles?: Record<string, string>
  challengeTimeoutMs?: number
  concurrency?: number
}
async function batch(opts: BatchOptions = {}) {
  if (active || loginActive)
    throw new Error(
      'Một tác vụ kết nối đang chạy. Vui lòng đợi hoặc hủy trước.',
    )
  active = true
  const expectedEpoch = cancellationEpoch
  let reuseHiddenPreview = false
  try {
    // Reserve the operation before the async auth check; overlapping calls must not fork twice.
    if (signedOut || !(await checkStandaloneLoginStatus()).loggedIn)
      throw Object.assign(new Error('Vui lòng đăng nhập Quizlet'), { code: 'needs_login' })
    await startWorker(true, expectedEpoch)
    const result = {
      sets: [] as RemoteSet[],
      vocabs: {} as Record<string, FetchResult>,
      results: [] as Array<{ id: string; title: string; cards: Flashcard[] }>,
      blockedIds: [] as string[],
    }
    if (opts.previewOnly) {
      const r = await fetchInSession('fetchSets', {})
      result.sets = (r.sets || r.data || []).map((s: any) => ({
        ...s,
        url: s.url || `https://quizlet.com/${s.id}/`,
        termCount: s.termCount || 0,
      }))
      reuseHiddenPreview = workerHeadless
      return result // Explicitly never save during preview.
    }
    const ids = [...new Set((opts.setIds || []).map(String))]
    if (!ids.length || ids.some((id) => !/^\d+$/.test(id)))
      throw new Error('Chọn học phần hợp lệ trước khi đồng bộ')
    const r = await fetchInSession('fetchBatch', {
      setIds: ids,
      titles: opts.titles,
      challengeTimeoutMs: opts.challengeTimeoutMs,
      concurrency: opts.concurrency,
    })
    if (expectedEpoch !== cancellationEpoch) throw cancelled()
    for (const item of r.results || r.data?.results || []) {
      if (
        item.status !== 'ready' ||
        !Array.isArray(item.terms) ||
        !item.terms.length
      ) {
        result.blockedIds.push(item.id)
        result.vocabs[item.id] = {
          status: item.errorCode === 'AUTH_REQUIRED' ? 'needs_login' : 'error',
          error: item.error || 'Chưa tải được học phần',
        }
        continue
      }
      const existing = store.get(item.id)
      const data: SetData = {
        ...existing,
        id: item.id,
        title: existing?.title || item.title || opts.titles?.[item.id] || '',
        sourceUrl: `https://quizlet.com/${item.id}/`,
        cards: item.terms,
        origin: existing?.origin || 'quizlet',
        fetchedAt: new Date().toISOString(),
      }
      // Keep stars when remote terms are unchanged, independent of ordering.
      const stars = new Set(
        existing?.cards
          .filter((c) => c.starred)
          .map((c) => JSON.stringify([c.term, c.definition])),
      )
      data.cards = data.cards.map((c) => ({
        ...c,
        starred: stars.has(JSON.stringify([c.term, c.definition])),
      }))
      store.save(data)
      result.vocabs[item.id] = { status: 'ready', data }
      result.results.push({ id: data.id, title: data.title, cards: data.cards })
    }
    store.flush()
    event('onChallengeSolved', {})
    return result
  } finally {
    if (reuseHiddenPreview && worker?.connected) {
      // Only a hidden preview may wait for the user's selection.
      idleTimer = setTimeout(() => { if (!active) void stopWorker() }, 60_000)
      idleTimer.unref()
    } else {
      await stopWorker()
    }
    active = false
  }
}
const methods: Record<string, (...args: any[]) => unknown> = {
  getPreferences: () => preferences.get(),
  savePreferences: (input) => {
    if (active || loginActive) throw new Error('Hãy đợi đồng bộ/kết nối hoàn tất trước khi lưu thiết lập')
    const previous = preferences.get().studyFolder
    const result = preferences.save(input, () => store.flush())
    if (previous !== result.studyFolder) store = new FileSetStore(result.studyFolder)
    return result
  },
  checkForUpdates: () => checkForUpdates(),
  listSets: () => store.list(),
  getSet: (id: string) => store.get(id),
  removeSet: (id: string) => {
    store.remove(id)
    store.flush()
  },
  updateSetTitle: async (id: string, title: string) => {
    await store.updateSetTitle(id, title)
    store.flush()
  },
  updateCardStarred: (id: string, index: number, starred: boolean) => {
    store.updateCardStarred(id, index, starred)
    store.flush()
  },
  updateCardsStarred: (id: string, indices: number[], starred: boolean) => {
    store.updateCardsStarred(id, indices, starred)
    store.flush()
  },
  setAllCardsStarred: (id: string, starred: boolean) => {
    const s = store.get(id)
    if (!s) throw new Error('Không tìm thấy học phần')
    store.updateCardsStarred(
      id,
      s.cards.map((_, i) => i),
      starred,
    )
    store.flush()
  },
  getLoginStatus: () =>
    signedOut
      ? { loggedIn: false, checkedAt: new Date().toISOString() }
      : checkStandaloneLoginStatus(),
  login: async () => {
    if (active || loginActive) throw new Error('Một tác vụ kết nối đang chạy')
    loginActive = true
    try {
      await stopWorker() // Release the shared Chrome profile before interactive login.
      const status = await performStandaloneLogin({
        userDataDir: `${getQuizletUserDataDir()}-real-chrome`,
        timeoutMs: 300_000,
        closeBrowserOnSuccess: true,
      })
      signedOut = !status.loggedIn
      event('onLoginStatusUpdated', status)
      return status
    } finally {
      loginActive = false
    }
  },
  logout: async () => {
    if (loginActive) throw new Error('Hãy đóng cửa sổ đăng nhập trước')
    cancellationEpoch++
    void stopWorker()
    signedOut = true
    clearSavedSession()
    return { ok: true }
  },
  fetchHocPhanBatch: batch,
  fetchHocPhanSets: async () => (await batch({ previewOnly: true })).sets,
  fetchHocPhanVocab: async (id: string) =>
    (await batch({ setIds: [id] })).vocabs[id],
  fetchSet: async (url: string) => {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.hostname !== 'quizlet.com')
      throw new Error('Cần liên kết Quizlet HTTPS')
    const id = u.pathname.match(/\d+/)?.[0]
    if (!id) throw new Error('Liên kết thiếu mã học phần')
    return (await batch({ setIds: [id] })).vocabs[id]
  },
  cancelSync: () => {
    cancellationEpoch++
    void stopWorker()
    return { ok: true }
  },
  abortCurrentSync: () => {
    cancellationEpoch++
    void stopWorker()
    return { ok: true }
  },
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on('line', async (line) => {
  let id: string | undefined
  try {
    if (line.length > 1_000_000) throw new Error('Yêu cầu quá lớn')
    const msg = JSON.parse(line)
    id = msg.id
    if (
      typeof id !== 'string' ||
      !Array.isArray(msg.args) ||
      !Object.hasOwn(methods, msg.method)
    )
      throw new Error('RPC không hợp lệ')
    const result = await methods[msg.method](...msg.args)
    send({ id, result: result ?? null })
  } catch (e) {
    const err = e as Error & { code?: string }
    send({ id, error: err.message, code: err.code })
  }
})
input.once('close', () => {
  cancellationEpoch++
  stopWorker()
  store.flush()
  setTimeout(() => process.exit(0), 2200).unref()
})
