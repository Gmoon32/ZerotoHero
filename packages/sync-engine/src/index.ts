/**
 * @zerotohero/sync-engine
 * Pure Node (zero Electron) sync engine.
 * Will run via Electron utilityProcess.fork with stdio fork semantics.
 */

export const VERSION = '0.1.0'

// browser
export * from './browser/manager.js'
export * from './browser/stealth.js'
export * from './browser/human.js'

// challenge
export * from './challenge/detector.js'
export * from './challenge/waiter.js'
export * from './challenge/redirect.js'

// fetcher
export * from './fetcher/sets.js'
export * from './fetcher/vocab.js'
// throttle re-export aliased to avoid ThrottleState collision with shared/store.ts
export { Throttler, AdaptiveThrottler, createThrottler } from './fetcher/throttle.js'
export type { ThrottleState as FetcherThrottleState, ThrottleMode, ThrottlerOptions, ThrottleOptions } from './fetcher/throttle.js'

// ipc
export * from './ipc/protocol.js'
export * from './ipc/worker.js'

// cli (re-export helpers for scripts/fetch-hoc-phan thin wrapper and manual testing)
export * from './cli.js'

// shared
export * from './shared/cookies.js'
export * from './shared/headers.js'
export * from './shared/store.js'
