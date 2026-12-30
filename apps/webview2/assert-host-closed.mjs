import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'

// Check before touching any staged resource: a running host may still need a
// lazy-loaded chunk from its original index. Replacing ui/ breaks that session.
export async function assertHostClosed(out) {
  if (process.platform !== 'win32') return
  const { stdout } = await promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference = 'Stop'; Get-CimInstance Win32_Process -Filter \"name='ZerotoHero.exe'\" | ForEach-Object { if (-not $_.ExecutablePath) { throw 'Cannot inspect running ZerotoHero path' }; if ($_.ExecutablePath -eq $env:ZTH_BUILD_HOST_PATH) { Write-Output 'running' } }",
    ],
    {
      windowsHide: true,
      env: {
        ...process.env,
        ZTH_BUILD_HOST_PATH: resolve(out, 'ZerotoHero.exe'),
      },
    },
  )
  if (stdout.trim()) {
    throw new Error(
      'ZerotoHero đang chạy từ thư mục build. Hãy đóng app trước khi build/cập nhật để giữ đầy đủ tài nguyên giao diện của phiên hiện tại.',
    )
  }
}
