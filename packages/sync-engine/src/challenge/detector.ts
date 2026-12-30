/** Passive detection: never clicks or reloads a challenge. */
import type { Page } from 'playwright'
declare const document: any
export type PageLike = { url(): string; title(): Promise<string>; content(): Promise<string>; evaluate?: any; isClosed?: () => boolean; [key: string]: unknown }
export type ChallengeType = 'cloudflare' | 'px_captcha' | 'datadome' | 'none'
export function _testOnly_isTokenUrl(url: string): boolean {
  return /[?&][^=&#]*cf_chl|\/cdn-cgi\/challenge|\/__cf_chl\//i.test(url)
}
export function _testOnly_bodyLowHasChallengeMarker(text: string): boolean {
  return /captcha challenge|security check|checking your browser|just a moment|attention required|one more step|verify (?:that )?you are human|verifying you are human|press (?:&|and) hold|nhấn và giữ|đang xác minh|chờ một chút/i.test(text)
}
export async function detectChallengeType(page: PageLike | Page): Promise<ChallengeType> {
  if (page.isClosed?.()) throw new Error('page closed')
  if (_testOnly_isTokenUrl(page.url())) return 'cloudflare'
  if (/captcha-delivery\.com/i.test(page.url())) return 'datadome'
  if (_testOnly_bodyLowHasChallengeMarker(await page.title())) return 'cloudflare'
  if (page.evaluate) return await page.evaluate(challengeSnapshot) as ChallengeType
  return _testOnly_bodyLowHasChallengeMarker(await page.content()) ? 'cloudflare' : 'none'
}
// Serializable browser-only detector, shared with the Android WebView adapter.
export function challengeSnapshot(): ChallengeType {
    const widgets = [
      '#px-captcha, #pressHold, iframe[src*="px-captcha"], iframe[src*="perimeterx"]',
      'iframe[src*="captcha-delivery.com"]',
      '#challenge-form, #cf-chl-widget, .cf-turnstile, iframe[src*="challenges.cloudflare.com"]',
    ].map(selector => Array.from(document.querySelectorAll(selector)).some((el: any) => {
      const box = el.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && el.getClientRects().length > 0
    }))
    if (widgets[0]) return 'px_captcha'
    if (widgets[1]) return 'datadome'
    if (widgets[2]) return 'cloudflare'
    const text = (document.body?.innerText ?? '').slice(0, 8000)
    if (/press (?:&|and) hold|nhấn và giữ/i.test(text)) return 'px_captcha'
    if (/just a moment|verify (?:that )?you are human|verifying you are human|đang xác minh|chờ một chút/i.test(text)) return 'cloudflare'
    return 'none'
}
export async function isCaptchaPage(page: PageLike | Page): Promise<boolean> { return (await detectChallengeType(page)) !== 'none' }
export const isChallengePresent = isCaptchaPage
export const isPageCaptcha = isCaptchaPage
export async function isCloudflarePresent(page: PageLike | Page): Promise<boolean> { return (await detectChallengeType(page)) === 'cloudflare' }
export async function isPxCaptchaPresent(page: PageLike | Page): Promise<boolean> { return (await detectChallengeType(page)) === 'px_captcha' }
export const isPxCaptchaPresentForPage = isPxCaptchaPresent
export async function isDataDomePresent(page: PageLike | Page): Promise<boolean> { return (await detectChallengeType(page)) === 'datadome' }
export async function hasQuizletContent(page: PageLike | Page): Promise<boolean> {
  const url = new URL(page.url())
  if (!(url.hostname === 'quizlet.com' || url.hostname.endsWith('.quizlet.com'))) return false
  if (page.evaluate) return !!(await page.evaluate(() => !!document.querySelector('.SiteHeader, [data-testid="site-header"], [aria-label="Jump back in"], .SetPageTerm, .SetPageTermsList-term, .SetPage, #SetPage, .TermText')))
  return /class="[^"]*(?:SiteHeader|SetPage)|aria-label="Jump back in"/.test(await page.content())
}
export async function waitForCaptchaSolved(page: PageLike | Page, timeoutMs = 120_000, pollMs = 1000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let stable = 0
  while (Date.now() < deadline) {
    if (page.isClosed?.()) throw new Error('page closed during manual verification')
    try {
      const ready = !(await isCaptchaPage(page)) && await hasQuizletContent(page)
      stable = ready ? stable + 1 : 0
      if (stable >= 2) return true
    } catch { stable = 0 }
    await new Promise(r => setTimeout(r, Math.min(Math.max(1, pollMs), Math.max(0, deadline - Date.now()))))
  }
  return false
}
