import { useState } from 'react'
import { api } from './api'
import DeskDialog from './DeskDialog'
import { Icon } from './components'
export default function ImportDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean
  onClose: () => void
  onAdded: () => void
}) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loginNeeded, setLoginNeeded] = useState(false)
  const submit = async () => {
    setError('')
    setLoginNeeded(false)
    let id: string
    try {
      const link = new URL(url.trim())
      if (link.protocol !== 'https:' || link.hostname !== 'quizlet.com')
        throw Error()
      id = link.pathname.match(/(?:^|\/)(\d{4,})(?:[-/]|$)/)?.[1] || ''
      if (!id) throw Error()
    } catch {
      setError('Dán liên kết HTTPS của học phần trên quizlet.com.')
      return
    }
    setBusy(true)
    try {
      const r = await api.fetchHocPhanVocab?.(id, { headless: false })
      if (r?.status === 'ready') {
        onAdded()
        setUrl('')
        onClose()
      } else {
        setLoginNeeded(r?.status === 'needs_login')
        setError(
          r?.error ||
            'Chưa tải được học phần. Hãy kiểm tra kết nối và phiên đăng nhập.',
        )
      }
    } catch (e) {
      setLoginNeeded((e as { code?: string }).code === 'needs_login')
      setError(e instanceof Error ? e.message : 'Không tải được học phần')
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    if (!busy) {
      setError('')
      onClose()
    }
  }
  return (
    <DeskDialog
      open={open}
      onClose={close}
      title="Thêm một điều muốn học."
      subtitle="Dán liên kết Quizlet. Học phần sẽ được lưu trên máy để bạn có thể học ngoại tuyến."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label className="eyebrow" htmlFor="import-url">
          LIÊN KẾT HỌC PHẦN
        </label>
        <input
          className="desk-input"
          id="import-url"
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={busy}
          placeholder="https://quizlet.com/…"
        />
        {error && (
          <p className="answer-feedback is-wrong" role="alert">
            {error}
          </p>
        )}
        {loginNeeded && (
          <button
            type="button"
            className="quiet-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const s = await api.login()
                setLoginNeeded(!s.loggedIn)
                setError(
                  s.loggedIn
                    ? 'Đã kết nối. Bạn có thể lưu học phần.'
                    : s.error || 'Chưa đăng nhập',
                )
              } catch {
                setError('Không mở được phiên đăng nhập')
              } finally {
                setBusy(false)
              }
            }}
          >
            Kết nối Quizlet
          </button>
        )}
        {busy && (
          <p role="status" className="library-count">
            Đang tải học phần. Nếu có xác minh, hoàn thành trong cửa sổ trình
            duyệt đang mở.
          </p>
        )}
        <div className="desk-actions">
          <button
            type="button"
            className="quiet-button"
            onClick={() => {
              if (busy) void api.cancelSync?.()
              else close()
            }}
          >
            {busy ? 'Hủy tải' : 'Để sau'}
          </button>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu vào thư viện'}
            <Icon name="arrow-right" />
          </button>
        </div>
      </form>
    </DeskDialog>
  )
}
