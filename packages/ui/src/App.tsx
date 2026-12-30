import { loadPreferences } from './preferences'
import { UpdateDialog } from './ProfileDialogs'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  HashRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom'
import type { LoginStatus, SetListItem, SyncResult } from '@zerotohero/shared'
import { api } from './api'
import { Icon, Spinner } from './components'
import AddSetDialog from './ImportDialog'
import DeskDialog from './DeskDialog'
import { LemonLogo } from './LemonLogo'
import { displayTitle } from './utils'
const Flashcards = lazy(() => import('./pages/Flashcards'))
const Learn = lazy(() => import('./pages/Learn'))
const MatchPage = lazy(() => import('./pages/Match'))
const SetPage = lazy(() => import('./pages/SetWorkspace'))
const Test = lazy(() => import('./pages/Test'))
import TrangChu from './pages/Library'
import WorkspaceHeader from './WorkspaceHeader'
import RouteErrorBoundary from './RouteErrorBoundary'

function AutomaticUpdates() {
  const [check, setCheck] = useState(false)
  useEffect(() => { void loadPreferences().then(p => setCheck(p.autoUpdate)).catch(() => {}) }, [])
  return check ? <UpdateDialog automatic onClose={() => setCheck(false)} /> : null
}
export default function App() {
  return (
    <HashRouter>
      <ScrollToTop />
      <Shell />
      <AutomaticUpdates />
    </HashRouter>
  )
}

// Helpers to unwrap IPC error shapes from preload
function isIpcError(
  v: unknown,
): v is { ok: false; error: string; code?: string; details?: unknown } {
  return (
    !!v &&
    typeof v === 'object' &&
    'ok' in (v as Record<string, unknown>) &&
    (v as { ok: boolean }).ok === false
  )
}
function unwrapLogin(v: unknown): LoginStatus | null {
  if (!v || typeof v !== 'object') return null
  if (isIpcError(v)) return null
  if ('loggedIn' in (v as Record<string, unknown>)) return v as LoginStatus
  return null
}

// Lane B: error taxonomy helpers — forward worker code to UI with fallback inference
function inferCodeFromMessage(msg: string): string {
  const m = String(msg).toLowerCase()
  if (m.includes('captcha_gate_timeout')) return 'CAPTCHA_GATE_TIMEOUT'
  if (m.includes('captcha_gate_failed')) return 'CAPTCHA_GATE_FAILED'
  if (m.includes('captcha_expand_blocked') || m.includes('expand_blocked'))
    return 'CAPTCHA_EXPAND_BLOCKED'
  if (
    m.includes('fetch_timeout') ||
    m.includes('timeout waiting for') ||
    (m.includes('timeout') && m.includes('fetch'))
  )
    return 'FETCH_TIMEOUT'
  if (m.includes('sync-engine exit')) return 'SYNC_ENGINE_EXIT'
  if (m.includes('network_error')) return 'NETWORK_ERROR'
  if (m.includes('needs_login')) return 'needs_login'
  if (m.includes('blocked')) return 'blocked'
  return 'UNKNOWN'
}
function stringifyDetails(v: unknown): string | undefined {
  if (v == null) return undefined
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object') {
    const obj = v as Record<string, unknown>
    if (typeof obj['sid'] === 'string' && obj['sid']) return String(obj['sid'])
    if (typeof obj['url'] === 'string' && obj['url']) return String(obj['url'])
    if (typeof obj['details'] === 'string' && obj['details'])
      return String(obj['details'])
    try {
      const s = JSON.stringify(v)
      if (s && s !== '{}' && s !== '[]') return s
    } catch {}
    return String(v)
  }
  return String(v)
}
function parseStructuredError(input: unknown): {
  code: string
  message: string
  details?: string
} {
  if (input == null) return { code: 'UNKNOWN', message: 'Đồng bộ lỗi' }
  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>
    // IPC error shape {ok:false, error, code, details}
    if ('ok' in obj && obj['ok'] === false) {
      const msg = String(
        (obj as Record<string, unknown>)['error'] ??
          (obj as Record<string, unknown>)['message'] ??
          'Đồng bộ lỗi',
      )
      const rawCode = (obj as Record<string, unknown>)['code']
      const code = rawCode ? String(rawCode) : inferCodeFromMessage(msg)
      const detailsRaw = (obj as Record<string, unknown>)['details']
      const details = stringifyDetails(detailsRaw)
      return { code: code || 'UNKNOWN', message: msg, details }
    }
    // Error instance or plain {message, code} or {error, code}
    if ('message' in obj || 'error' in obj || 'code' in obj) {
      const msg = String(
        (obj as unknown as { message?: unknown; error?: unknown }).message ??
          (obj as unknown as { error?: unknown }).error ??
          'Đồng bộ lỗi',
      )
      const rawCode =
        (obj as unknown as { code?: unknown }).code ??
        (obj as unknown as { payload?: { code?: unknown } }).payload?.code
      const code = rawCode ? String(rawCode) : inferCodeFromMessage(msg)
      const detailsRaw =
        (obj as unknown as { details?: unknown }).details ??
        (obj as unknown as { payload?: { details?: unknown } }).payload?.details
      const details = stringifyDetails(detailsRaw)
      return { code: code || 'UNKNOWN', message: msg, details }
    }
  }
  if (typeof input === 'string') {
    return { code: inferCodeFromMessage(input), message: input }
  }
  return { code: 'UNKNOWN', message: String(input) }
}

type PreviewShape = SyncResult & {
  remoteSets?: Array<{
    id: string
    title: string
    termCount: number
    url: string | null
    author?: string | null
  }>
  toFetchPreview?: Array<{
    id: string
    title: string
    termCount: number
    url: string | null
    author?: string | null
  }>
  removedIds: string[]
  newCountPreview?: number
  preview?: boolean
}

function Shell() {
  // LIGHTWEIGHT: login undefined = đang kiểm tra (cold start), null = chưa đăng nhập, object = đã đăng nhập
  // Tránh flash "chưa đăng nhập" khi mới bật app — probe optimistic (<100ms) sẽ nhanh chóng set loggedIn true nếu có auth cookie
  const [login, setLogin] = useState<LoginStatus | null | undefined>(undefined)
  const [loggingIn, setLoggingIn] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [search, setSearch] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [refreshSignal, setRefreshSignal] = useState(0)
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [loginCountdown, setLoginCountdown] = useState<number | null>(null)
  const loginTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // verify 403 backoff: throttle hammering to max 1 per 30s, max 3 attempts
  const verifyRetryCountRef = useRef(0)
  const verifyRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fallbackScheduledRef = useRef(false)
  const lastVerifyFailedAtRef = useRef<number | null>(null)

  // L0 speculative state
  const [syncPreview, setSyncPreview] = useState<PreviewShape | null>(null)
  const [syncPreviewLoading, setSyncPreviewLoading] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncErrorCode, setSyncErrorCode] = useState<string | null>(null)
  const [syncErrorDetails, setSyncErrorDetails] = useState<string | null>(null)
  const [syncDialogOpen, setSyncDialogOpen] = useState(false)
  const [showNewDialog, setShowNewDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [selectedNewIds, setSelectedNewIds] = useState<Set<string>>(new Set())
  const [selectedDeleteIds, setSelectedDeleteIds] = useState<Set<string>>(
    new Set(),
  )
  const [removedDetails, setRemovedDetails] = useState<
    Array<{ id: string; title: string; cardCount?: number; author?: string }>
  >([])
  const [localMap, setLocalMap] = useState<Map<string, SetListItem>>(new Map())
  const [committing, setCommitting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [specProgress, setSpecProgress] = useState<{
    loaded: number
    total: number
  } | null>(null)
  // Lane C(A): challenge popup stream
  const [challengeVisible, setChallengeVisible] = useState<{
    url: string
    visible: boolean
  } | null>(null)
  const challengeVisibleRef = useRef<{ url: string; visible: boolean } | null>(
    null,
  )
  const runSpeculativeSyncRef = useRef<
    ((opts?: { manual?: boolean }) => Promise<void>) | null
  >(null)
  const syncDialogOpenRef = useRef(false)
  const syncPreviewLoadingRef = useRef(false)
  const syncErrorRef = useRef<string | null>(null)
  const syncErrorCodeRef = useRef<string | null>(null)
  const batchInProgressRef = useRef(false)
  const lastBatchRunRef = useRef(0)
  const committingRef = useRef(false)
  useEffect(() => {
    challengeVisibleRef.current = challengeVisible
  }, [challengeVisible])
  useEffect(() => {
    syncDialogOpenRef.current = syncDialogOpen
  }, [syncDialogOpen])
  useEffect(() => {
    syncPreviewLoadingRef.current = syncPreviewLoading
  }, [syncPreviewLoading])
  useEffect(() => {
    syncErrorRef.current = syncError
  }, [syncError])
  useEffect(() => {
    syncErrorCodeRef.current = syncErrorCode
  }, [syncErrorCode])
  useEffect(() => {
    committingRef.current = committing
  }, [committing])

  useEffect(() => {
    if (toast === null) return
    const id = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(id)
  }, [toast])

  useEffect(() => {
    return () => {
      if (loginTimerRef.current) clearInterval(loginTimerRef.current)
      if (verifyRetryTimerRef.current) clearTimeout(verifyRetryTimerRef.current)
    }
  }, [])

  // fix-5: lấy trạng thái đăng nhập ban đầu + fallback poll nếu optimistic chưa có user (throttled to max 1 per 30s, max 3 attempts)
  useEffect(() => {
    let cancelled = false
    let t1: ReturnType<typeof setTimeout> | null = null
    let t2: ReturnType<typeof setTimeout> | null = null

    const applyLogin = (res: unknown): LoginStatus | null => {
      if (isIpcError(res)) {
        const st: LoginStatus = {
          loggedIn: false,
          checkedAt: new Date().toISOString(),
          error: res.error,
        }
        if (!cancelled) setLogin(st)
        return null
      }
      const u = unwrapLogin(res)
      if (u) {
        if (!cancelled) setLogin(u)
        const vf = !!(u as unknown as { verifyFailed?: boolean }).verifyFailed
        if (!vf) {
          verifyRetryCountRef.current = 0
          lastVerifyFailedAtRef.current = null
        } else {
          const at =
            (u as unknown as { verifyFailedAt?: number | null })
              ?.verifyFailedAt ?? null
          if (at) lastVerifyFailedAtRef.current = at as number
        }
        return u
      }
      const st: LoginStatus = {
        loggedIn: false,
        checkedAt: new Date().toISOString(),
      }
      if (!cancelled) setLogin(st)
      return st
    }

    const scheduleFallbackPolls = (first: LoginStatus | null) => {
      if (fallbackScheduledRef.current) return
      const hasUser = !!first?.user
      const verifyFailed = !!(first as unknown as { verifyFailed?: boolean })
        .verifyFailed
      const verifyFailedAt =
        (first as unknown as { verifyFailedAt?: number | null })
          ?.verifyFailedAt ?? null
      if (verifyFailedAt)
        lastVerifyFailedAtRef.current = verifyFailedAt as number
      const needsEnrichNoUser = !!first?.loggedIn && !hasUser && !verifyFailed
      const needsVerifyRetry = !!first?.loggedIn && verifyFailed

      if (needsEnrichNoUser) {
        fallbackScheduledRef.current = true
        const poll = () => {
          if (cancelled) return
          const p = api as unknown as {
            getLoginStatus: (o?: unknown) => Promise<unknown>
          }
          let prom: Promise<unknown>
          try {
            prom = p.getLoginStatus({ forceRefresh: true } as unknown)
          } catch {
            prom = p.getLoginStatus()
          }
          prom
            .then((res2: unknown) => {
              if (cancelled) return
              if (isIpcError(res2)) return
              const u2 = unwrapLogin(res2)
              if (u2?.user) {
                const stillVf = !!(u2 as unknown as { verifyFailed?: boolean })
                  .verifyFailed
                if (!stillVf) {
                  verifyRetryCountRef.current = 0
                  lastVerifyFailedAtRef.current = null
                }
                setLogin(u2)
              } else if (u2 && !u2.loggedIn) setLogin(u2)
            })
            .catch(() => {})
        }
        t1 = setTimeout(poll, 1200)
        t2 = setTimeout(poll, 3500)
      } else if (needsVerifyRetry) {
        fallbackScheduledRef.current = true
        if (verifyRetryCountRef.current >= 3) {
          console.debug(
            '[App] fallback verify retry max attempts reached, stop',
          )
          return
        }
        const backoff = Math.min(
          30000,
          5000 * Math.pow(2, verifyRetryCountRef.current),
        )
        verifyRetryCountRef.current += 1
        console.debug(
          `[App] fallback schedule verify retry #${verifyRetryCountRef.current} in ${backoff}ms`,
        )
        const doPoll = () => {
          if (cancelled) return
          const p = api as unknown as {
            getLoginStatus: (o?: unknown) => Promise<unknown>
          }
          let prom: Promise<unknown>
          try {
            prom = p.getLoginStatus({ forceRefresh: true } as unknown)
          } catch {
            prom = p.getLoginStatus()
          }
          prom
            .then((res2: unknown) => {
              if (cancelled) return
              if (isIpcError(res2)) return
              const u2 = unwrapLogin(res2)
              if (u2) {
                const stillVf = !!(u2 as unknown as { verifyFailed?: boolean })
                  .verifyFailed
                if (!stillVf) {
                  verifyRetryCountRef.current = 0
                  lastVerifyFailedAtRef.current = null
                } else {
                  const newAt =
                    (u2 as unknown as { verifyFailedAt?: number })
                      ?.verifyFailedAt ?? null
                  if (newAt) lastVerifyFailedAtRef.current = newAt as number
                }
                setLogin(u2)
              }
            })
            .catch(() => {})
        }
        const t = setTimeout(doPoll, backoff)
        verifyRetryTimerRef.current = t
        t1 = t
      }
    }

    api
      .getLoginStatus()
      .then((res: unknown) => {
        const first = applyLogin(res)
        scheduleFallbackPolls(first)
      })
      .catch(() => {
        if (!cancelled)
          setLogin({ loggedIn: false, checkedAt: new Date().toISOString() })
      })

    return () => {
      cancelled = true
      if (t1) clearTimeout(t1)
      if (t2) clearTimeout(t2)
      if (verifyRetryTimerRef.current) {
        clearTimeout(verifyRetryTimerRef.current)
        verifyRetryTimerRef.current = null
      }
    }
  }, [])

  // fix-5: lắng nghe broadcast enriched loginStatus từ main (verifyLoginInBackground) — throttled, max 3 retries with backoff, no spam
  useEffect(() => {
    const a = api as unknown as {
      onLoginStatusUpdated?: (cb: (s: LoginStatus) => void) => () => void
      offLoginStatusUpdated?: (cb: (s: LoginStatus) => void) => void
    }
    if (!a || typeof a.onLoginStatusUpdated !== 'function') return
    const off = a.onLoginStatusUpdated((status: LoginStatus) => {
      if (!status) return
      const verifyFailed = !!(status as unknown as { verifyFailed?: boolean })
        .verifyFailed
      const verifyFailedAt =
        (status as unknown as { verifyFailedAt?: number | null })
          ?.verifyFailedAt ?? null
      if (verifyFailed) {
        // deduplicate: same verifyFailedAt broadcast should not re-trigger timer (positive feedback via login object reference)
        if (
          verifyFailedAt &&
          lastVerifyFailedAtRef.current === verifyFailedAt
        ) {
          console.debug(
            '[App] duplicate verifyFailed broadcast ignored (same verifyFailedAt)',
          )
          return
        }
        if (verifyFailedAt)
          lastVerifyFailedAtRef.current = verifyFailedAt as number
        setLogin(status)
        if (verifyRetryCountRef.current >= 3) {
          console.debug(
            '[App] verify retry max attempts (3) reached — stop auto retry, require manual login',
          )
          setToast('Phiên hết hạn, vui lòng đăng nhập lại')
          return
        }
        if (verifyRetryTimerRef.current) {
          clearTimeout(verifyRetryTimerRef.current)
          verifyRetryTimerRef.current = null
        }
        const backoff = Math.min(
          30000,
          5000 * Math.pow(2, verifyRetryCountRef.current),
        )
        verifyRetryCountRef.current += 1
        console.debug(
          `[App] scheduling verify retry #${verifyRetryCountRef.current} in ${backoff}ms (verifyFailed broadcast)`,
        )
        verifyRetryTimerRef.current = setTimeout(() => {
          verifyRetryTimerRef.current = null
          const p = api as unknown as {
            getLoginStatus: (o?: unknown) => Promise<unknown>
          }
          let prom: Promise<unknown>
          try {
            prom = p.getLoginStatus({ forceRefresh: true } as unknown)
          } catch {
            prom = p.getLoginStatus()
          }
          prom
            .then((res2: unknown) => {
              if (isIpcError(res2)) return
              const u2 = unwrapLogin(res2)
              if (u2) {
                const stillVf = !!(u2 as unknown as { verifyFailed?: boolean })
                  .verifyFailed
                if (!stillVf) {
                  verifyRetryCountRef.current = 0
                  lastVerifyFailedAtRef.current = null
                } else {
                  const newAt =
                    (u2 as unknown as { verifyFailedAt?: number })
                      ?.verifyFailedAt ?? null
                  if (newAt) lastVerifyFailedAtRef.current = newAt as number
                }
                setLogin(u2)
              }
            })
            .catch(() => {})
        }, backoff)
        return
      }
      // success/enriched: reset backoff counter and clear pending timer
      verifyRetryCountRef.current = 0
      lastVerifyFailedAtRef.current = null
      if (verifyRetryTimerRef.current) {
        clearTimeout(verifyRetryTimerRef.current)
        verifyRetryTimerRef.current = null
      }
      if (status.loggedIn && status.user) setLogin(status)
      else if (!status.loggedIn) setLogin(status)
      else if (status.loggedIn && !status.user) {
        setLogin((prev) => (prev && (prev as LoginStatus).user ? prev : status))
      }
    })
    return () => {
      try {
        if (typeof off === 'function') off()
        else if (typeof a.offLoginStatusUpdated === 'function')
          a.offLoginStatusUpdated(() => {})
      } catch {}
      if (verifyRetryTimerRef.current) {
        clearTimeout(verifyRetryTimerRef.current)
        verifyRetryTimerRef.current = null
      }
    }
  }, [])

  // REMOVED: P1 verifyFailed tight loop (1500ms) caused infinite feedback via login reference change — now handled via throttled broadcast handler with 30s backoff, max 3 attempts

  // Lane C(A): subscribe to challenge-visible IPC stream
  useEffect(() => {
    const a = api as unknown as {
      onChallengeVisible?: (cb: (data: { url: string }) => void) => () => void
      offChallengeVisible?: (cb: (data: { url: string }) => void) => void
    }
    if (!a || typeof a.onChallengeVisible !== 'function') return
    const off = a.onChallengeVisible((data: { url: string }) => {
      setChallengeVisible({ url: data?.url ?? '', visible: true })
    })
    return () => {
      try {
        if (typeof off === 'function') off()
        else if (typeof a.offChallengeVisible === 'function')
          a.offChallengeVisible(() => {})
      } catch {}
    }
  }, [])

  // The worker resumes its existing operation after verification; never start a second sync.
  useEffect(() => {
    const source = api as unknown as {
      onChallengeSolved?: (callback: () => void) => (() => void) | undefined
    }
    return source.onChallengeSolved?.(() => setChallengeVisible(null))
  }, [])

  // Login status belongs to a different session and cannot prove CAPTCHA clearance.
  useEffect(() => {
    if (syncResult?.status === 'ready') setChallengeVisible(null)
  }, [syncResult])

  // Lane B: keep progress 1/5 style — gated completed=1 must be displayed via sync:progress
  useEffect(() => {
    const a = api as unknown as {
      onSyncProgress?: (
        cb: (data: {
          step: number
          total: number
          currentId?: string
          message?: string
        }) => void,
      ) => () => void
      offSyncProgress?: (cb: (data: unknown) => void) => void
    }
    if (!a || typeof a.onSyncProgress !== 'function') return
    const off = a.onSyncProgress(
      (data: {
        step: number
        total: number
        currentId?: string
        message?: string
      }) => {
        if (typeof data?.step === 'number' && typeof data?.total === 'number') {
          setSpecProgress({ loaded: data.step, total: data.total })
        }
      },
    )
    return () => {
      try {
        if (typeof off === 'function') off()
      } catch {}
    }
  }, [])

  const resetSyncState = useCallback(() => {
    setSyncPreview(null)
    setSyncPreviewLoading(false)
    setSyncError(null)
    setSyncErrorCode(null)
    setSyncErrorDetails(null)
    setShowNewDialog(false)
    setShowDeleteDialog(false)
    setSelectedNewIds(new Set())
    setSelectedDeleteIds(new Set())
    setRemovedDetails([])
    setSpecProgress(null)
    setCommitting(false)
    setDeleting(false)
  }, [])

  const handleCloseSyncDialog = useCallback(async () => {
    try {
      await (api as any).cancelSync?.()
    } catch {}
    setSyncDialogOpen(false)
    resetSyncState()
  }, [resetSyncState])

  // ESC closes speculative dialog
  useEffect(() => {
    if (!syncDialogOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void handleCloseSyncDialog()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [syncDialogOpen, handleCloseSyncDialog])

  // Gate fix: Pha A preview nhẹ — chỉ scrape Jump back in, không fetch vocab, không store.save
  const runPreview = useCallback(
    async (opts?: { manual?: boolean }) => {
      const now = Date.now()
      if (batchInProgressRef.current) {
        console.log('[sync] preview already running, skip duplicate launch')
        return
      }
      if (now - lastBatchRunRef.current < 5000) {
        console.log('[sync] debounce preview launch within 5s, skip')
        return
      }
      batchInProgressRef.current = true
      lastBatchRunRef.current = now
      const manual = !!opts?.manual
      resetSyncState()
      setSyncPreviewLoading(true)
      setSyncing(true)
      setCommitting(false)
      setSyncError(null)
      try {
        let localItems: SetListItem[] = []
        try {
          const maybe = await api.listSets()
          if (Array.isArray(maybe)) localItems = maybe as SetListItem[]
        } catch {
          localItems = []
        }
        const map = new Map(localItems.map((s) => [s.id, s] as const))
        setLocalMap(map)
        // Pha A: chỉ scrape nhẹ Jump back in via fetchHocPhanSets (headless:false visible browser như cũ)
        // Không gọi fetchHocPhanBatch heavy — không mở card, không loop fetchVocabViaPage, không store.save
        let sets: Array<{
          id: string
          title: string
          termCount: number
          url: string | null
          author?: string | null
        }> = []
        let fetchErr: string | null = null
        let fetchErrCode: string | null = null
        let fetchErrDetails: string | null = null
        try {
          const raw: any = await (api as any).fetchHocPhanSets({
            headless: false,
          })
          if (
            raw &&
            typeof raw === 'object' &&
            'ok' in raw &&
            (raw as any).ok === false
          ) {
            const parsed = parseStructuredError(raw)
            fetchErr = parsed.message
            fetchErrCode = parsed.code
            fetchErrDetails = parsed.details ?? null
          } else if (Array.isArray(raw)) {
            sets = raw as typeof sets
          } else if (
            raw &&
            typeof raw === 'object' &&
            Array.isArray((raw as any).sets)
          ) {
            sets = (raw as any).sets as typeof sets
          } else if (raw && typeof raw === 'object' && (raw as any).error) {
            const parsed = parseStructuredError(raw)
            fetchErr = parsed.message
            fetchErrCode = parsed.code
            fetchErrDetails = parsed.details ?? null
          } else if (!raw) {
            sets = []
          }
        } catch (e: unknown) {
          const parsed = parseStructuredError(e)
          fetchErr = parsed.message ?? 'Đồng bộ lỗi mạng'
          fetchErrCode = parsed.code
          fetchErrDetails = parsed.details ?? null
        }
        if (fetchErr) {
          const code = fetchErrCode ?? inferCodeFromMessage(fetchErr)
          if (
            code === 'CANCELLED' ||
            String(fetchErr).toLowerCase().includes('cancelled')
          ) {
            setSyncPreviewLoading(false)
            setSyncing(false)
            batchInProgressRef.current = false
            return
          }
          if (
            code === 'needs_login' ||
            String(fetchErr).toLowerCase().includes('needs_login')
          ) {
            setSyncError('needs_login')
            setSyncErrorCode('needs_login')
            setSyncErrorDetails(null)
            setSyncDialogOpen(true)
            return
          }
          setSyncError(String(fetchErr))
          setSyncErrorCode(code)
          setSyncErrorDetails(fetchErrDetails)
          setSyncDialogOpen(true)
          return
        }
        if (!Array.isArray(sets)) sets = []
        // Safety guard: remote rỗng bất thường (fetch lỗi hoặc trả [] giả) không được coi là "đã xóa tất cả".
        // Giữ nguyên local, báo lỗi không phá hủy và yêu cầu người dùng thử lại.
        if (map.size > 0 && sets.length === 0) {
          setSyncError(
            'Quizlet trả về danh sách học phần rỗng. Đã giữ nguyên toàn bộ học phần trên máy và bỏ qua dọn dẹp lần này — không có bộ nào bị xóa.',
          )
          setSyncErrorCode('REMOTE_EMPTY')
          setSyncErrorDetails(null)
          setShowNewDialog(false)
          setShowDeleteDialog(false)
          setSyncDialogOpen(true)
          return
        }
        const blockedIds: string[] = []
        const toFetch = sets.filter((s) => !map.has(s.id))
        // Chỉ dọn dẹp set Quizlet có id số. Manual set (origin='manual') và id local không phải số
        // được bảo vệ tuyệt đối; missing origin vẫn là quizlet để tương thích sets.json cũ.
        const removedIds = [...map.entries()]
          .filter(([id, item]) => item.origin !== 'manual' && /^\d+$/.test(id))
          .filter(([id]) => !sets.some((s) => s.id === id))
          .map(([id]) => id)
        const preview: PreviewShape = {
          status: 'ready',
          newSets: [],
          updatedSets: [],
          removedIds,
          syncedAt: new Date().toISOString(),
          remoteSets: sets,
          toFetchPreview: toFetch,
          newCountPreview: toFetch.length,
          preview: true,
        }
        setSyncPreview(preview)
        setSyncResult({
          status: 'ready',
          newSets: [],
          updatedSets: [],
          removedIds,
          syncedAt: preview.syncedAt,
        })
        setSelectedNewIds(new Set(toFetch.map((x) => x.id)))
        setSelectedDeleteIds(new Set(removedIds))
        if (removedIds.length > 0) {
          const details = await Promise.all(
            removedIds.map(async (id) => {
              const fromMap = map.get(id)
              if (fromMap)
                return {
                  id,
                  title: displayTitle(fromMap.title, id),
                  cardCount: fromMap.cardCount,
                  author: fromMap.author,
                }
              try {
                const d = await api.getSet(id)
                if (d)
                  return {
                    id,
                    title: displayTitle(d.title, id),
                    cardCount: d.cards.length,
                    author: d.author,
                  }
              } catch {}
              return { id, title: displayTitle('', id) }
            }),
          )
          setRemovedDetails(details)
        } else setRemovedDetails([])
        const hasNew = toFetch.length > 0
        const hasRemoved = removedIds.length > 0
        if (hasNew || hasRemoved) {
          setSyncDialogOpen(true)
          if (hasNew) {
            setShowNewDialog(true)
            setShowDeleteDialog(false)
          } else if (hasRemoved) {
            setShowNewDialog(false)
            setShowDeleteDialog(true)
          }
        } else {
          if (manual) {
            setSyncError(null)
            setSyncDialogOpen(false)
            resetSyncState()
            setToast('Đã đồng bộ — không có học phần mới')
          } else {
            console.log('[sync] silent preview: không có thay đổi')
            setSyncError(null)
            setSyncDialogOpen(false)
            resetSyncState()
          }
        }
        // Preview không gọi store.save, không tăng refreshSignal — chỉ khi Pha B mới save + refresh
        if (blockedIds.length)
          console.warn(`[preview] blocked ${blockedIds.length} sets`)
      } catch (e: unknown) {
        const parsed = parseStructuredError(e)
        if (
          parsed.code === 'CANCELLED' ||
          String(parsed.message).toLowerCase().includes('cancelled')
        ) {
          // cancelled by user — don't show error, just reset loading
          setSyncPreviewLoading(false)
          setSyncing(false)
          batchInProgressRef.current = false
          return
        }
        setSyncError(parsed.message ?? 'Đồng bộ lỗi mạng')
        setSyncErrorCode(parsed.code)
        setSyncErrorDetails(parsed.details ?? null)
        setSyncDialogOpen(true)
      } finally {
        setSyncPreviewLoading(false)
        setSyncing(false)
        batchInProgressRef.current = false
      }
    },
    [resetSyncState],
  )

  // Backward compat alias: các caller cũ gọi runHocPhanBatch sẽ thực chất là preview nhẹ
  const runHocPhanBatch = runPreview

  useEffect(() => {
    runSpeculativeSyncRef.current = runPreview as any
  }, [runPreview])

  const handleManualSync = useCallback(
    () => void runPreview({ manual: true }),
    [runPreview],
  )

  // Once per login transition. Preview's ready status must not trigger a second launch.
  useEffect(() => {
    let cancelled = false
    if (login?.loggedIn) void loadPreferences().then(p => { if (!cancelled && p.autoSync) void runPreview() }).catch(() => {})
    return () => { cancelled = true }
  }, [login?.loggedIn])

  const handleLogin = useCallback(async () => {
    setLoggingIn(true)
    setLoginCountdown(300)
    loginTimerRef.current = setInterval(
      () => setLoginCountdown((v) => (v !== null && v > 0 ? v - 1 : 0)),
      1000,
    )
    try {
      const raw: unknown = await api.login()
      if (isIpcError(raw)) {
        setToast(raw.error ?? 'Đăng nhập lỗi')
        setLogin({
          loggedIn: false,
          checkedAt: new Date().toISOString(),
          error: raw.error,
        })
        return
      }
      const res = raw as LoginStatus
      setLogin(res)
      if (res.error) setToast(res.error)
      else if (res.loggedIn) setToast('Đăng nhập thành công')
      else setToast(res.error ?? 'Chưa đăng nhập')
    } catch (e: unknown) {
      const msg =
        e instanceof Error ? e.message : (e as { message?: string })?.message
      setToast(msg ?? 'Đăng nhập lỗi mạng')
    } finally {
      if (loginTimerRef.current) clearInterval(loginTimerRef.current)
      loginTimerRef.current = null
      setLoggingIn(false)
      setLoginCountdown(null)
    }
  }, [])

  const handleLogout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      /* bỏ qua — vẫn đặt lại trạng thái đăng xuất */
    } finally {
      setLogin({ loggedIn: false, checkedAt: new Date().toISOString() })
      resetSyncState()
      setSyncDialogOpen(false)
      setSyncResult(null)
      setToast('Đã đăng xuất')
    }
  }, [resetSyncState])

  const handleLoginAndRetry = useCallback(async () => {
    setLoggingIn(true)
    try {
      const raw: unknown = await api.login()
      if (isIpcError(raw)) {
        setToast(raw.error ?? 'Đăng nhập lỗi')
        return
      }
      const res = raw as LoginStatus
      setLogin(res)
      if (res.loggedIn) {
        setToast('Đăng nhập thành công')
        // retry preview nhẹ after login — coi như manual để có feedback nếu không có gì mới
        await runPreview({ manual: true })
      } else {
        setToast(res.error ?? 'Chưa đăng nhập')
      }
    } catch (e: unknown) {
      const msg =
        e instanceof Error ? e.message : (e as { message?: string })?.message
      setToast(msg ?? 'Đăng nhập lỗi')
    } finally {
      setLoggingIn(false)
    }
  }, [runPreview])

  // Gate fix Pha B: chỉ khi bấm Đồng bộ mới fetchBatch với selectedIds, không còn no-op — Lane D: concurrency Math.min(selected,6)||6
  const handleCommitNew = useCallback(async () => {
    if (!syncPreview) return
    if (selectedNewIds.size === 0) return
    const ids = [...selectedNewIds]
    const titles: Record<string, string> = {}
    try {
      for (const s of syncPreview.remoteSets ?? []) {
        if (ids.includes(s.id) && typeof s.title === 'string' && s.title.trim())
          titles[s.id] = s.title.trim()
      }
    } catch {}
    setCommitting(true)
    setSyncing(true)
    setSyncError(null)
    setSyncErrorCode(null)
    setSyncErrorDetails(null)
    try {
      const concurrency = 1
      const batch: any = await (api as any).fetchHocPhanBatch({
        setIds: ids,
        titles,
        headless: false,
        concurrency,
      })
      if (
        batch &&
        typeof batch === 'object' &&
        'ok' in batch &&
        (batch as any).ok === false
      ) {
        const parsed = parseStructuredError(batch)
        if (
          parsed.code === 'CANCELLED' ||
          String(parsed.message).toLowerCase().includes('cancelled')
        ) {
          setCommitting(false)
          setSyncing(false)
          return
        }
        if (
          parsed.code === 'needs_login' ||
          parsed.message.toLowerCase().includes('needs_login')
        ) {
          setSyncError('needs_login')
          setSyncErrorCode('needs_login')
          setSyncErrorDetails(null)
          return
        }
        setSyncError(parsed.message)
        setSyncErrorCode(parsed.code)
        setSyncErrorDetails(parsed.details ?? null)
        return
      }
      if (batch && (batch as any).error) {
        const parsed = parseStructuredError(batch)
        if (
          parsed.code === 'CANCELLED' ||
          String(parsed.message).toLowerCase().includes('cancelled')
        ) {
          setCommitting(false)
          setSyncing(false)
          return
        }
        if (
          parsed.code === 'needs_login' ||
          parsed.message.toLowerCase().includes('needs_login')
        ) {
          setSyncError('needs_login')
          setSyncErrorCode('needs_login')
          setSyncErrorDetails(null)
          return
        }
        setSyncError(parsed.message)
        setSyncErrorCode(parsed.code)
        setSyncErrorDetails(parsed.details ?? null)
        return
      }
      // Pha B success — store.save đã xảy ra trong electronProvider (chỉ ở full sync, không ở preview)
      setShowNewDialog(false)
      setRefreshSignal((n) => n + 1)
      if ((syncPreview.removedIds?.length ?? 0) > 0) {
        setShowDeleteDialog(true)
        setToast(
          `Đã đồng bộ ${ids.length} bộ mới — còn ${syncPreview.removedIds?.length ?? 0} bộ cần dọn dẹp`,
        )
      } else {
        setSyncDialogOpen(false)
        resetSyncState()
        setToast(`Đã đồng bộ ${ids.length} bộ mới`)
      }
      if (batch?.blockedIds?.length)
        console.warn(`[commit] blocked ${batch.blockedIds.length} sets`)
    } catch (e: unknown) {
      const parsed = parseStructuredError(e)
      if (
        parsed.code === 'CANCELLED' ||
        String(parsed.message).toLowerCase().includes('cancelled')
      ) {
        // cancelled — don't show error, dialog already closed by handleCloseSyncDialog
        setSyncError(null)
        setSyncErrorCode(null)
        setSyncErrorDetails(null)
      } else {
        setSyncError(parsed.message ?? 'Đồng bộ lỗi mạng')
        setSyncErrorCode(parsed.code)
        setSyncErrorDetails(parsed.details ?? null)
      }
    } finally {
      setCommitting(false)
      setSyncing(false)
    }
  }, [syncPreview, selectedNewIds, resetSyncState])

  const handleDiscardNewKeepLocal = useCallback(async () => {
    setShowNewDialog(false)
    if ((syncPreview?.removedIds?.length ?? 0) > 0) {
      setShowDeleteDialog(true)
    } else {
      setSyncDialogOpen(false)
      resetSyncState()
      setToast('Đã giữ lại local — bỏ qua đồng bộ')
    }
  }, [syncPreview, resetSyncState])

  const handleConfirmDelete = useCallback(async () => {
    setDeleting(true)
    try {
      const toDelete = [...selectedDeleteIds]
      for (const id of toDelete) {
        try {
          await api.removeSet(id)
        } catch {}
      }
      setRefreshSignal((n) => n + 1)
      setToast(
        toDelete.length
          ? `Đã xóa ${toDelete.length} bộ khỏi máy`
          : 'Đã giữ lại toàn bộ',
      )
      setShowDeleteDialog(false)
      setSyncDialogOpen(false)
      resetSyncState()
    } finally {
      setDeleting(false)
    }
  }, [selectedDeleteIds, resetSyncState])

  const handleKeepLocal = useCallback(async () => {
    setShowDeleteDialog(false)
    setSyncDialogOpen(false)
    resetSyncState()
    setToast('Đã giữ lại local')
  }, [resetSyncState])

  const location = useLocation()
  const isStudyMode =
    location.pathname.endsWith('/flashcards') ||
    location.pathname.endsWith('/learn') ||
    location.pathname.endsWith('/test') ||
    location.pathname.endsWith('/match')

  // LIGHTWEIGHT: bỏ cập nhật — học phần không thay đổi, chỉ sync bộ mới
  const toFetch = syncPreview?.toFetchPreview ?? []
  const newItems = toFetch.filter((r) => !localMap.has(r.id))

  return (
    <div className={'workspace-shell ' + (isStudyMode ? 'study-shell' : '')}>
      {!isStudyMode && (
        <WorkspaceHeader
          search={search}
          onSearch={setSearch}
          login={login}
          loggingIn={loggingIn}
          syncing={syncing}
          syncPreviewLoading={syncPreviewLoading}
          onSync={handleManualSync}
          onLogin={() => void handleLogin()}
          onLogout={handleLogout}
          onAdd={() => setAddOpen(true)}
        />
      )}
      <main className={isStudyMode ? 'study-main' : 'workspace-content'}>
        <div
          className="route-content animate-route-enter"
          key={location.pathname}
        >
          <RouteErrorBoundary>
            <Suspense
              fallback={
                <div
                  className="library-skeleton animate-pulse"
                  role="status"
                  aria-label="Loading"
                />
              }
            >
              <Routes>
                <Route
                  path="/"
                  element={
                    <TrangChu
                      search={search}
                      onAdd={() => setAddOpen(true)}
                      refreshSignal={refreshSignal}
                    />
                  }
                />
                <Route path="/set/:id" element={<SetPageRoute />} />
                <Route path="/set/:id/flashcards" element={<Flashcards />} />
                <Route path="/set/:id/learn" element={<Learn />} />
                <Route path="/set/:id/test" element={<Test />} />
                <Route path="/set/:id/match" element={<MatchPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </RouteErrorBoundary>
        </div>
      </main>
      <AddSetDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => setRefreshSignal((n) => n + 1)}
      />
      <DeskDialog
        open={syncDialogOpen}
        onClose={() => void handleCloseSyncDialog()}
        title={
          syncError
            ? 'Một kết nối cần thử lại.'
            : showDeleteDialog
              ? 'Sắp xếp lại thư viện.'
              : 'Mang kiến thức về góc học tập.'
        }
        subtitle="Bạn chọn những học phần muốn lưu. Bản xem trước không thay đổi dữ liệu trên máy."
      >
        {syncPreviewLoading || committing ? (
          <div className="sync-loading" role="status">
            <Spinner />
            <p>
              {committing
                ? 'Đang lưu học phần đã chọn…'
                : 'Đang xem trước thư viện Quizlet…'}
            </p>
            {specProgress && (
              <p>
                {specProgress.loaded} / {specProgress.total} học phần
              </p>
            )}
            <button
              className="quiet-button"
              onClick={() => void handleCloseSyncDialog()}
            >
              Hủy tác vụ
            </button>
          </div>
        ) : syncError ? (
          <div>
            <p className="answer-feedback is-wrong" role="alert">
              {syncError}
            </p>
            <div className="desk-actions">
              <button
                className="primary-button"
                disabled={loggingIn}
                onClick={() => void handleLoginAndRetry()}
              >
                Kết nối lại Quizlet
              </button>
              <button
                className="quiet-button"
                onClick={() => void runPreview({ manual: true })}
              >
                Thử lại
              </button>
            </div>
          </div>
        ) : showDeleteDialog ? (
          <>
            <p className="dialog-subtitle">
              Các học phần dưới đây không còn trong danh sách từ xa. Bạn có thể
              giữ bản ngoại tuyến hoặc chọn xóa khỏi máy.
            </p>
            <div className="sync-list">
              {removedDetails.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={selectedDeleteIds.has(item.id)}
                    onChange={(e) =>
                      setSelectedDeleteIds((prev) => {
                        const next = new Set(prev)
                        e.target.checked
                          ? next.add(item.id)
                          : next.delete(item.id)
                        return next
                      })
                    }
                  />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.cardCount || 0} thuật ngữ</small>
                  </span>
                </label>
              ))}
            </div>
            <div className="desk-actions">
              <button
                className="quiet-button"
                onClick={() => void handleKeepLocal()}
              >
                Giữ bản ngoại tuyến
              </button>
              <button
                className="primary-button"
                disabled={deleting || !selectedDeleteIds.size}
                onClick={() => void handleConfirmDelete()}
              >
                Xóa {selectedDeleteIds.size} học phần đã chọn
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="desk-section-heading">
              <p className="library-count">{newItems.length} học phần mới</p>
              <button
                className="quiet-button"
                onClick={() =>
                  setSelectedNewIds(
                    selectedNewIds.size === newItems.length
                      ? new Set()
                      : new Set(newItems.map((s) => s.id)),
                  )
                }
              >
                {selectedNewIds.size === newItems.length
                  ? 'Bỏ chọn tất cả'
                  : 'Chọn tất cả'}
              </button>
            </div>
            <div className="sync-list">
              {newItems.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={selectedNewIds.has(item.id)}
                    onChange={(e) =>
                      setSelectedNewIds((prev) => {
                        const next = new Set(prev)
                        e.target.checked
                          ? next.add(item.id)
                          : next.delete(item.id)
                        return next
                      })
                    }
                  />
                  <span>
                    <strong>{displayTitle(item.title, item.id)}</strong>
                    <small>
                      {item.termCount
                        ? item.termCount + ' thuật ngữ'
                        : 'Số thuật ngữ được xác định khi tải'}
                    </small>
                  </span>
                </label>
              ))}
            </div>
            {!newItems.length && (
              <p className="dialog-subtitle">
                Thư viện đã cập nhật. Bạn có thể tiếp tục học ngoại tuyến.
              </p>
            )}
            <div className="desk-actions">
              <button
                className="quiet-button"
                onClick={() => void handleDiscardNewKeepLocal()}
              >
                Để sau
              </button>
              <button
                className="primary-button"
                disabled={!selectedNewIds.size}
                onClick={() => void handleCommitNew()}
              >
                Lưu {selectedNewIds.size} học phần
              </button>
            </div>
          </>
        )}
      </DeskDialog>
      {toast && (
        <div className="desk-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}

/* ================= Trang chi tiết bộ học: lấy id từ route params ================= */

function SetPageRoute() {
  const { id } = useParams<{ id: string }>()
  return <SetPage id={id ?? ''} />
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function NotFound() {
  return (
    <div className="flex min-h-[50vh] animate-fade-in flex-col items-center justify-center gap-5 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-canvas text-muted">
        <Icon name="alert" className="h-7 w-7" />
      </div>
      <div>
        <p className="text-xl font-bold text-ink">Không tìm thấy trang</p>
        <p className="mt-1 text-sm text-muted">
          Trang bạn tìm không tồn tại hoặc đã bị di chuyển.
        </p>
      </div>
      <Link
        to="/"
        className="rounded-lg bg-quizlet px-6 py-3 text-[15px] font-semibold text-white transition hover:bg-quizlet-dark"
      >
        Về trang chủ
      </Link>
    </div>
  )
}
