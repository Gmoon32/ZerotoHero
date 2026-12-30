import type { BrowserContext, Page } from "playwright";
const hiddenContexts = new WeakSet<BrowserContext>();
export function markHeadlessContext(context: BrowserContext): void {
  hiddenContexts.add(context);
}
export function isHeadlessPage(page: Page): boolean {
  return (
    typeof page.context === "function" && hiddenContexts.has(page.context())
  );
}
