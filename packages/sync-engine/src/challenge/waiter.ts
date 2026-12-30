/** Hand the tab to the user, then passively verify clearance before resuming. */
import type { Page, BrowserContext } from 'playwright'
import { detectChallengeType, waitForCaptchaSolved, type PageLike, type ChallengeType } from './detector.js'
import { requestManualCaptchaConfirm, createIpcMessage, sendIpcMessage } from '../ipc/protocol.js'
import { isHeadlessPage } from '../browser/visibility.js'
export interface WaiterProgress { elapsedMs: number; remainingMs: number; challengePresent: boolean; challengeType: ChallengeType; url: string; isTokenUrl: boolean }
export interface WaiterOptions {
  timeoutMs?: number
  pollMs?: number
  onProgress?: (state: WaiterProgress | string) => void
  context?: BrowserContext | { cookies(): Promise<Array<{ name: string; value: string }>> }
}
export async function waitForChallengeReady(page: PageLike | Page, _timeoutMs = 15000): Promise<{ ready: boolean; reason: string }> {
  return { ready: (await detectChallengeType(page)) !== 'none', reason: 'manual_verification' }
}
export async function waitForChallengeSolved(page: PageLike | Page, opts: WaiterOptions = {}): Promise<boolean> {
  const type = await detectChallengeType(page)
  if (type === 'none') return true
  if (isHeadlessPage(page as Page)) {
    throw Object.assign(new Error('Cần mở trình duyệt để bạn xác minh Quizlet.'), { code: 'HEADLESS_CHALLENGE' })
  }
  const timeoutMs = opts.timeoutMs ?? 120_000
  const deadline = Date.now() + timeoutMs
  await (page as Page).bringToFront?.().catch(() => {})
  // Parent acknowledgement means popup shown, NOT that CAPTCHA was solved.
  const confirmed = await requestManualCaptchaConfirm(page.url(), `manual:${type}`, { timeoutMs, challengeType: type })
  if (!confirmed) throw Object.assign(new Error('Manual verification cancelled'), { code: 'CANCELLED' })
  if (!(await waitForCaptchaSolved(page, Math.max(0, deadline - Date.now()), opts.pollMs ?? 1000))) {
    throw Object.assign(new Error('Manual verification timeout'), { code: 'CAPTCHA_GATE_TIMEOUT' })
  }
  sendIpcMessage(createIpcMessage('challenge-solved', { url: page.url(), type: 'solved' }))
  return true
}
export const waitForChallengeResolve = waitForChallengeSolved
