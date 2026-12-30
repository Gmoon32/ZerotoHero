/**
 * @zerotohero/sync-engine — browser/human
 * Lightweight human-like warmup to reduce CF Turnstile behavioral flag.
 * Fast: small random delays, jitter mouse, scroll, hover; all try/catch non-throwing.
 * Keeps fetch via page.evaluate fast — only adds mouse/wheel/scroll before evaluate.
 */

// Browser globals for page.evaluate callbacks (lib ES2022 has no dom)
declare const window: any;
declare const document: any;
declare const WheelEvent: any;
declare const MouseEvent: any;
type HTMLElement = any;

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Random delay helper: humanDelay(400,900) etc. Non-throwing. */
export function humanDelay(min = 300, max = 900): Promise<void> {
  try {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const ms = Math.floor(Math.random() * (hi - lo + 1)) + lo;
    return new Promise((r) => setTimeout(r, ms));
  } catch {
    return Promise.resolve();
  }
}

/** Lightweight scroll: window.scrollBy + mouse.wheel with jitter. Never throws. */
export async function humanScroll(page: unknown): Promise<void> {
  try {
    const p = page as {
      evaluate?: (fn: () => unknown) => Promise<unknown>;
      mouse?: { wheel: (dx: number, dy: number) => Promise<void> };
    };
    try {
      await p.evaluate?.(() => {
        try {
          window.scrollBy(0, 80 + Math.random() * 400);
        } catch {}
      }).catch(() => {});
    } catch {}
    try {
      const dy = 80 + Math.random() * 400;
      await p.mouse?.wheel(0, dy).catch(() => {});
    } catch {}
  } catch {}
}

const _warmupMap = new WeakMap<object, number>()
let _lastWarmupAt = 0
/** Returns true if warmup was recently done (<2s) — caller may skip duplicate */
export function shouldSkipWarmup(page: unknown): boolean {
  try {
    const now = Date.now()
    if (page && typeof page === 'object') {
      const last = _warmupMap.get(page as object) ?? _lastWarmupAt
      if (now - last < 2000) return true
    } else {
      if (now - _lastWarmupAt < 2000) return true
    }
  } catch {}
  return false
}
function markWarmup(page: unknown): void {
  try {
    const now = Date.now()
    if (page && typeof page === 'object') _warmupMap.set(page as object, now)
    _lastWarmupAt = now
  } catch {}
}

/**
 * Human warmup: random delay 300-900, mouse move Bezier/steps jitter, wheel/scrollBy,
 * dispatch mousemove/wheel, hover nearby element, delay 150-400 after.
 * Never throws — fetch still runs if warmup fails.
 * Perf: skip if warmup was done <2s ago (dedup init + sets duplicate) — saves ~0.8s per skip.
 */
export async function humanWarmup(page: unknown): Promise<void> {
  try {
    if (shouldSkipWarmup(page)) {
      try { console.log('[human] warmup skip (recent <2s)') } catch {}
      return
    }
    // eslint-disable-next-line no-console
    console.log('[human] warmup ...');
    try {
      await humanDelay(300, 900);
    } catch {}

    try {
      const p = page as {
        mouse?: {
          move: (x: number, y: number, opts?: { steps?: number }) => Promise<void>;
          wheel: (dx: number, dy: number) => Promise<void>;
        };
        evaluate?: (fn: () => unknown) => Promise<unknown>;
        hover?: (selector: string, opts?: unknown) => Promise<void>;
        locator?: (selector: string) => { hover: (opts?: unknown) => Promise<void> };
        $?: (selector: string) => Promise<unknown>;
      };

      if (p?.mouse?.move) {
        const steps = randInt(12, 24);
        const baseX = randInt(350, 750);
        const baseY = randInt(220, 480);
        const jitter = () => Math.random() * 4 - 2; // +-2px
        const x = baseX + jitter();
        const y = baseY + jitter();
        try {
          await p.mouse.move(x, y, { steps }).catch(() => {});
        } catch {}
        // micro jitter second move
        try {
          const x2 = x + (Math.random() * 6 - 3);
          const y2 = y + (Math.random() * 6 - 3);
          await p.mouse.move(x2, y2, { steps: randInt(5, 9) }).catch(() => {});
        } catch {}
        // wheel 0-400
        try {
          const wheelDy = randInt(0, 400);
          if (p.mouse.wheel) await p.mouse.wheel(0, wheelDy).catch(() => {});
        } catch {}
        // scrollBy + dispatchEvent mousemove/wheel via evaluate
        try {
          await p.evaluate?.(() => {
            try {
              window.scrollBy(0, 80 + Math.random() * 400);
              window.dispatchEvent(new WheelEvent('wheel', { deltaY: 80 + Math.random() * 200, bubbles: true }));
              window.dispatchEvent(new MouseEvent('mousemove', { clientX: 400 + Math.random() * 200, clientY: 300 + Math.random() * 150, bubbles: true }));
            } catch {}
          }).catch(() => {});
        } catch {}
        // hover nearby element: [aria-label="Jump back in"] or .TermText etc
        try {
          let hovered = false;
          if (p.locator) {
            const candidates = ['[aria-label="Jump back in"]', '.TermText', '[data-testid]', '.SetPageTerm'];
            for (const sel of candidates) {
              try {
                const loc = p.locator(sel);
                // locator hover with short timeout — try/catch per selector
                await loc.hover({ timeout: 700 } as unknown).catch(() => {
                  throw new Error('no');
                });
                hovered = true;
                break;
              } catch {}
            }
          }
          if (!hovered && p.hover) {
            const sels = ['[aria-label="Jump back in"]', '.TermText', '.SetPageTerm', 'a[href]'];
            for (const sel of sels) {
              try {
                await p.hover(sel, { timeout: 600 } as unknown).catch(() => {
                  throw new Error('no');
                });
                hovered = true;
                break;
              } catch {}
            }
          }
          if (!hovered && p.evaluate) {
            await p.evaluate(() => {
              try {
                const el =
                  document.querySelector('[aria-label="Jump back in"]') ||
                  document.querySelector('.TermText') ||
                  document.querySelector('[data-testid]') ||
                  document.querySelector('.SetPageTerm') ||
                  document.querySelector('a[href]');
                if (el) {
                  el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                  el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
                }
              } catch {}
            }).catch(() => {});
          }
        } catch {}
      } else if ((page as { evaluate?: (fn: () => unknown) => Promise<unknown> }).evaluate) {
        // fallback without mouse: just scroll + dispatch
        try {
          await (page as { evaluate: (fn: () => unknown) => Promise<unknown> }).evaluate(() => {
            try {
              window.scrollBy(0, 80 + Math.random() * 400);
              window.dispatchEvent(new WheelEvent('wheel', { deltaY: 80 + Math.random() * 200, bubbles: true }));
              window.dispatchEvent(new MouseEvent('mousemove', { clientX: 400 + Math.random() * 200, clientY: 300 + Math.random() * 150, bubbles: true }));
            } catch {}
          }).catch(() => {});
        } catch {}
      }
    } catch {}

    try {
      await humanDelay(150, 400);
    } catch {}
    try { markWarmup(page) } catch {}
  } catch {}
}
