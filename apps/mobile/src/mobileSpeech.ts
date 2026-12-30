import { Capacitor, registerPlugin } from '@capacitor/core'

export interface SpeechStatus {
  supported: boolean
  available: boolean
  status: 'ready' | 'initializing' | 'missing_data' | 'not_supported' | 'no_engine' | 'error'
  defaultEngine?: string
  engines?: string[]
  message?: string
}

export interface SpeakOptions {
  lang?: string
  rate?: number
  pitch?: number
}

export type SpeechStatusListener = (status: SpeechStatus) => void

export interface TextToSpeechNativePlugin {
  getStatus(options?: { lang?: string }): Promise<SpeechStatus>
  speak(options: { text: string; lang?: string; rate?: number; pitch?: number }): Promise<{ completed: boolean; utteranceId?: string }>
  stop(): Promise<void>
}

export const NativeTextToSpeech = registerPlugin<TextToSpeechNativePlugin>('TextToSpeech')

export interface MobileSpeechAdapter {
  isNative: boolean
  isAvailable(): boolean
  getCachedStatus(): SpeechStatus
  getStatus(lang?: string): Promise<SpeechStatus>
  speak(text: string, options?: SpeakOptions): Promise<void>
  stop(): Promise<void>
  subscribe(listener: SpeechStatusListener): () => void
}

const listeners = new Set<SpeechStatusListener>()

function isAndroidPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

let cachedStatus: SpeechStatus = {
  supported: isAndroidPlatform() || (typeof window !== 'undefined' && 'speechSynthesis' in window),
  available: typeof window !== 'undefined' && 'speechSynthesis' in window,
  status: isAndroidPlatform() ? 'initializing' : (typeof window !== 'undefined' && 'speechSynthesis' in window ? 'ready' : 'not_supported'),
  message: isAndroidPlatform() ? 'Đang khởi tạo công cụ giọng nói...' : undefined,
}

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener(cachedStatus)
    } catch (e) {
      console.warn('Speech listener error:', e)
    }
  }
}

export const mobileSpeech: MobileSpeechAdapter = {
  isNative: isAndroidPlatform(),

  isAvailable(): boolean {
    return cachedStatus.available
  },

  getCachedStatus(): SpeechStatus {
    return cachedStatus
  },

  async getStatus(lang = 'en-US'): Promise<SpeechStatus> {
    if (isAndroidPlatform()) {
      try {
        const res = await NativeTextToSpeech.getStatus({ lang })
        cachedStatus = {
          supported: res.supported ?? true,
          available: res.available ?? false,
          status: res.status ?? (res.available ? 'ready' : 'error'),
          defaultEngine: res.defaultEngine,
          engines: res.engines,
          message: res.message,
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        cachedStatus = {
          supported: true,
          available: false,
          status: 'error',
          message: `Lỗi kết nối TTS native: ${message}`,
        }
      }
      notifyListeners()
      return cachedStatus
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      cachedStatus = {
        supported: true,
        available: true,
        status: 'ready',
        message: 'Sẵn sàng phát âm',
      }
      notifyListeners()
      return cachedStatus
    }

    cachedStatus = {
      supported: false,
      available: false,
      status: 'not_supported',
      message: 'Thiết bị không hỗ trợ phát âm',
    }
    notifyListeners()
    return cachedStatus
  },

  async speak(text: string, options?: SpeakOptions): Promise<void> {
    if (!text || !text.trim()) {
      throw new Error('Văn bản phát âm không được để trống')
    }
    if (text.length > 4000) {
      throw new Error('Văn bản vượt quá độ dài tối đa cho phép (4000 ký tự)')
    }

    if (isAndroidPlatform()) {
      await NativeTextToSpeech.speak({
        text,
        lang: options?.lang,
        rate: options?.rate,
        pitch: options?.pitch,
      })
      return
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      if (options?.lang) utterance.lang = options.lang
      if (options?.rate) utterance.rate = options.rate
      if (options?.pitch) utterance.pitch = options.pitch
      window.speechSynthesis.speak(utterance)
      return
    }

    throw new Error('Thiết bị không hỗ trợ phát âm')
  },

  async stop(): Promise<void> {
    if (isAndroidPlatform()) {
      try {
        await NativeTextToSpeech.stop()
      } catch (err) {
        console.warn('Native TTS stop error:', err)
      }
      return
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  },

  subscribe(listener: SpeechStatusListener): () => void {
    listeners.add(listener)
    listener(cachedStatus)
    return () => {
      listeners.delete(listener)
    }
  },
}

// Global bootstrap injection
if (typeof window !== 'undefined') {
  const win = window as unknown as Record<string, unknown>

  win.__zthSpeechAdapter = mobileSpeech

  // If Android System WebView lacks window.speechSynthesis, install a thin polyfill
  // so any standard Web Speech API callers transparently route through native TTS.
  if (isAndroidPlatform() && !('speechSynthesis' in window)) {
    class MobileSpeechSynthesisUtterance {
      text: string
      lang = 'en-US'
      rate = 1.0
      pitch = 1.0
      onend: ((ev: unknown) => void) | null = null
      onerror: ((ev: unknown) => void) | null = null
      onstart: ((ev: unknown) => void) | null = null

      constructor(text = '') {
        this.text = text
      }
    }

    const shimSynthesis = {
      get paused() { return false },
      get pending() { return false },
      get speaking() { return false },
      speak(utterance: { text: string; lang?: string; rate?: number; pitch?: number; onend?: () => void; onerror?: (e: unknown) => void }) {
        mobileSpeech.speak(utterance.text, {
          lang: utterance.lang,
          rate: utterance.rate,
          pitch: utterance.pitch,
        }).then(() => {
          utterance.onend?.()
        }).catch((err) => {
          utterance.onerror?.(err)
        })
      },
      cancel() {
        mobileSpeech.stop().catch(() => {})
      },
      pause() {
        mobileSpeech.stop().catch(() => {})
      },
      resume() {},
      getVoices() { return [] },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true },
    }

    Object.defineProperty(window, 'speechSynthesis', {
      value: shimSynthesis,
      writable: true,
      configurable: true,
    })

    if (!win.SpeechSynthesisUtterance) {
      win.SpeechSynthesisUtterance = MobileSpeechSynthesisUtterance
    }
  }

  // Trigger initial asynchronous engine status detection on Android
  if (isAndroidPlatform()) {
    mobileSpeech.getStatus().catch(() => {})
  }
}
