import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Icon } from './components'

export interface SpeechCapability {
  supported: boolean
  available: boolean
  status: 'ready' | 'initializing' | 'missing_data' | 'not_supported' | 'no_engine' | 'error'
  defaultEngine?: string
  engines?: string[]
  message?: string
}

export interface SpeechOptions {
  lang?: string
  rate?: number
  pitch?: number
}

interface SpeechAdapter {
  isAvailable(): boolean
  getCachedStatus(): SpeechCapability
  getStatus(lang?: string): Promise<SpeechCapability>
  speak(text: string, options?: SpeechOptions): Promise<void>
  stop(): Promise<void>
  subscribe(listener: (status: SpeechCapability) => void): () => void
}

function getSpeechAdapter(): SpeechAdapter | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { __zthSpeechAdapter?: SpeechAdapter }).__zthSpeechAdapter
}

export function getSpeechCapability(): SpeechCapability {
  const adapter = getSpeechAdapter()
  if (adapter) {
    return adapter.getCachedStatus()
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return {
      supported: true,
      available: true,
      status: 'ready',
      message: 'Sẵn sàng phát âm',
    }
  }
  return {
    supported: false,
    available: false,
    status: 'not_supported',
    message: 'Thiết bị không hỗ trợ phát âm',
  }
}

export let speechSupported =
  typeof window !== 'undefined' && ('speechSynthesis' in window || !!getSpeechAdapter())

export function useSpeechCapability(): SpeechCapability {
  const [capability, setCapability] = useState<SpeechCapability>(getSpeechCapability)

  useEffect(() => {
    const adapter = getSpeechAdapter()
    if (adapter) {
      const unsub = adapter.subscribe((status) => {
        setCapability(status)
        speechSupported = status.supported
      })
      if (statusInitializing(status)) {
        adapter.getStatus().catch(() => {})
      }
      return unsub
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      setCapability({
        supported: true,
        available: true,
        status: 'ready',
        message: 'Sẵn sàng phát âm',
      })
      speechSupported = true
    }
  }, [])

  return capability
}

function statusInitializing(status: unknown): boolean {
  return typeof status === 'object' && status !== null && (status as { status?: string }).status === 'initializing'
}

export async function pronounce(text: string, options?: SpeechOptions): Promise<void> {
  if (!text || !text.trim()) return

  const isVi = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộùúủũụừứửữựỳýỷỹỵ]/i.test(text)
  const lang = options?.lang || (isVi ? 'vi-VN' : 'en-US')

  const adapter = getSpeechAdapter()
  if (adapter) {
    try {
      await adapter.speak(text, { ...options, lang })
      return
    } catch (err) {
      console.warn('Native TTS playback error:', err)
      // Fall through to window.speechSynthesis if present
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
    const speech = new SpeechSynthesisUtterance(text)
    speech.lang = lang
    if (options?.rate) speech.rate = options.rate
    if (options?.pitch) speech.pitch = options.pitch
    window.speechSynthesis.speak(speech)
  }
}

export function cancelSpeech(): void {
  const adapter = getSpeechAdapter()
  if (adapter) {
    adapter.stop().catch(() => {})
    return
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
  }
}

export function StudyFrame({
  setId,
  title,
  children,
  aside,
  actions,
  mobileSummary,
}: {
  setId: string
  title: string
  children: ReactNode
  aside?: ReactNode
  actions?: ReactNode
  mobileSummary?: ReactNode
}) {
  useEffect(() => {
    return () => {
      cancelSpeech()
    }
  }, [setId])
  return (
    <div className="study-workspace">
      <header className="study-header">
        <Link to={`/set/${setId}`} className="quiet-button">
          <Icon name="arrow-left" /> Học phần
        </Link>
        <Link to="/" className="study-wordmark">
          z.
        </Link>
        <div>{actions}</div>
      </header>
      <div className="study-layout">
        <aside className="study-rail">
          <p className="eyebrow">PHIÊN HỌC CỦA BẠN</p>
          <h1>{title}</h1>
          <nav aria-label="Chế độ học">
            {[
              ['flashcards', 'card', 'Thẻ ghi nhớ'],
              ['learn', 'learn', 'Học & luyện viết'],
              ['test', 'test', 'Tự kiểm tra'],
              ['match', 'shuffle', 'Mini game'],
            ].map(([route, icon, label]) => (
              <NavLink
                key={route}
                to={`/set/${setId}/${route}`}
                className={({ isActive }) =>
                  `study-mode ${isActive ? 'active' : ''}`
                }
              >
                <Icon name={icon as 'card'} />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="study-rail-note">
            {aside || (
              <>
                <span className="eyebrow">MỘT CHÚT TẬP TRUNG</span>
                <p>
                  Không cần vội.
                  <br />
                  Hiểu trước, nhớ sau.
                </p>
              </>
            )}
          </div>
          <Link className="quiet-button" to="/">
            Về thư viện <Icon name="arrow-right" />
          </Link>
        </aside>
        <div className="study-stage">
          {mobileSummary ? (
            <div className="study-mobile-stats">{mobileSummary}</div>
          ) : null}
          {children}
        </div>
      </div>
    </div>
  )
}
export function SessionSettings({
  children,
  onClose,
}: {
  children: ReactNode
  onClose: () => void
}) {
  return (
    <div
      className="desk-settings"
      role="region"
      aria-label="Tùy chọn phiên học"
    >
      <div className="desk-section-heading">
        <h2>Tùy chọn phiên học</h2>
        <button
          className="quiet-button"
          onClick={onClose}
          aria-label="Đóng tùy chọn"
        >
          <Icon name="x" />
        </button>
      </div>
      {children}
    </div>
  )
}
