import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { getQuizletUserDataDir } from '@zerotohero/shared'

export interface StandaloneSessionData {
  loggedIn: boolean
  checkedAt: string
  user?: {
    name?: string
    username?: string
    avatarUrl?: string
    email?: string
    userId?: string
  }
  cookies: Array<{
    name: string
    value: string
    domain: string
    path: string
    expires: number
    httpOnly: boolean
    secure: boolean
    sameSite: 'Strict' | 'Lax' | 'None'
  }>
  storage?: Record<string, string>
}

// SINGLE PROFILE RULE: dùng chung 1 profile với Electron app
// Electron: app.setPath('userData', getQuizletUserDataDir(app)) -> %APPDATA%/@quizlet/desktop (dynamic per-machine)
// → mọi login (app modal, Playwright, test-sync) dùng chung thư mục này để không phải login lại
// Dynamic: uses @zerotohero/shared getQuizletUserDataDir() so path works on any Windows username.

function getCanonicalUserDataDir(): string {
  try {
    const v = getQuizletUserDataDir()
    if (v && typeof v === 'string') return v
  } catch {}
  // Fallback if helper throws (e.g., electron not available in plain Node via tsx) — same as shared/paths and scripts/test-sync.ts:59
  try {
    if (process.env.APPDATA) return path.join(process.env.APPDATA, '@quizlet', 'desktop')
  } catch {}
  return path.join(os.homedir(), 'AppData', 'Roaming', '@quizlet', 'desktop')
}

// Keep deprecated constant for backwards compat (dynamic, not hardcoded) — lazy via function
export const CANONICAL_USER_DATA: string = getCanonicalUserDataDir()

export function getDefaultUserDataDir(): string {
  return getCanonicalUserDataDir()
}

export function getDefaultSessionFilePath(): string {
  return path.join(getCanonicalUserDataDir(), 'session.json')
}

/**
 * Đọc session đã lưu từ file JSON
 */
export function loadSavedSession(filePath = getDefaultSessionFilePath()): StandaloneSessionData | null {
  try {
    if (!fs.existsSync(filePath)) return null
    const content = fs.readFileSync(filePath, 'utf-8')
    return JSON.parse(content) as StandaloneSessionData
  } catch {
    return null
  }
}

/**
 * Lưu session vào file JSON
 */
export function saveSession(data: StandaloneSessionData, filePath = getDefaultSessionFilePath()): boolean {
  try {
    const dir = path.dirname(filePath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8')
    return true
  } catch (e) {
    console.error('[SessionStore] Không thể lưu session:', e)
    return false
  }
}

/**
 * Xóa session đã lưu
 */
export function clearSavedSession(filePath = getDefaultSessionFilePath()): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  } catch {}
}
