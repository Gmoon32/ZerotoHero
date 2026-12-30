declare module '@zerotohero/shared' {
  export function getQuizletUserDataDir(): string
  export function getQuizletUserDataDirSync(): string
  export function getRealChromeUserDataDir(): string
  export const CHROME_VERSION: string
  export const CHROME_MAJOR_VERSION: string
  export const CHROME_UA: string
  export const CHROME_SEC_CH_UA: string
  export const CHROME_SEC_CH_UA_FULL_VERSION: string
  export const CHROME_SEC_CH_UA_FULL_VERSION_LIST: string
  export const CHROME_SEC_CH_UA_MOBILE: string
  export const CHROME_SEC_CH_UA_PLATFORM: string
  export const CHROME_SEC_CH_UA_ARCH: string
  export const CHROME_SEC_CH_UA_BITNESS: string
  export const CHROME_SEC_CH_UA_PLATFORM_VERSION: string
  export const CHROME_SEC_CH_UA_MODEL: string
  export const CHROME_ACCEPT_LANGUAGE: string
  export const CHROME_BRANDS: unknown
  export const CHROME_FULL_VERSION_LIST: unknown
  export const CHROME_PLATFORM: string
  export const CHROME_ARCH: string
  export const CHROME_BITNESS: string
  export const CHROME_MODEL: string
  export const CHROME_MOBILE: boolean
  export const CHROME_HIGH_ENTROPY: unknown
  export type ChromeBrand = unknown
}
