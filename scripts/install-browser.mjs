import * as path from 'node:path'
import * as fs from 'node:fs'
import * as os from 'node:os'
import { execSync } from 'node:child_process'

const projectRoot = process.cwd()
const browsersDir = path.resolve(projectRoot, '.browsers')
const appChromeDir = path.resolve(browsersDir, 'chrome')

console.log('====================================================')
console.log('📦 THIẾT LẬP GOOGLE CHROME NỘI BỘ CHO ỨNG DỤNG')
console.log(`📁 Thư mục lưu trữ trình duyệt: ${appChromeDir}`)
console.log('====================================================')

if (!fs.existsSync(browsersDir)) {
  fs.mkdirSync(browsersDir, { recursive: true })
}

// 1. Kiểm tra xem Google Chrome chính thức nội bộ đã có chưa
const localAppChrome = path.join(appChromeDir, 'chrome.exe')
if (fs.existsSync(localAppChrome)) {
  console.log(`✅ Google Chrome chính thức của app đã sẵn sàng tại:\n   ${localAppChrome}`)
  process.exit(0)
}

// 2. Tự động đồng bộ từ Google Chrome chính thức trên Windows nếu có
const officialPaths = [
  'C:\\Program Files\\Google\\Chrome\\Application',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application',
  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application'),
]

let foundSource = null
for (const src of officialPaths) {
  if (fs.existsSync(path.join(src, 'chrome.exe'))) {
    foundSource = src
    break
  }
}

if (foundSource) {
  console.log(`⏳ Đang thiết lập Google Chrome chính thức từ "${foundSource}" vào app...`)
  try {
    fs.mkdirSync(appChromeDir, { recursive: true })
    fs.cpSync(foundSource, appChromeDir, { recursive: true })
    console.log('✅ Đã thiết lập Google Chrome chính thức!')
    process.exit(0)
  } catch (err) {
    console.log('⚠️ Lỗi copy Chrome:', err.message)
  }
}

// 3. Fallback: tải Chromium qua Playwright
console.log('⏳ Đang tải Chromium về thư mục .browsers của ứng dụng...')
try {
  execSync('pnpm exec playwright install chromium', {
    stdio: 'inherit',
    env: {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH: browsersDir,
    },
  })
  console.log('✅ Tải Chromium hoàn tất!')
} catch (err) {
  console.error('⚠️ Không thể tự động tải Chromium qua npx playwright:', err.message)
}
