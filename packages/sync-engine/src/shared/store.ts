/**
 * @zerotohero/sync-engine — shared/store
 * Pure Node bridge types for persistence. No Electron.
 *
 * Provides PersistedSyncState, StoreBridge interface, in-memory and file-backed impls,
 * plus zod schemas for validation.
 */

import { z } from 'zod'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { SyncCookie } from './cookies.js'

// --- Throttle state ---

export interface ThrottleState {
  /** Unix ms of last successful fetch */
  lastFetchAt?: number
  /** Count of requests in current window */
  requestCount?: number
  /** Consecutive errors (for backoff) */
  consecutiveErrors?: number
  /** If blocked, unix ms until unblocked */
  blockedUntil?: number
  /** Current delay between requests */
  delayMs?: number
  /** Concurrency limit */
  concurrency?: number
}

export const throttleStateSchema = z
  .object({
    lastFetchAt: z.number().optional(),
    requestCount: z.number().int().nonnegative().optional(),
    consecutiveErrors: z.number().int().nonnegative().optional(),
    blockedUntil: z.number().optional(),
    delayMs: z.number().nonnegative().optional(),
    concurrency: z.number().int().positive().optional(),
  })
  .passthrough()

// --- SyncCookie zod ---

export const syncCookieSchema = z.object({
  name: z.string().min(1),
  value: z.string(),
  domain: z.string().optional(),
  path: z.string().optional(),
  expires: z.number().optional(),
  httpOnly: z.boolean().optional(),
  secure: z.boolean().optional(),
  sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
})

// --- PersistedSyncState ---

export interface PersistedSyncState {
  cookies: SyncCookie[]
  /** ISO timestamp of last sync, or null if never */
  lastSyncAt: string | null
  /** Optional throttle / backoff state */
  throttleState?: ThrottleState | null
}

export const persistedSyncStateSchema = z.object({
  cookies: z.array(syncCookieSchema),
  lastSyncAt: z.string().nullable(),
  throttleState: throttleStateSchema.nullable().optional(),
})

/** Alias for external consumers */
export const PersistedSyncStateSchema = persistedSyncStateSchema
export const SyncCookieSchema = syncCookieSchema
export const ThrottleStateSchema = throttleStateSchema

export type PersistedSyncStateInput = z.input<typeof persistedSyncStateSchema>

// --- Bridge interface ---

export interface StoreBridge {
  /** Read current cookies (filtered view of state). */
  getCookies(): Promise<SyncCookie[]>
  /** Replace cookies and bump lastSyncAt. */
  setCookies(cookies: SyncCookie[]): Promise<void>
  /** Read full persisted state. */
  getState(): Promise<PersistedSyncState>
  /** Replace full state (validated). */
  setState(state: PersistedSyncState): Promise<void>
  /** Clear all state (reset to defaults) */
  clear?(): Promise<void>
}

// --- Helpers ---

function defaultState(overrides?: Partial<PersistedSyncState>): PersistedSyncState {
  const base: PersistedSyncState = {
    cookies: [],
    lastSyncAt: null,
    throttleState: null,
  }
  if (!overrides) return base
  return {
    cookies: overrides.cookies ? [...overrides.cookies] : base.cookies,
    lastSyncAt: overrides.lastSyncAt !== undefined ? overrides.lastSyncAt : base.lastSyncAt,
    throttleState: overrides.throttleState !== undefined ? overrides.throttleState : base.throttleState,
  }
}

function cloneState(s: PersistedSyncState): PersistedSyncState {
  return {
    cookies: s.cookies.map((c) => ({ ...c })),
    lastSyncAt: s.lastSyncAt,
    throttleState: s.throttleState ? { ...s.throttleState } : null,
  }
}

function validateState(state: PersistedSyncState): PersistedSyncState {
  return persistedSyncStateSchema.parse(state) as PersistedSyncState
}

// --- In-memory implementation ---

/**
 * Create an in-memory store. Useful for tests and for sync-engine worker without file persistence.
 * Each instance is isolated.
 */
export function createMemoryStore(initial?: Partial<PersistedSyncState>): StoreBridge {
  let state: PersistedSyncState = validateState(defaultState(initial))

  return {
    async getCookies(): Promise<SyncCookie[]> {
      return state.cookies.map((c) => ({ ...c }))
    },
    async setCookies(cookies: SyncCookie[]): Promise<void> {
      const parsed = z.array(syncCookieSchema).parse(cookies) as SyncCookie[]
      state = {
        ...state,
        cookies: parsed.map((c) => ({ ...c })),
        lastSyncAt: new Date().toISOString(),
      }
    },
    async getState(): Promise<PersistedSyncState> {
      return cloneState(state)
    },
    async setState(next: PersistedSyncState): Promise<void> {
      state = cloneState(validateState(next))
    },
    async clear(): Promise<void> {
      state = defaultState()
    },
  }
}

// --- File-backed implementation ---

/**
 * Create a file-backed store. Reads/writes JSON at `filePath`.
 * - If file missing, returns default state and creates file on next write.
 * - On read, validates with zod; if invalid, falls back to default (and overwrites on next write).
 * - Writes are atomic: write to temp file then rename.
 * - Ensures parent directory exists.
 */
export function createFileStore(filePath: string): StoreBridge {
  const resolved = path.resolve(filePath)
  let cache: PersistedSyncState | null = null
  let cacheLoaded = false
  let writeQueue: Promise<void> = Promise.resolve()

  async function ensureDir(): Promise<void> {
    try {
      await fs.promises.mkdir(path.dirname(resolved), { recursive: true })
    } catch {
      // fallback sync
      try {
        fs.mkdirSync(path.dirname(resolved), { recursive: true })
      } catch {}
    }
  }

  async function loadFromFile(): Promise<PersistedSyncState> {
    if (cacheLoaded && cache) return cloneState(cache)
    try {
      const raw = await fs.promises.readFile(resolved, 'utf-8')
      const json = JSON.parse(raw) as unknown
      const parsed = persistedSyncStateSchema.safeParse(json)
      if (parsed.success) {
        cache = parsed.data as PersistedSyncState
        cacheLoaded = true
        return cloneState(cache)
      }
      // zod failed — treat as corrupt, return default
      // keep cache as default but don't overwrite file until next set
      // eslint-disable-next-line no-console
      console.warn(`[store] invalid state at ${resolved}, using default`, parsed.error.flatten())
      cache = defaultState()
      cacheLoaded = true
      return cloneState(cache)
    } catch (e: unknown) {
      const err = e as NodeJS.ErrnoException
      if (err && (err.code === 'ENOENT' || /no such file/i.test(String(err.message)))) {
        cache = defaultState()
        cacheLoaded = true
        return cloneState(cache)
      }
      // other read/parse error — warn and fallback
      // eslint-disable-next-line no-console
      console.warn(`[store] read failed ${resolved}:`, (e as Error).message ?? String(e))
      cache = defaultState()
      cacheLoaded = true
      return cloneState(cache)
    }
  }

  function loadSyncFallback(): PersistedSyncState {
    try {
      if (fs.existsSync(resolved)) {
        const raw = fs.readFileSync(resolved, 'utf-8')
        const json = JSON.parse(raw) as unknown
        const parsed = persistedSyncStateSchema.safeParse(json)
        if (parsed.success) return parsed.data as PersistedSyncState
      }
    } catch {}
    return defaultState()
  }

  async function writeAtomically(state: PersistedSyncState): Promise<void> {
    const data = JSON.stringify(validateState(state), null, 2)
    await ensureDir()
    const tmp = `${resolved}.tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    // queue writes to avoid races
    const task = (async () => {
      await fs.promises.writeFile(tmp, data, 'utf-8')
      await fs.promises.rename(tmp, resolved)
    })()
    writeQueue = writeQueue.then(() => task).catch(() => task)
    await writeQueue
    // cleanup tmp on failure
    try {
      if (fs.existsSync(tmp)) await fs.promises.unlink(tmp)
    } catch {}
  }

  // sync helpers for immediate fallback if async not awaited
  void loadFromFile().catch(() => {
    if (!cacheLoaded) {
      cache = loadSyncFallback()
      cacheLoaded = true
    }
  })

  return {
    async getCookies(): Promise<SyncCookie[]> {
      const s = await loadFromFile()
      return s.cookies.map((c) => ({ ...c }))
    },
    async setCookies(cookies: SyncCookie[]): Promise<void> {
      const parsed = z.array(syncCookieSchema).parse(cookies) as SyncCookie[]
      const current = await loadFromFile()
      const next: PersistedSyncState = {
        ...current,
        cookies: parsed.map((c) => ({ ...c })),
        lastSyncAt: new Date().toISOString(),
      }
      cache = cloneState(next)
      cacheLoaded = true
      await writeAtomically(next)
    },
    async getState(): Promise<PersistedSyncState> {
      return loadFromFile()
    },
    async setState(next: PersistedSyncState): Promise<void> {
      const validated = cloneState(validateState(next))
      cache = cloneState(validated)
      cacheLoaded = true
      await writeAtomically(validated)
    },
    async clear(): Promise<void> {
      const next = defaultState()
      cache = cloneState(next)
      cacheLoaded = true
      await writeAtomically(next)
    },
  }
}

// --- Legacy class alias for backwards compat ---

/**
 * @deprecated use StoreBridge interface + createMemoryStore/createFileStore
 * Kept so `import { StoreBridge }` as class still type-checks in old code.
 */
export class StoreBridgeClass implements StoreBridge {
  private readonly inner: StoreBridge
  constructor(opts?: { filePath?: string; initial?: Partial<PersistedSyncState> }) {
    if (opts?.filePath) this.inner = createFileStore(opts.filePath)
    else this.inner = createMemoryStore(opts?.initial)
  }
  getCookies(): Promise<SyncCookie[]> {
    return this.inner.getCookies()
  }
  setCookies(cookies: SyncCookie[]): Promise<void> {
    return this.inner.setCookies(cookies)
  }
  getState(): Promise<PersistedSyncState> {
    return this.inner.getState()
  }
  setState(state: PersistedSyncState): Promise<void> {
    return this.inner.setState(state)
  }
  clear(): Promise<void> {
    return this.inner.clear?.() ?? Promise.resolve()
  }
}

// Re-export type for consumers that expect BridgeSetData / SharedStoreOptions
export interface SharedStoreOptions {
  dataDir?: string
  filePath?: string
}

export interface BridgeSetData {
  id: string
  title: string
  sourceUrl: string
  fetchedAt: string
  cardCount?: number
}
