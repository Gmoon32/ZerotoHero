import type { DataProvider } from '@zerotohero/shared'

type Message = {
  id?: string
  result?: unknown
  error?: string
  code?: string
  event?: string
  data?: unknown
}
type WebView = {
  postMessage: (m: unknown) => void
  addEventListener: (
    name: string,
    handler: (e: { data: Message }) => void,
  ) => void
}
const native = (window as unknown as { chrome?: { webview?: WebView } }).chrome
  ?.webview
if (native) {
  const pending = new Map<
    string,
    {
      resolve: (v: unknown) => void
      reject: (e: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  const listeners = new Map<string, Set<(data: unknown) => void>>()
  native.addEventListener('message', ({ data: m }) => {
    if (m.event === 'nativeExit') {
      for (const p of pending.values()) {
        clearTimeout(p.timer)
        p.reject(new Error(String(m.data)))
      }
      pending.clear()
      return
    }
    if (m.event) {
      listeners.get(m.event)?.forEach((cb) => cb(m.data))
      return
    }
    if (!m.id) return
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    clearTimeout(p.timer)
    if (m.error) p.reject(Object.assign(new Error(m.error), { code: m.code }))
    else p.resolve(m.result)
  })
  window.quizletApi = new Proxy(
    {},
    {
      get: (_, key: string) => {
        if (key === 'then') return undefined
        if (key.startsWith('on'))
          return (cb: (data: unknown) => void) => {
            const set = listeners.get(key) || new Set()
            set.add(cb)
            listeners.set(key, set)
            return () => set.delete(cb)
          }
        if (key.startsWith('off'))
          return (cb: (data: unknown) => void) =>
            listeners.get('on' + key.slice(3))?.delete(cb)
        return (...args: unknown[]) =>
          new Promise((resolve, reject) => {
            const id = crypto.randomUUID()
            const timer = setTimeout(() => {
              pending.delete(id)
              reject(new Error('Không nhận được phản hồi từ ứng dụng'))
            }, 660_000)
            pending.set(id, { resolve, reject, timer })
            native.postMessage({ id, method: key, args })
          })
      },
    },
  ) as DataProvider
}
