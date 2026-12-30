/**
 * Single source of truth for Chrome 136 stealth constants.
 * D1: CHROME_VERSION, CHROME_UA, CHROME_SEC_CH_UA, full version list.
 * Used by main.ts, electronProvider.ts, and stealthPreload.ts via @zerotohero/shared.
 * 136.0.7103.92 — Chrome stable May 2026 (parity across headers.ts + stealthPreload.ts + manager.ts userAgent).
 * Keep single source: UA, Sec-CH-UA, brand versions, and --user-agent arg all derived from CHROME_VERSION.
 */

export const CHROME_VERSION = '136.0.7103.92'
export const CHROME_MAJOR_VERSION = '136'

export const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VERSION} Safari/537.36`

export const CHROME_SEC_CH_UA = '"Not(A:Brand";v="99", "Google Chrome";v="136", "Chromium";v="136"'

export const CHROME_SEC_CH_UA_FULL_VERSION = CHROME_VERSION

export const CHROME_SEC_CH_UA_FULL_VERSION_LIST =
  '"Not(A:Brand";v="99.0.0.0", "Google Chrome";v="136.0.7103.92", "Chromium";v="136.0.7103.92"'

export const CHROME_SEC_CH_UA_MOBILE = '?0'
export const CHROME_SEC_CH_UA_PLATFORM = '"Windows"'
export const CHROME_SEC_CH_UA_ARCH = '"x86"'
export const CHROME_SEC_CH_UA_BITNESS = '"64"'
export const CHROME_SEC_CH_UA_PLATFORM_VERSION = '"15.0.0"'
export const CHROME_SEC_CH_UA_MODEL = '""'

export const CHROME_ACCEPT_LANGUAGE = 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'

export interface ChromeBrand {
  brand: string
  version: string
}

export const CHROME_BRANDS: ChromeBrand[] = [
  { brand: 'Not(A:Brand', version: '99' },
  { brand: 'Google Chrome', version: '136' },
  { brand: 'Chromium', version: '136' },
]

export const CHROME_FULL_VERSION_LIST: ChromeBrand[] = [
  { brand: 'Not(A:Brand', version: '99.0.0.0' },
  { brand: 'Google Chrome', version: '136.0.7103.92' },
  { brand: 'Chromium', version: '136.0.7103.92' },
]

export const CHROME_PLATFORM = 'Windows'
export const CHROME_ARCH = 'x86'
export const CHROME_BITNESS = '64'
export const CHROME_MODEL = ''
export const CHROME_MOBILE = false

/** High entropy values map for navigator.userAgentData.getHighEntropyValues */
export const CHROME_HIGH_ENTROPY = {
  architecture: 'x86',
  bitness: '64',
  brands: CHROME_BRANDS,
  fullVersionList: CHROME_FULL_VERSION_LIST,
  mobile: false,
  model: '',
  platform: 'Windows',
  platformVersion: '15.0.0',
  uaFullVersion: CHROME_VERSION,
} as const
