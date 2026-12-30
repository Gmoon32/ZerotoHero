/**
 * @zerotohero/sync-engine — challenge/redirect
 * STRIPPED: clean mode — no browser intervention, no auto reload loops
 * Previous handled Cloudflare token redirect (__cf_chl_tk) with framenavigated/response listeners, cf_clearance checks, interstitial reload guards, safeWaitForNavigation polling, etc.
 * Chrome clean: no auto reload, no CF self location.replace swallowing, no IsolateOrigins handling needed.
 * Keep only simple URL helpers (isTokenRedirectUrl, isChallengePlatformUrl) for lane 2 popup trigger. Remove auto loops.
 */

declare const document: any;
declare const window: any;
declare const location: any;
declare const MouseEvent: any;
declare const getComputedStyle: any;

import type { Page, BrowserContext } from 'playwright';
import type { PageLike } from './detector.js';
import { detectChallengeType } from './detector.js';
import { requestManualCaptchaConfirm } from '../ipc/protocol.js';
import { waitForClearanceGate } from '../browser/manager.js';

function safeGetUrl(page: PageLike | Page): string {
  try {
    const fn = (page as unknown as PageLike).url;
    if (typeof fn === 'function') return (fn as unknown as () => string).call(page) ?? '';
  } catch {}
  return '';
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Detect Cloudflare token redirect URL — kept simple, pure string check (not stealth)
 * Matches __cf_chl_tk variants. Lightweight, no browser intervention.
 */
export function isTokenRedirectUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const low = url.toLowerCase();
  if (low.includes('__cf_chl_rt_tk')) return true;
  if (low.includes('cf_chl_rt_tk')) return true;
  if (low.includes('__cf_chl_tk')) return true;
  if (low.includes('__cf_chl_f_tk')) return true;
  if (low.includes('_cf_chl_tk')) return true;
  if (low.includes('__cf_chl')) return true;
  if (low.includes('cf_chl_tk')) return true;
  if (low.includes('cf_chl') && low.includes('_tk')) return true;
  try {
    const u = new URL(url);
    const s = u.search.toLowerCase();
    if (s.includes('cf_chl_tk')) return true;
    if (s.includes('cf_chl')) return true;
    for (const k of u.searchParams.keys()) {
      if (k.toLowerCase().includes('cf_chl')) return true;
    }
  } catch {}
  return false;
}

/**
 * Whether URL is a Cloudflare challenge platform interstitial
 */
export function isChallengePlatformUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const low = url.toLowerCase();
  return low.includes('/cdn-cgi/challenge-platform') || low.includes('/cdn-cgi/challenge') || low.includes('/__cf_chl/');
}

// STRIPPED: was hasCfClearance, safeTitle, hasQuizletContent, safeGetContent, getBodyLow, hasWidgetDOM, isInterstitialReloaded, setInterstitialReloaded, maybeReloadInterstitialGuarded — all removed (were auto loops swallowing widget)

/**
 * Race-free wait for navigation — polls framenavigated + url predicate, not a 300ms no-op.
 * Previous STRIPPED version was 300ms delay → token __cf_chl_rt_tk stays single-use, caller fetches it again → loop.
 * Now restores proper wait: listens to framenavigated, polls predicate (url without token by default), at least 5000ms.
 */
export async function safeWaitForNavigation(
  page: PageLike | Page,
  opts: { timeoutMs?: number; predicate?: (url: string) => boolean } = {},
): Promise<boolean> {
  const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 5_000;
  const predicate = opts.predicate ?? ((url: string) => !isTokenRedirectUrl(url) && !isChallengePlatformUrl(url));
  const started = Date.now();
  // Fast-path: if predicate already passes, return immediately (no wait)
  try {
    const cur = safeGetUrl(page);
    if (predicate(cur)) {
      // still give a tiny settle for hydration after clearance, but don't block 5s
      return true;
    }
  } catch {}

  // Try framenavigated listener + polling race
  return await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      try { (page as unknown as { off?: (e: string, h: (...a: unknown[]) => void) => void }).off?.('framenavigated', onFrame as never); } catch {}
      try { clearInterval(iv); } catch {}
      try { clearTimeout(tmr); } catch {}
      resolve(ok);
    };
    const onFrame = (): void => {
      try {
        const url = safeGetUrl(page);
        if (predicate(url)) finish(true);
      } catch {}
    };
    try { (page as unknown as { on?: (e: string, h: (...a: unknown[]) => void) => void }).on?.('framenavigated', onFrame as never); } catch {}
    const iv = setInterval(() => {
      try {
        const url = safeGetUrl(page);
        if (predicate(url)) {
          finish(true);
        } else if (Date.now() - started >= timeoutMs) {
          try {
            const finalUrl = safeGetUrl(page);
            finish(predicate(finalUrl));
          } catch { finish(false); }
        }
      } catch {
        if (Date.now() - started >= timeoutMs) finish(false);
      }
    }, 500);
    const tmr = setTimeout(() => {
      try {
        const url = safeGetUrl(page);
        finish(predicate(url));
      } catch { finish(false); }
    }, timeoutMs);
  });
}

/**
 * Wait for token redirect to settle — polls until url no longer contains __cf_chl token / challenge platform.
 * Uses safeWaitForNavigation with proper predicate and at least 5s wait, not 200ms no-op.
 */
export async function waitForRedirect(
  page: PageLike | Page,
  timeoutMs = 10_000,
): Promise<boolean> {
  const ok = await safeWaitForNavigation(page, {
    timeoutMs,
    predicate: (url: string) => !isTokenRedirectUrl(url) && !isChallengePlatformUrl(url),
  });
  // small settle after navigation to let cf_clearance cookie propagate
  await delay(400).catch(() => {});
  return ok;
}

/**
 * Handle redirect after challenge — LANE2 manual popup (no auto reload).
 * If Cloudflare challenge detected, pause and request manual confirm via IPC popup.
 * After user clicks Xác nhận, close popup and allow fetch to continue (reload handled by caller if needed).
 * If user cancels, throw to abort sync.
 */
export async function handleRedirect(
  page: PageLike | Page,
  _context?: BrowserContext | { cookies(): Promise<Array<{ name: string; value: string }>> },
): Promise<void> {
  // LANE2: if no challenge, no-op (clean)
  let shouldAsk = false;
  let detectedType: string = 'none';
  try {
    detectedType = await detectChallengeType(page as PageLike).catch(() => 'none') as string;
    if (detectedType !== 'none') shouldAsk = true;
    else {
      const url = safeGetUrl(page);
      if (isChallengePlatformUrl(url) || isTokenRedirectUrl(url)) shouldAsk = true;
    }
  } catch { shouldAsk = false; }
  if (!shouldAsk) return;
  const url = safeGetUrl(page);
  console.warn(`[redirect] challenge detected type=${detectedType} url=${url.slice(0, 120)} — requesting manual captcha confirm`);
  let confirmed = false;
  try {
    confirmed = await requestManualCaptchaConfirm(url, `redirect:${detectedType}`, { timeoutMs: 300_000, challengeType: detectedType });
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    console.warn(`[redirect] manualCaptcha failed: ${msg}`);
    throw e;
  }
  if (!confirmed) throw new Error('[redirect] manualCaptcha cancelled by user');
  // After confirm must wait for clearance gate (cf_clearance cookie, no token, quizlet content) — token is single-use, must verify before caller fetches __cf_chl_rt_tk URL again
  const gateOk = await waitForClearanceGate(page as unknown as Page, _context as unknown as { cookies: () => Promise<Array<{ name: string; value: string; domain?: string }>> }, 45_000).catch(() => false);
  if (!gateOk) {
    console.warn('[redirect] clearance gate TIMEOUT after manual confirm — cf_clearance missing or interstitial still present');
    throw new Error('[redirect] clearance gate timeout after manual solve — cf_clearance missing or challenge still present (single-use token not cleared)');
  }
  return;
}

/**
 * Orchestrates waiter -> redirect handler — LANE2 manual popup.
 * If Cloudflare challenge detected, pause and request manual confirm. Blocks until user clicks Xác nhận on popup.
 * Chrome clean: no auto reload/loops. After confirm, allow fetch to continue; if cancelled, return false to abort.
 */
export async function handleChallengeWithRedirect(
  page: PageLike | Page,
  _context?: BrowserContext | { cookies(): Promise<Array<{ name: string; value: string }>> },
  _waiterTimeoutMs = 120_000,
): Promise<boolean> {
  let finalType: string = 'none';
  try {
    finalType = (await detectChallengeType(page as PageLike).catch(() => 'none')) as string;
  } catch { finalType = 'none'; }
  if (finalType === 'none') {
    // also check token/platform url edge
    try {
      const url = safeGetUrl(page);
      if (isChallengePlatformUrl(url) || isTokenRedirectUrl(url)) finalType = 'cloudflare';
    } catch {}
  }
  if (finalType !== 'none') {
    const url = safeGetUrl(page);
    console.warn(`[challenge-with-redirect] detected ${finalType} url=${url.slice(0, 120)} — requesting manual captcha confirm (timeout ${_waiterTimeoutMs}ms)`);
    try {
      const confirmed = await requestManualCaptchaConfirm(url, `challenge:${finalType}`, {
        timeoutMs: _waiterTimeoutMs,
        challengeType: finalType,
      });
      if (!confirmed) {
        console.warn(`[challenge-with-redirect] user cancelled captcha for ${url.slice(0, 80)}`);
        return false;
      }
      // After confirm wait for clearance gate — token is single-use, must verify cf_clearance + quizlet content before returning
      const gateOk = await waitForClearanceGate(page as unknown as Page, _context as unknown as { cookies: () => Promise<Array<{ name: string; value: string; domain?: string }>> }, 45_000).catch(() => false);
      if (!gateOk) {
        console.warn('[challenge-with-redirect] clearance gate TIMEOUT after manual confirm — cf_clearance missing or interstitial still present');
        throw new Error('[challenge-with-redirect] clearance gate timeout after manual solve — cf_clearance missing or challenge still present (single-use token not cleared)');
      }
      return true;
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      if (/clearance gate/i.test(msg)) throw e;
      console.warn(`[challenge-with-redirect] manualCaptcha error: ${msg}`);
      // timeout -> propagate as false so caller can handle as challenge timeout
      return false;
    }
  }
  return true;
}

// Backwards compat aliases
export const waitForTokenRedirect = waitForRedirect;
export const handleTokenRedirect = handleRedirect;
