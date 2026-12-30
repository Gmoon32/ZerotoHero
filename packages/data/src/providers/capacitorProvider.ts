/**
 * Stub provider cho mobile scraping.
 * Hiện chưa implement — giữ interface ổn định để sau thay bằng Capacitor Browser/WebView.
 *
 * Tương lai: dùng @capacitor/browser hoặc WebView + POST message để scrape Quizlet
 * từ WebView, hoặc gọi edge function /api/scrape qua fetch.
 */

// Re-export types for convenience
export interface ScrapedTerm {
  term: string
  definition: string
}

export interface ScrapedSet {
  title: string
  terms: ScrapedTerm[]
}

/**
 * Provider trừu tượng cho việc scrape set từ Quizlet trên mobile.
 * Web/Electron dùng PlaywrightProvider, mobile sẽ dùng CapacitorProvider (WebView).
 */
export interface IScrapeProvider {
  scrapeQuizletSet(url: string): Promise<{ title: string; terms: { term: string; definition: string }[] }>
}

/**
 * Stub cho Capacitor — throw rõ ràng để caller biết cần WebView.
 * Cấu trúc sẵn để thay thế bằng Capacitor Browser/WebView sau:
 *
 * Ví dụ tương lai:
 * ```
 * import { Browser } from '@capacitor/browser';
 * // hoặc @capacitor-community/http, WebView plugin
 * async scrapeQuizletSet(url: string) {
 *   await Browser.open({ url });
 *   // inject JS via postMessage / evaluateJS, extract DOM, return {title, terms}
 * }
 * ```
 */
export class CapacitorProvider implements IScrapeProvider {
  /**
   * Chưa hỗ trợ trên mobile native.
   * Throw để caller fallback sang WebView+POST hoặc server-side scrape.
   */
  async scrapeQuizletSet(_url: string): Promise<{ title: string; terms: { term: string; definition: string }[] }> {
    throw new Error('Not implemented on mobile - use WebView+POST')
  }

  // --- Scaffolding cho implement tương lai (giữ comment để không break type) ---

  // private async openWebView(url: string): Promise<void> {
  //   // TODO: const { Browser } = await import('@capacitor/browser');
  //   // await Browser.open({ url, presentationStyle: 'popover' });
  // }

  // private async extractViaPostMessage<T>(channel: string): Promise<T> {
  //   // TODO: lắng nghe window message từ WebView injected JS
  //   throw new Error('Not implemented');
  // }
}
