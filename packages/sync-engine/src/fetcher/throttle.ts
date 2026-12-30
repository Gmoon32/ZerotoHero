/**
 * @zerotohero/sync-engine — fetcher/throttle
 * Adaptive throttle with hardcore / normal modes.
 * Pure Node, zero Electron.
 *
 * Hardcore defaults match electronProvider batch: warmup 1200 + jitter 200-400,
 * steady 700 + jitter 100-250, backoff 2000 doubling up to 8000, jitter to avoid fingerprint.
 */

export type ThrottleMode = 'hardcore' | 'normal';

export interface ThrottlerOptions {
  mode?: ThrottleMode;
  warmupMs?: number;
  steadyMs?: number;
  backoffMs?: number;
  warmupSteps?: number;
  maxBackoffMs?: number;
}

/**
 * Persistable snapshot. Stored via shared/store.ts ThrottleState or separate.
 */
export interface ThrottleState {
  mode: ThrottleMode;
  consecutiveThrottles: number;
  warmupMs: number;
  steadyMs: number;
  backoffMs: number;
  maxBackoffMs: number;
  warmupSteps: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

const HARDCORE_DEFAULTS = {
  warmupMs: 1200,
  steadyMs: 700,
  backoffMs: 2000,
  warmupSteps: 3,
  maxBackoffMs: 8000,
} as const;

const NORMAL_DEFAULTS = {
  warmupMs: 800,
  steadyMs: 400,
  backoffMs: 1500,
  warmupSteps: 2,
  maxBackoffMs: 8000,
} as const;

export class Throttler {
  public readonly mode: ThrottleMode;
  public readonly warmupMs: number;
  public readonly steadyMs: number;
  public readonly backoffMs: number;
  public readonly maxBackoffMs: number;
  public readonly warmupSteps: number;

  /** Consecutive 403/429/503 hits — drives progressive backoff. */
  public consecutiveThrottles = 0;

  constructor(opts: ThrottlerOptions = {}) {
    const mode: ThrottleMode = opts.mode ?? 'hardcore';
    this.mode = mode;
    const d = mode === 'hardcore' ? HARDCORE_DEFAULTS : NORMAL_DEFAULTS;
    this.warmupMs = typeof opts.warmupMs === 'number' ? opts.warmupMs : d.warmupMs;
    this.steadyMs = typeof opts.steadyMs === 'number' ? opts.steadyMs : d.steadyMs;
    this.backoffMs = typeof opts.backoffMs === 'number' ? opts.backoffMs : d.backoffMs;
    this.maxBackoffMs = typeof opts.maxBackoffMs === 'number' ? opts.maxBackoffMs : d.maxBackoffMs;
    this.warmupSteps = typeof opts.warmupSteps === 'number' ? opts.warmupSteps : d.warmupSteps;
  }

  /**
   * Jitter helper: base + random [minJitter, maxJitter].
   * Used to avoid fingerprint: warmup 200-400, steady 100-250, backoff 200-400.
   */
  addJitter(base: number, minJitter: number, maxJitter: number): number {
    const lo = Math.min(minJitter, maxJitter);
    const hi = Math.max(minJitter, maxJitter);
    const jitter = Math.floor(Math.random() * (hi - lo + 1)) + lo;
    return base + jitter;
  }

  /**
   * Compute delay for step. Step is zero-based index of request in current batch.
   * - isBackoff true  → progressive backoff: backoffMs * 2^(consecutive-1) capped to maxBackoffMs + jitter 200-400
   * - warmup phase (step < warmupSteps) → warmupMs + jitter 200-400
   * - steady phase → steadyMs + jitter 100-250
   */
  getDelay(step: number, isBackoff = false): number {
    if (isBackoff) {
      const n = Math.max(1, this.consecutiveThrottles || 1);
      // progressive doubling: 1→backoff, 2→2*backoff, 3→4*backoff ... cap 8000
      const raw = this.backoffMs * Math.pow(2, n - 1);
      const capped = Math.min(raw, this.maxBackoffMs);
      return this.addJitter(capped, 200, 400);
    }
    const s = typeof step === 'number' && step >= 0 ? Math.floor(step) : 0;
    if (s < this.warmupSteps) {
      return this.addJitter(this.warmupMs, 200, 400);
    }
    return this.addJitter(this.steadyMs, 100, 250);
  }

  /**
   * Sleep for computed delay.
   * @param step zero-based batch index
   * @param opts.isBackoff whether this is a backoff retry (uses progressive delay)
   */
  async throttle(step: number, opts?: { isBackoff?: boolean }): Promise<void> {
    const isBackoff = !!opts?.isBackoff;
    // Step 0 often is first request — still throttle with warmup base unless caller wants to skip.
    // For step 0 without backoff we still wait warmup + jitter to avoid burst; caller can pass step 0 and decide to skip by not calling.
    // ElectronProvider always waits 1200+ jitter between requests (i>0). We mimic: if step===0 and !isBackoff, wait minimal? Keep warmup for step 0 to match spec "warmup 1200ms + jitter".
    // But to preserve inter-request gap semantics (no delay before first), callers typically call throttle only when i>0. Here we just sleep for computed delay regardless — caller controls when to call.
    const delayMs = this.getDelay(step, isBackoff);
    if (delayMs > 0) await sleep(delayMs);
  }

  /**
   * Record HTTP result to influence backoff state.
   * - 403/429/503 (and 429-family) → increment consecutiveThrottles
   * - 2xx → reset to 0
   * - other 4xx like 401 (needs_login) also counts as throttle? No, we treat only 403/429/503 as throttle per spec.
   */
  recordResult(status: number): void {
    const s = typeof status === 'number' ? status : 0;
    if (s === 403 || s === 429 || s === 503) {
      this.consecutiveThrottles = Math.min(this.consecutiveThrottles + 1, 10);
    } else if (s >= 200 && s < 400) {
      // success or redirect — resets throttle chain
      this.consecutiveThrottles = 0;
    } else if (s === 401 || s === 404) {
      // auth / not found — not a throttle signal, but don't increment either; reset consecutive to avoid false backoff
      this.consecutiveThrottles = 0;
    } else {
      // other errors (5xx etc) — don't treat as throttle unless caller explicitly passes 503
      // keep as is or mildly increment? Keep 0 for safety.
      // If custom CF detection without status, caller passes 403 manually.
    }
  }

  /** Reset consecutive counter (manual). */
  reset(): void {
    this.consecutiveThrottles = 0;
  }

  /** Snapshot for persistence (e.g., store.ts throttleState). */
  getState(): ThrottleState {
    return {
      mode: this.mode,
      consecutiveThrottles: this.consecutiveThrottles,
      warmupMs: this.warmupMs,
      steadyMs: this.steadyMs,
      backoffMs: this.backoffMs,
      maxBackoffMs: this.maxBackoffMs,
      warmupSteps: this.warmupSteps,
    };
  }

  /** Restore from snapshot. */
  setState(state: Partial<ThrottleState> | null | undefined): void {
    if (!state) return;
    if (typeof state.consecutiveThrottles === 'number' && state.consecutiveThrottles >= 0) {
      this.consecutiveThrottles = Math.floor(state.consecutiveThrottles);
    }
    // mode and timings are immutable after construction; ignore if mismatch but allow override via private assign for restore
    // We keep constructor values, but if state has different mode we keep current — persistence only restores counter.
  }

  /** Alias for getState for backwards compat. */
  toJSON(): ThrottleState {
    return this.getState();
  }
}

/** Alias exported per spec — AdaptiveThrottler is same as Throttler */
export const AdaptiveThrottler = Throttler;

/** Factory helper */
export function createThrottler(opts?: ThrottlerOptions): Throttler {
  return new Throttler(opts);
}

/** Backwards compat for old ThrottleOptions shape */
export type ThrottleOptions = ThrottlerOptions;

export default Throttler;
