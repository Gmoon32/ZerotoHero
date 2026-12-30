/**
 * @zerotohero/sync-engine — ipc/protocol
 * Zod-validated message protocol for Electron <-> sync-engine utilityProcess.
 * Supports both Electron utilityProcess (process.parentPort.postMessage / parentPort.on('message'))
 * and Node child_process.fork stdio (process.send / process.on('message')).
 *
 * Transport note:
 * - Parent (Electron main) forks child via utilityProcess.fork or child_process.fork.
 * - Child receives messages via BOTH:
 *     process.on('message', handler)                // Node fork
 *     (process as any).parentPort?.on('message', handler) // Electron utilityProcess
 *   and replies via:
 *     process.parentPort.postMessage(msg) if available, else process.send(msg)
 *
 * Zero Electron imports — detection via process.versions.electron / process.send / parentPort existence.
 */

import { z } from 'zod'

// ---------------------------------------------------------------------------
// Message type enum — must include the required types per spec
// 'close' kept as deprecated alias (maps to 'done') for backwards compat.
// ---------------------------------------------------------------------------

export const IPC_MESSAGE_TYPES = [
  'init',
  'fetchBatch',
  'fetchSets',
  'fetchVocab',
  'progress',
  'result',
  'error',
  'challenge',
  'challenge-solved',
  'done',
  'ping',
  'cancel',
] as const

export type IpcMessageType = (typeof IPC_MESSAGE_TYPES)[number]

// Backwards-compat: some older callers send 'close' — treated as 'done'
export const LEGACY_CLOSE_TYPE = 'close' as const
export type LegacyIpcMessageType = IpcMessageType | typeof LEGACY_CLOSE_TYPE

export const ipcMessageTypeSchema = z.enum(IPC_MESSAGE_TYPES)

// zod schema that also accepts legacy 'close' and normalises to 'done' via transform
export const ipcMessageTypeWithLegacySchema = z
  .enum([...IPC_MESSAGE_TYPES, LEGACY_CLOSE_TYPE] as unknown as [string, ...string[]])
  .transform((v) => (v === LEGACY_CLOSE_TYPE ? ('done' as IpcMessageType) : (v as IpcMessageType)))

// ---------------------------------------------------------------------------
// Payload types — per spec
// ---------------------------------------------------------------------------

export interface InitPayload {
  userDataDir?: string
  headless?: boolean
  proxy?: string
  locale?: string
  challengeTimeoutMs?: number
  executablePath?: string
}

export interface FetchBatchPayload {
  setIds: string[]
  mode?: 'hardcore' | 'normal'
  challengeTimeoutMs?: number
  headless?: boolean
  proxy?: string
  titles?: Record<string, string>
  sets?: Array<{ id: string; title: string; url?: string }>
  concurrency?: number
}

export interface FetchSetsPayload {
  setIds?: string[]
}

export interface FetchVocabPayload {
  setId?: string
  setIds?: string[]
  mode?: 'hardcore' | 'normal'
  challengeTimeoutMs?: number
  title?: string
  titles?: Record<string, string>
}

export interface ProgressPayload {
  step: number
  total: number
  currentId?: string
  cf?: boolean
  delay?: number
  message?: string
  ts?: number
}

export interface ResultPayload {
  data?: unknown
  sets?: unknown[]
  vocabs?: unknown
  results?: unknown[]
  blockedIds?: string[]
  [k: string]: unknown
}

export type SyncErrorCode =
  | 'CAPTCHA_GATE_TIMEOUT'
  | 'CAPTCHA_EXPAND_BLOCKED'
  | 'CAPTCHA_GATE_FAILED'
  | 'FETCH_TIMEOUT'
  | 'SYNC_ENGINE_EXIT'
  | 'NETWORK_ERROR'
  | 'CANCELLED'
  | 'UNKNOWN'

export const SYNC_ERROR_CODES: readonly SyncErrorCode[] = [
  'CAPTCHA_GATE_TIMEOUT',
  'CAPTCHA_EXPAND_BLOCKED',
  'CAPTCHA_GATE_FAILED',
  'FETCH_TIMEOUT',
  'SYNC_ENGINE_EXIT',
  'NETWORK_ERROR',
  'CANCELLED',
  'UNKNOWN',
] as const

export interface ErrorPayload {
  code: string // SyncErrorCode | string — keep string for backward compat, see SyncErrorCode type
  message: string
  details?: unknown
  stack?: string
}

export interface ChallengePayload {
  url: string
  type: string
  challengeType?: string
}

// ---------------------------------------------------------------------------
// Zod schemas for payloads
// ---------------------------------------------------------------------------

export const initPayloadSchema = z
  .object({
    userDataDir: z.string().optional(),
    headless: z.boolean().optional(),
    proxy: z.string().optional(),
    locale: z.string().optional(),
    challengeTimeoutMs: z.number().int().nonnegative().optional(),
    executablePath: z.string().optional(),
  })
  .passthrough()

export const fetchBatchPayloadSchema = z
  .object({
    setIds: z.array(z.string().min(1)),
    mode: z.enum(['hardcore', 'normal']).optional(),
    challengeTimeoutMs: z.number().int().nonnegative().optional(),
    headless: z.boolean().optional(),
    proxy: z.string().optional(),
    titles: z.record(z.string(), z.string()).optional(),
    sets: z
      .array(
        z
          .object({ id: z.string().min(1), title: z.string(), url: z.string().optional() })
          .passthrough(),
      )
      .optional(),
    concurrency: z.number().int().min(1).max(12).optional(),
  })
  .passthrough()

export const fetchSetsPayloadSchema = z
  .object({
    setIds: z.array(z.string()).optional(),
  })
  .passthrough()

export const fetchVocabPayloadSchema = z
  .object({
    setId: z.string().optional(),
    setIds: z.array(z.string()).optional(),
    mode: z.enum(['hardcore', 'normal']).optional(),
    challengeTimeoutMs: z.number().int().nonnegative().optional(),
    title: z.string().optional(),
    titles: z.record(z.string(), z.string()).optional(),
  })
  .passthrough()

export const progressPayloadSchema = z
  .object({
    step: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    currentId: z.string().optional(),
    cf: z.boolean().optional(),
    delay: z.number().int().nonnegative().optional(),
    message: z.string().optional(),
    ts: z.number().optional(),
  })
  .passthrough()

export const resultPayloadSchema = z
  .object({
    data: z.unknown().optional(),
    sets: z.array(z.unknown()).optional(),
    vocabs: z.unknown().optional(),
    results: z.array(z.unknown()).optional(),
    blockedIds: z.array(z.string()).optional(),
  })
  .passthrough()

export const errorPayloadSchema = z
  .object({
    // code optional for backward compat — parseIpcMessage should accept missing code (defaults to UNKNOWN when creating)
    code: z.string().min(1).optional(),
    message: z.string().min(1),
    details: z.unknown().optional(),
    stack: z.string().optional(),
  })
  .passthrough()

export const challengePayloadSchema = z
  .object({
    url: z.string(),
    type: z.string(),
    challengeType: z.string().optional(),
  })
  .passthrough()

export const pingPayloadSchema = z.unknown().optional()
export const donePayloadSchema = z.unknown().optional()
export const cancelPayloadSchema = z.unknown().optional()

// Map type -> schema for validation (used by parse)
export const payloadSchemaByType: Record<IpcMessageType, z.ZodTypeAny> = {
  init: initPayloadSchema,
  fetchBatch: fetchBatchPayloadSchema,
  fetchSets: fetchSetsPayloadSchema,
  fetchVocab: fetchVocabPayloadSchema,
  progress: progressPayloadSchema,
  result: resultPayloadSchema,
  error: errorPayloadSchema,
  challenge: challengePayloadSchema,
  'challenge-solved': challengePayloadSchema,
  done: donePayloadSchema,
  ping: pingPayloadSchema as z.ZodTypeAny,
  cancel: cancelPayloadSchema as z.ZodTypeAny,
}

// ---------------------------------------------------------------------------
// IpcMessage
// ---------------------------------------------------------------------------

export interface IpcMessage<T = unknown> {
  id: string
  type: IpcMessageType
  payload?: T
  timestamp: number
  // backwards compat: older placeholder used `error` string field
  error?: string
}

export const ipcMessageSchema = z
  .object({
    id: z.string().min(1),
    type: ipcMessageTypeSchema,
    payload: z.unknown().optional(),
    timestamp: z.number().int().nonnegative(),
    error: z.string().optional(),
  })
  .passthrough()

// Lenient schema that accepts legacy 'close' and missing id/timestamp (auto-filled on parse)
export const lenientIpcMessageSchema = z
  .object({
    id: z.string().optional(),
    type: z.enum([...IPC_MESSAGE_TYPES, LEGACY_CLOSE_TYPE] as unknown as [string, ...string[]]),
    payload: z.unknown().optional(),
    timestamp: z.number().optional(),
    error: z.string().optional(),
  })
  .passthrough()

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let _seq = 0

function generateId(): string {
  _seq = (_seq + 1) % Number.MAX_SAFE_INTEGER
  // short random + seq + timestamp to avoid collisions across restarts
  const rnd = Math.random().toString(36).slice(2, 8)
  return `msg_${Date.now().toString(36)}_${_seq}_${rnd}`
}

/**
 * Create a validated IpcMessage.
 * Auto-generates id and timestamp if not provided.
 */
export function createIpcMessage<T>(
  type: IpcMessageType | LegacyIpcMessageType,
  payload?: T,
  id?: string,
): IpcMessage<T> {
  const normalizedType: IpcMessageType = type === LEGACY_CLOSE_TYPE ? 'done' : (type as IpcMessageType)
  // Validate type at runtime
  const parsedType = ipcMessageTypeSchema.safeParse(normalizedType)
  if (!parsedType.success) {
    throw new Error(`[protocol] invalid IpcMessage type: ${String(type)}`)
  }
  return {
    id: id ?? generateId(),
    type: normalizedType,
    ...(payload !== undefined ? { payload } : {}),
    timestamp: Date.now(),
  }
}

/**
 * Type guard — strict check via zod (requires id, type, timestamp).
 * For lenient check (accepts missing id/timestamp and legacy 'close'), use isIpcMessageLenient.
 */
export function isIpcMessage(x: unknown): x is IpcMessage {
  return ipcMessageSchema.safeParse(x).success
}

export function isIpcMessageLenient(x: unknown): x is IpcMessage {
  if (!x || typeof x !== 'object') return false
  const obj = x as Record<string, unknown>
  if (typeof obj['type'] !== 'string') return false
  const t = obj['type'] as string
  if (t === LEGACY_CLOSE_TYPE) return true
  return (IPC_MESSAGE_TYPES as readonly string[]).includes(t)
}

/**
 * Parse and normalize a raw message (from process.on('message') or parentPort).
 * - Accepts both wrapped {data: msg} (utilityProcess parentPort) and raw msg
 * - Accepts missing id/timestamp and fills them
 * - Maps legacy 'close' -> 'done'
 * - Validates payload shape per type (passthrough, so extra fields allowed)
 * Returns normalized IpcMessage or null if invalid.
 */
export function parseIpcMessage(raw: unknown): IpcMessage | null {
  if (raw == null) return null

  // Electron utilityProcess parentPort may deliver { data: IpcMessage } or just IpcMessage
  // Node fork delivers the object directly. Also handle if wrapped as { data: ... }
  let candidate: unknown = raw
  if (typeof raw === 'object' && raw !== null && 'data' in (raw as Record<string, unknown>)) {
    const inner = (raw as Record<string, unknown>)['data']
    // Heuristic: if inner looks like an IpcMessage (has type), use it
    if (inner && typeof inner === 'object' && 'type' in (inner as Record<string, unknown>)) {
      candidate = inner
    }
  }

  // Also handle case where message is JSON string
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate)
    } catch {
      return null
    }
  }

  const lenient = lenientIpcMessageSchema.safeParse(candidate)
  if (!lenient.success) return null

  const data = lenient.data as { id?: string; type: string; payload?: unknown; timestamp?: number; error?: string }
  const rawType = data.type as string
  const normalizedType: IpcMessageType = rawType === LEGACY_CLOSE_TYPE ? 'done' : (rawType as IpcMessageType)

  // Validate normalized type
  if (!(IPC_MESSAGE_TYPES as readonly string[]).includes(normalizedType)) return null

  // Validate payload for known types if present — lenient (passthrough) so we just ensure it parses when possible
  const schema = payloadSchemaByType[normalizedType]
  if (schema && data.payload !== undefined) {
    const payloadParse = schema.safeParse(data.payload)
    if (!payloadParse.success) {
      // still return message but payload may be raw — don't reject whole message for minor payload issues
      // For strict callers they can call validatePayload separately
    }
  }

  return {
    id: data.id ?? generateId(),
    type: normalizedType,
    ...(data.payload !== undefined ? { payload: data.payload } : {}),
    timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
    ...(data.error !== undefined ? { error: data.error } : {}),
  }
}

/**
 * Validate that a message's payload matches the expected schema for its type.
 * Returns zod SafeParse result.
 */
export function validatePayloadForMessage(
  msg: IpcMessage,
): ReturnType<z.ZodTypeAny['safeParse']> {
  const schema = payloadSchemaByType[msg.type]
  if (!schema) return { success: true, data: msg.payload } as unknown as ReturnType<z.ZodTypeAny['safeParse']>
  return schema.safeParse(msg.payload)
}

// ---------------------------------------------------------------------------
// Transport helpers — zero Electron import, dynamic detection
// ---------------------------------------------------------------------------

export type ParentPortLike = {
  on: (event: string, handler: (e: unknown) => void) => void
  off?: (event: string, handler: (e: unknown) => void) => void
  postMessage: (msg: unknown) => void
}

// Keep track of whether we're running as a forked child / utilityProcess
export function isUtilityProcess(): boolean {
  try {
    if (typeof process === 'undefined') return false
    // Electron sets process.versions.electron when running under Electron
    const hasElectronVersion =
      !!(process as unknown as { versions?: { electron?: string } }).versions?.electron
    if (hasElectronVersion) return true
    if (typeof process.env !== 'undefined' && process.env['ELECTRON_RUN_AS_NODE']) return true
    if (typeof (process as unknown as { send?: unknown }).send === 'function') return true
    const pp = (process as unknown as { parentPort?: unknown }).parentPort
    if (pp && typeof (pp as { postMessage?: unknown }).postMessage === 'function') return true
  } catch {}
  return false
}

function getParentPort(): ParentPortLike | null {
  try {
    const pp = (process as unknown as { parentPort?: ParentPortLike }).parentPort
    if (pp && typeof pp.postMessage === 'function' && typeof pp.on === 'function') return pp
  } catch {}
  return null
}

function canUseProcessSend(): boolean {
  try {
    return typeof (process as unknown as { send?: unknown }).send === 'function'
  } catch {
    return false
  }
}

/**
 * Send an IpcMessage to the parent via the best available transport.
 * - Prefers Electron utilityProcess parentPort.postMessage if available
 * - Falls back to Node child_process fork process.send
 * - Returns true if sent, false if no transport available
 */
export function sendIpcMessage(msg: IpcMessage): boolean {
  // Prefer parentPort (Electron utilityProcess) — more reliable in that env
  const pp = getParentPort()
  if (pp) {
    try {
      pp.postMessage(msg)
      return true
    } catch {}
  }
  if (canUseProcessSend()) {
    try {
      ;(process as unknown as { send: (m: unknown) => void }).send(msg)
      return true
    } catch {}
  }
  // No transport — for manual testing, log to stdout (not ideal but avoids silent drop)
  // We intentionally don't throw to keep worker resilient
  try {
    // eslint-disable-next-line no-console
    console.warn('[protocol] no IPC transport available, dropping message', msg.type, msg.id)
  } catch {}
  return false
}

/**
 * Register a handler for incoming IpcMessages from parent.
 * Listens on BOTH process.on('message') (Node fork) AND parentPort.on('message') (Electron).
 * Returns a disposer to remove listeners.
 */
export function onIpcMessage(handler: (msg: IpcMessage) => void): () => void {
  const disposers: Array<() => void> = []

  const wrapped = (raw: unknown): void => {
    const parsed = parseIpcMessage(raw)
    if (!parsed) return
    try {
      handler(parsed)
    } catch {}
  }

  // Node child_process.fork stdio
  try {
    if (typeof process !== 'undefined' && typeof (process as unknown as { on?: unknown }).on === 'function') {
      ;(process as unknown as { on: (e: string, h: (m: unknown) => void) => void }).on('message', wrapped)
      disposers.push(() => {
        try {
          const off = (process as unknown as { off?: (e: string, h: (m: unknown) => void) => void }).off
          const remove = (process as unknown as { removeListener?: (e: string, h: (m: unknown) => void) => void }).removeListener
          if (typeof off === 'function') off.call(process, 'message', wrapped as never)
          else if (typeof remove === 'function') remove.call(process, 'message', wrapped as never)
        } catch {}
      })
    }
  } catch {}

  // Electron utilityProcess parentPort
  try {
    const pp = getParentPort()
    if (pp) {
      const portHandler = (e: unknown): void => {
        // Electron wraps as { data: msg } inside MessageEvent, but utilityProcess parentPort delivers raw?
        // parseIpcMessage already handles {data: ...} unwrapping, so we can pass e directly
        wrapped(e)
      }
      pp.on('message', portHandler)
      disposers.push(() => {
        try {
          if (typeof pp.off === 'function') pp.off('message', portHandler as never)
          else if (typeof (pp as unknown as { removeListener?: (e: string, h: unknown) => void }).removeListener === 'function') {
            ;(pp as unknown as { removeListener: (e: string, h: unknown) => void }).removeListener('message', portHandler as never)
          }
        } catch {}
      })
    }
  } catch {}

  return () => {
    for (const d of disposers) {
      try {
        d()
      } catch {}
    }
  }
}

/**
 * Helper to create a structured error IPC message with SyncErrorCode.
 * Keeps backward compat: code is string, callers may use SyncErrorCode or raw string.
 */
export function createErrorIpc(
  code: SyncErrorCode | string,
  message: string,
  details?: unknown,
  correlationId?: string,
): IpcMessage<ErrorPayload> {
  const normalizedCode = code && String(code).trim() ? String(code).trim() : 'UNKNOWN'
  const payload: ErrorPayload = {
    code: normalizedCode,
    message,
    ...(details !== undefined ? { details } : {}),
  }
  return createIpcMessage('error', payload, correlationId)
}

export function createErrorPayload(
  code: SyncErrorCode | string,
  message: string,
  details?: unknown,
): ErrorPayload {
  const normalizedCode = code && String(code).trim() ? String(code).trim() : 'UNKNOWN'
  return {
    code: normalizedCode,
    message,
    ...(details !== undefined ? { details } : {}),
  }
}

export interface ManualCaptchaRequestPayload { url: string; reason: string; challengeType?: string }
export interface ManualCaptchaResponsePayload { confirmed: boolean; reopen?: boolean }
export const manualCaptchaRequestPayloadSchema = z.object({ url: z.string(), reason: z.string(), challengeType: z.string().optional() }).passthrough()
export const manualCaptchaResponsePayloadSchema = z.object({ confirmed: z.boolean(), reopen: z.boolean().optional() }).passthrough()
export const ManualCaptchaRequestPayloadSchema = manualCaptchaRequestPayloadSchema
export const ManualCaptchaResponsePayloadSchema = manualCaptchaResponsePayloadSchema
export function requestManualCaptchaConfirm(url: string, reason: string, opts?: { timeoutMs?: number; challengeType?: string }): Promise<boolean> {
  const timeoutMs = typeof opts?.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? Math.floor(opts.timeoutMs) : 300_000
  const challengeType = opts?.challengeType ?? 'cloudflare'
  const payload: ChallengePayload & { reason: string } = { url, type: challengeType, reason, challengeType } as unknown as ChallengePayload & { reason: string }
  const msg = createIpcMessage('challenge', payload as unknown)
  const hasTransport = (() => {
    try {
      if (getParentPort()) return true
      if (canUseProcessSend()) return true
    } catch {}
    return false
  })()
  if (!hasTransport) {
    try { console.warn('[protocol] no IPC transport; solve verification in the browser window') } catch {}
    return Promise.resolve(true)
  }
  return new Promise<boolean>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        cleanup()
        const err = Object.assign(new Error(`[protocol] challenge confirm timeout after ${timeoutMs}ms url=${url.slice(0, 120)} reason=${reason}`), { code: 'CAPTCHA_GATE_TIMEOUT' })
        reject(err)
      }
    }, timeoutMs)
    const handler = (incoming: IpcMessage): void => {
      try {
        if (incoming.id !== msg.id) return
        if (incoming.type === 'result' || incoming.type === 'done' || incoming.type === 'challenge') {
          const pl = incoming.payload as Record<string, unknown> | undefined
          if (pl && typeof (pl as Record<string, unknown>)['confirmed'] === 'boolean') {
            const confirmed = (pl as Record<string, unknown>)['confirmed'] as boolean
            if (!settled) { settled = true; clearTimeout(timer); cleanup(); resolve(!!confirmed) }
          } else if (incoming.type === 'result' || incoming.type === 'done') {
            if (!settled) { settled = true; clearTimeout(timer); cleanup(); resolve(true) }
          } else if (incoming.type === 'challenge') {
            if (!settled) { settled = true; clearTimeout(timer); cleanup(); resolve(true) }
          }
        } else if (incoming.type === 'error') {
          const pl = incoming.payload as Record<string, unknown> | undefined
          const code = String((pl?.['code'] ?? 'UNKNOWN'))
          const message = String(pl?.['message'] ?? pl?.['error'] ?? 'challenge error')
          if (!settled) { settled = true; clearTimeout(timer); cleanup(); const err = Object.assign(new Error(message), { code }); reject(err) }
        }
      } catch {}
    }
    const disposer = onIpcMessage(handler)
    const cleanup = (): void => {
      try { disposer() } catch {}
      try { clearTimeout(timer) } catch {}
    }
    try {
      const sent = sendIpcMessage(msg)
      if (!sent) {
        try { console.warn('[protocol] requestManualCaptchaConfirm sendIpcMessage returned false', url.slice(0, 80)) } catch {}
      }
    } catch (e) {
      if (!settled) { settled = true; clearTimeout(timer); cleanup(); reject(e as Error) }
    }
  })
}
export function onManualCaptchaRequest(handler: (payload: ManualCaptchaRequestPayload, id: string) => Promise<boolean> | boolean): () => void {
  return onIpcMessage(async (msg) => {
    if (msg.type !== 'challenge') return
    try {
      const payload = (msg.payload ?? {}) as Record<string, unknown>
      const url = String(payload['url'] ?? '')
      const reason = String(payload['reason'] ?? payload['type'] ?? 'challenge')
      const challengeType = String(payload['challengeType'] ?? payload['type'] ?? 'cloudflare')
      let confirmed = false
      try {
        const res = handler({ url, reason, challengeType } as ManualCaptchaRequestPayload, msg.id)
        confirmed = !!(res instanceof Promise ? await res : res)
      } catch (e) {
        try { console.warn('[protocol] onManualCaptchaRequest handler error', (e as Error).message) } catch {}
        confirmed = false
      }
      const respPayload: ManualCaptchaResponsePayload = { confirmed }
      const resp = createIpcMessage('result', respPayload as unknown, msg.id)
      try { sendIpcMessage(resp) } catch {}
    } catch {}
  })
}

// Aliases for backwards compat with placeholder
export const IpcMessageSchema = ipcMessageSchema
export const InitPayloadSchema = initPayloadSchema
export const FetchBatchPayloadSchema = fetchBatchPayloadSchema
export const ProgressPayloadSchema = progressPayloadSchema
export const ResultPayloadSchema = resultPayloadSchema
export const ErrorPayloadSchema = errorPayloadSchema
export const ChallengePayloadSchema = challengePayloadSchema
