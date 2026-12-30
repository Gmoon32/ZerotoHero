import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './components'
export default function DeskDialog({
  open,
  title,
  subtitle,
  children,
  onClose,
}: {
  open: boolean
  title: string
  subtitle?: string
  children: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (open && !el?.open) el?.showModal()
    else if (!open && el?.open) el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="desk-dialog"
      aria-label={title}
      onCancel={(e) => {
        // File-picker cancellation bubbles from input[type=file].
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose()
        }
      }}
    >
      <div className="desk-section-heading">
        <div>
          <p className="eyebrow">ZEROTOHERO / KHÔNG GIAN HỌC TẬP</p>
          <h2>{title}</h2>
        </div>
        <button
          className="quiet-button"
          aria-label="Đóng hộp thoại"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      {subtitle && <p className="dialog-subtitle">{subtitle}</p>}
      {children}
    </dialog>
  )
}
