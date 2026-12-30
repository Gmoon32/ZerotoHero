/**
 * Shared error helper — centralized toErrorMessage with stack logging.
 * Used across the native sidecar, providers and UI to avoid silent swallowing.
 */

export function toErrorMessage(err: unknown): string {
  try {
    if (err instanceof Error) {
      if (err.stack) {
        console.error('[error]', err.stack)
      } else {
        console.error('[error]', err)
      }
      return err.message || String(err)
    }
    // Non-Error objects with stack
    if (typeof err === 'object' && err !== null && 'stack' in (err as Record<string, unknown>)) {
      const stack = (err as { stack?: unknown }).stack
      if (typeof stack === 'string' && stack) {
        console.error('[error]', stack)
      } else {
        console.error('[error]', err)
      }
    } else {
      console.error('[error]', err)
    }
  } catch {
    // ignore logging errors
  }
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err === null || err === undefined) return String(err)
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof Error) {
    // DOMException or Error with name AbortError
    if (err.name === 'AbortError') return true
    if (err.message.includes('aborted') || err.message.includes('AbortError')) return true
  }
  if (typeof err === 'object' && err !== null && 'name' in err) {
    const name = (err as { name?: unknown }).name
    if (name === 'AbortError') return true
  }
  return false
}

export class AppError extends Error {
  public code?: string
  public status?: number
  constructor(message: string, code?: string, status?: number) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.status = status
    const maybeCapture = (Error as unknown as { captureStackTrace?: (target: object, ctor: unknown) => void }).captureStackTrace
    if (typeof maybeCapture === 'function') {
      maybeCapture(this, AppError)
    }
  }
}
