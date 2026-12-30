import DeskDialog from './DeskDialog'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { api } from './api'
import { Icon, Spinner } from './components'
import { displayTitle } from './utils'

/* ============================================================================
 * Menu chuột phải (Windows-style) + hộp thoại đổi tên / xóa dùng chung
 * ========================================================================== */

const PANEL_CLASS =
  'rounded-2xl border border-[#b8a392]/40 bg-[#fffdf9] p-5 shadow-2xl sm:p-6'

const GHOST_BUTTON_CLASS =
  'rounded-lg px-4 py-2.5 text-sm font-semibold text-[#675449] transition hover:bg-[#b8a392]/30 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#98715a] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer'

const DANGER_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[#DA4543] px-5 py-2.5 text-sm font-semibold text-ink transition hover:bg-[#B00020] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7873] cursor-pointer'

const MENU_ITEM_CLASS =
  'flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm font-medium text-[#675449] transition hover:bg-[#b8a392]/30 hover:text-ink focus-visible:bg-[#b8a392]/30 focus-visible:text-ink focus-visible:outline-none cursor-pointer'

/** Chỉ trả về tiêu đề thật; tiêu đề rỗng / toàn số / placeholder "Bộ <id>" thì để trống. */
function realTitleForInput(title: string, setId: string): string {
  const trimmed = String(title ?? '').trim()
  if (!trimmed) return ''
  return displayTitle(trimmed, setId) === `Bộ ${setId}` ? '' : trimmed
}

/* ============================================================================
 * SetContextMenu — menu chuột phải cho một học phần
 * ========================================================================== */

export function SetContextMenu({
  open,
  x,
  y,
  anchorRect,
  returnFocusTo,
  onRename,
  onDelete,
  onClose,
}: {
  open: boolean
  x: number
  y: number
  anchorRect?: DOMRect | null
  /** Nút menu của thẻ đã mở context menu; nhận focus lại khi đóng bằng Escape. */
  returnFocusTo?: HTMLElement | null
  onRename: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const returnFocusToRef = useRef<HTMLElement | null>(returnFocusTo ?? null)
  returnFocusToRef.current = returnFocusTo ?? null
  const restoreFocusRef = useRef(false)
  const [pos, setPos] = useState({ left: x, top: y })

  // Kẹp menu trong viewport; mở bằng bàn phím (clientX/Y = 0) thì neo theo phần tử gọi
  useLayoutEffect(() => {
    if (!open) return
    const el = menuRef.current
    if (!el) return

    const rect = el.getBoundingClientRect()
    const pad = 8
    const fromKeyboard = x === 0 && y === 0
    const anchorLeft = fromKeyboard && anchorRect ? anchorRect.left : x
    const anchorTop = fromKeyboard && anchorRect ? anchorRect.bottom + 4 : y

    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad)
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad)
    setPos({
      left: Math.min(Math.max(pad, anchorLeft), maxLeft),
      top: Math.min(Math.max(pad, anchorTop), maxTop),
    })
  }, [open, x, y, anchorRect])

  // Focus mục đầu tiên; chỉ trả focus khi đóng bằng Escape
  useEffect(() => {
    if (!open) return

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    restoreFocusRef.current = false

    const first =
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')
    first?.focus()

    return () => {
      if (!restoreFocusRef.current) return
      restoreFocusRef.current = false
      const target = returnFocusToRef.current ?? previousFocusRef.current
      if (!target || target === document.body || !target.isConnected) return
      window.setTimeout(() => {
        if (target.isConnected) target.focus()
      }, 0)
    }
  }, [open])

  // Đóng khi bấm ra ngoài, Escape, cuộn (capture) hoặc đổi kích thước cửa sổ
  useEffect(() => {
    if (!open) return

    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      restoreFocusRef.current = true
      onClose()
    }
    const onScroll = () => onClose()
    const onResize = () => onClose()

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)

    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, onClose])

  const handleRename = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    onRename()
  }

  const handleDelete = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    onDelete()
  }

  // Điều hướng bằng phím mũi tên giữa hai mục
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    )
    if (items.length === 0) return
    e.preventDefault()
    const current = items.indexOf(document.activeElement as HTMLElement)
    const next =
      e.key === 'ArrowDown'
        ? (current + 1 + items.length) % items.length
        : (current - 1 + items.length) % items.length
    items[next]?.focus()
  }

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Tùy chọn học phần"
      style={{ position: 'fixed', left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={handleKeyDown}
      className="z-50 min-w-[208px] origin-top-left overflow-hidden rounded-xl border border-[#b8a392]/40 bg-[#fffdf9] py-1.5 shadow-2xl animate-pop-in"
    >
      <button
        type="button"
        role="menuitem"
        onClick={handleRename}
        className={MENU_ITEM_CLASS}
      >
        <Icon name="pencil" className="h-4 w-4 shrink-0 text-[#766459]" />
        <span>Đổi tên</span>
      </button>

      <div className="my-1 h-px bg-[#b8a392]/40" role="separator" />

      <button
        type="button"
        role="menuitem"
        onClick={handleDelete}
        className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm font-medium text-[#675449] transition hover:bg-[#FF7873]/15 hover:text-[#FF7873] focus-visible:bg-[#FF7873]/15 focus-visible:text-[#FF7873] focus-visible:outline-none cursor-pointer"
      >
        <Icon name="trash" className="h-4 w-4 shrink-0" />
        <span>Xóa học phần</span>
      </button>
    </div>,
    document.body,
  )
}

/* ============================================================================
 * SetRenameDialog — hộp thoại đổi tên dùng chung
 * ========================================================================== */

export function SetRenameDialog({
  open,
  setId,
  title,
  onClose,
  onSaved,
}: {
  open: boolean
  setId: string
  title: string
  onClose: () => void
  onSaved: (title: string) => void
}) {
  const headingId = useId()
  const inputId = useId()
  const errorId = useId()

  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Nạp lại tiêu đề thật mỗi lần mở; không reset ô nhập khi tiêu đề đổi trong lúc đang mở
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setValue(realTitleForInput(title, setId))
      setError(null)
      setSaving(false)
    }
    wasOpenRef.current = open
  }, [open, title, setId])

  const requestClose = useCallback(() => {
    if (saving) return
    onClose()
  }, [saving, onClose])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || saving) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, saving, onClose])

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (saving) return

    const nextTitle = value.trim()
    if (!nextTitle) {
      setError('Vui lòng nhập tên học phần.')
      inputRef.current?.focus()
      return
    }
    if (/^\d+$/.test(nextTitle)) {
      setError('Tên học phần không được chỉ gồm chữ số.')
      inputRef.current?.focus()
      return
    }
    if (nextTitle.length > 120) {
      setError('Tên học phần không được dài quá 120 ký tự.')
      inputRef.current?.focus()
      return
    }

    const previousTitle = title
    setSaving(true)
    setError(null)
    // Cập nhật lạc quan: callback đổi tiêu đề/danh sách ngay; hoàn tác nếu lưu lỗi
    onSaved(nextTitle)
    try {
      await api.updateSetTitle(setId, nextTitle)
      onClose()
    } catch {
      onSaved(previousTitle)
      setError('Không lưu được tên mới. Vui lòng thử lại.')
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <DeskDialog
      open={open}
      onClose={requestClose}
      title="Đặt một cái tên dễ nhớ."
      subtitle="Tên mới chỉ thay đổi bản học phần được lưu trên thiết bị của bạn."
    >
      <form onSubmit={handleSubmit}>
        <label className="eyebrow" htmlFor={inputId}>
          TÊN HỌC PHẦN
        </label>
        <input
          id={inputId}
          ref={inputRef}
          autoFocus
          className="desk-input"
          value={value}
          maxLength={120}
          disabled={saving}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!!error}
        />
        {error && (
          <p className="answer-feedback is-wrong" role="alert">
            {error}
          </p>
        )}
        <div className="desk-actions">
          <button
            className="quiet-button"
            type="button"
            disabled={saving}
            onClick={requestClose}
          >
            Giữ tên cũ
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? 'Đang lưu…' : 'Lưu tên học phần'}
          </button>
        </div>
      </form>
    </DeskDialog>
  )
}

/* ============================================================================
 * ConfirmDeleteSetDialog — xác nhận xóa học phần
 * ========================================================================== */

export function ConfirmDeleteSetDialog({
  open,
  title,
  cardCount,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  cardCount?: number | null
  onClose: () => void
  onConfirm: () => Promise<void>
}) {
  const headingId = useId()
  const descriptionId = useId()
  const errorId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setBusy(false)
    setError(null)
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  const requestClose = useCallback(() => {
    if (busy) return
    onClose()
  }, [busy, onClose])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, busy, onClose])

  const handleConfirm = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch {
      setError('Không xóa được học phần. Vui lòng thử lại.')
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <DeskDialog
      open={open}
      onClose={requestClose}
      title="Dọn một chỗ trong thư viện?"
      subtitle="Thao tác này xóa học phần khỏi thiết bị. Bạn cũng có thể chọn Lưu trữ trong menu để giữ lại nội dung."
    >
      <div className="delete-summary">
        <p className="eyebrow">HỌC PHẦN SẼ XÓA</p>
        <h3>{title}</h3>
        <p>{cardCount ?? 0} thuật ngữ · Không thể hoàn tác việc xóa.</p>
      </div>
      {error && (
        <p className="answer-feedback is-wrong" role="alert">
          {error}
        </p>
      )}
      <div className="desk-actions">
        <button
          ref={cancelRef}
          autoFocus
          className="quiet-button"
          disabled={busy}
          onClick={requestClose}
        >
          Giữ lại học phần
        </button>
        <button
          className="primary-button"
          disabled={busy}
          onClick={() => void handleConfirm()}
        >
          {busy ? 'Đang xóa…' : 'Xóa khỏi thiết bị'}
        </button>
      </div>
    </DeskDialog>
  )
}
