import { useRef, useState } from 'react'
import DeskDialog from './DeskDialog'
import { Icon } from './components'
const allowed = (key: string) =>
  /^quizlet-progress-[\w-]+$/.test(key) ||
  [
    'zth-library-meta',
    'quizlet-match-best',
    'quizlet-match-audio',
    'quizlet-snake-best',
  ].includes(key)
export default function ProgressBackup() {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const download = () => {
    const entries: Record<string, string> = {}
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && allowed(key)) {
        const value = localStorage.getItem(key)
        if (value !== null) entries[key] = value
      }
    }
    const data = new Blob(
      [
        JSON.stringify(
          {
            format: 'zerotohero-progress',
            version: 1,
            createdAt: new Date().toISOString(),
            entries,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    )
    const url = URL.createObjectURL(data)
    const link = document.createElement('a')
    link.href = url
    link.download = 'zerotohero-tien-do.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMessage(
      `Đã xuất ${Object.keys(entries).length} mục tiến độ và thiết lập thư viện.`,
    )
  }
  const restore = async (selected: File) => {
    try {
      if (selected.size > 2_000_000)
        throw new Error('Tệp quá lớn. Hãy chọn bản sao lưu tiến độ dưới 2 MB.')
      const data = JSON.parse(await selected.text())
      if (
        data.format !== 'zerotohero-progress' ||
        data.version !== 1 ||
        !data.entries ||
        typeof data.entries !== 'object' ||
        Array.isArray(data.entries)
      )
        throw new Error('Tệp không phải bản sao lưu tiến độ ZerotoHero.')
      const entries = Object.entries(data.entries)
      for (const [key, value] of entries) {
        if (!allowed(key) || typeof value !== 'string')
          throw new Error('Bản sao lưu chứa dữ liệu không hợp lệ.')
        JSON.parse(value)
      }
      const written: string[] = []
      let preserved = 0
      try {
        for (const [key, value] of entries) {
          if (localStorage.getItem(key) !== null) {
            preserved++
            continue
          }
          localStorage.setItem(key, value as string)
          written.push(key)
        }
      } catch {
        for (const key of written) localStorage.removeItem(key)
        throw new Error('Thiết bị không đủ chỗ để nhập tiến độ.')
      }
      setMessage(
        `Đã nhập ${written.length} mục; giữ ${preserved} mục đã có. Đóng hộp thoại và mở lại học phần để xem tiến độ.`,
      )
      window.dispatchEvent(new Event('zth-progress-imported'))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Không đọc được bản sao lưu.')
    }
  }
  return (
    <>
      <button
        className="quiet-button"
        aria-label="Sao lưu tiến độ học tập"
        onClick={() => {
          setMessage('')
          setOpen(true)
        }}
      >
        <Icon name="clipboard" />
      </button>
      <DeskDialog
        open={open}
        title="Mang theo nhịp học của bạn."
        subtitle="Xuất tiến độ, dấu ghim và thiết lập thư viện để chuyển sang bản ứng dụng mới. Nội dung học phần vẫn được lưu riêng trên máy."
        onClose={() => setOpen(false)}
      >
        <div className="desk-actions">
          <button className="primary-button" onClick={download}>
            Xuất tiến độ
          </button>
          <button
            className="quiet-button"
            onClick={() => file.current?.click()}
          >
            Nhập từ bản sao lưu
          </button>
        </div>
        <input
          ref={file}
          hidden
          type="file"
          accept="application/json,.json"
          onChange={(e) => {
            const selected = e.target.files?.[0]
            if (selected) void restore(selected)
            e.target.value = ''
          }}
        />
        {message && (
          <p className="answer-feedback" role="status">
            {message}
          </p>
        )}
        <p className="library-count">
          Nhập tiến độ chỉ bổ sung mục chưa có, giữ nguyên tiến độ đang lưu trên
          thiết bị.
        </p>
      </DeskDialog>
    </>
  )
}
