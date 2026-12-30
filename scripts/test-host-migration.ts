import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import { getQuizletUserDataDir } from '../packages/shared/src/paths'
import {
  getOsType,
  isDesktop,
  isWebView2,
} from '../packages/shared/src/platform'
import { createSetStore } from '../packages/data/src/factory'
import { CapacitorSetStore } from '../packages/data/src/CapacitorSetStore'

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
const appdata = process.env.APPDATA,
  xdg = process.env.XDG_CONFIG_HOME
try {
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  process.env.APPDATA = path.join(os.tmpdir(), 'zth-migration-path-test')
  assert.equal(
    getQuizletUserDataDir(),
    path.join(process.env.APPDATA, '@quizlet', 'desktop'),
  )
  assert.equal(getOsType(), 'windows')
  assert.equal(isWebView2(), false)
  assert.equal(isDesktop(), false)
  const globals = globalThis as unknown as { window?: unknown }
  globals.window = { chrome: { webview: { postMessage: () => {} } } }
  assert.equal(isWebView2(), true)
  assert.equal(isDesktop(), true)
  delete globals.window
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' })
  process.env.XDG_CONFIG_HOME = path.join(os.tmpdir(), 'zth-xdg-test')
  assert.equal(
    getQuizletUserDataDir(),
    path.join(process.env.XDG_CONFIG_HOME, '@quizlet', 'desktop'),
  )
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  assert.equal(
    getQuizletUserDataDir(),
    path.join(
      os.homedir(),
      'Library',
      'Application Support',
      '@quizlet',
      'desktop',
    ),
  )
  assert(createSetStore() instanceof CapacitorSetStore)
  console.log(
    'Host migration: preserved Windows/Linux/macOS data paths, WebView2 detection and renderer store fallback PASS (no files written)',
  )
} finally {
  Object.defineProperty(process, 'platform', platform)
  if (appdata === undefined) delete process.env.APPDATA
  else process.env.APPDATA = appdata
  if (xdg === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = xdg
}
