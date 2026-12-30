/**
 * @zerotohero/sync-engine — browser/stealth
 * STRIPPED: was stealth, now clean — NO-OP
 * Previous version injected large IIFE to spoof navigator.webdriver, userAgentData, window.chrome, plugins, screen, permissions, cdc_ hide, etc.
 * Chrome clean mode: no browser intervention, rely on real Chrome fingerprint via channel:'chrome'.
 * All stealth logic removed to avoid Cloudflare flagging (banner --no-sandbox + white One more step persists when stealth active).
 * Keep file + exports for build compatibility, but functions are no-ops.
 * Lane 2 will handle manual popup; no auto Bezier stealth here.
 */

export interface StealthOptions {
  userAgent?: string
  includeShadowPatch?: boolean
  locale?: string
}

/**
 * STRIPPED: was building stealth IIFE string; now returns empty string (no-op).
 * Kept for API compatibility — callers expect string but will get empty.
 */
export function getStealthInitScript(_opts: StealthOptions = {}): string {
  // STRIPPED: was stealth init script generation, now clean
  return ''
}

/** Legacy alias — kept for backwards compat. */
export function getStealthScript(opts?: StealthOptions): string {
  return getStealthInitScript(opts)
}

/**
 * STRIPPED: was applyStealth that injected script via addInitScript + evaluate.
 * Now no-op: does nothing, returns immediately.
 */
export async function applyStealth(_page: unknown, _opts?: StealthOptions): Promise<void> {
  // STRIPPED: was stealth injection, now clean — no browser intervention
  return
}
