/**
 * mobileBridge — inject provider bền vững vào `window.quizletApi` TRƯỚC khi
 * `packages/ui/src/api.ts` được evaluate.
 *
 * `api.ts` tạo singleton `const api = getDataProvider()` ngay lúc import, nên
 * `apps/mobile/src/main.tsx` phải import module này trước `App`. ES module
 * evaluate theo thứ tự import (depth-first, source order), vì vậy assignment
 * dưới đây hoàn tất trước khi UI đọc provider.
 *
 * Luôn inject trong shell mobile (native Android/iOS và web dev của mobile):
 * - Native: Capacitor Preferences + localStorage.
 * - Web dev: Capacitor Preferences web fallback ghi localStorage, đủ để test reload.
 * `apps/mobile` không được dùng bởi WebView2/desktop nên không ảnh hưởng desktop.
 */
import type { DataProvider } from '@zerotohero/shared'
import { createMobileProvider } from './mobileProvider'
import { AndroidScraper, isAndroid } from './androidScraper'
import { setMobileScraper } from './mobileScraper'

if (isAndroid()) setMobileScraper(new AndroidScraper())

const mobileDataProvider: DataProvider = createMobileProvider()

if (typeof window !== 'undefined') {
  const target = window as Window & { quizletApi?: DataProvider }
  // Không ghi đè provider nếu host native khác đã inject sẵn.
  if (!target.quizletApi) target.quizletApi = mobileDataProvider
}

export { mobileDataProvider }
