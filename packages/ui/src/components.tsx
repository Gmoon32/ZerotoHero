import DeskIcon from './DeskIcon'
import { Link } from 'react-router-dom'

export type IconName =
  | 'arrow-left'
  | 'arrow-right'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-up'
  | 'trash'
  | 'plus'
  | 'star'
  | 'shuffle'
  | 'check'
  | 'x'
  | 'lock'
  | 'logout'
  | 'refresh'
  | 'trophy'
  | 'user'
  | 'volume'
  | 'alert'
  | 'link'
  | 'home'
  | 'book'
  | 'clipboard'
  | 'eye'
  | 'card'
  | 'learn'
  | 'test'
  | 'search'
  | 'gear'
  | 'ellipsis'
  | 'archive'
  | 'archive-restore'
  | 'pencil'
  | 'q-logo'

export function Icon({
  name,
  className = 'h-5 w-5',
  filled = false,
}: {
  name: IconName
  className?: string
  filled?: boolean
}) {
  return <DeskIcon name={name} className={className} filled={filled} />
}

const pillPrimary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-quizlet px-6 py-3 text-[15px] font-semibold text-white qz-btn hover:bg-quizlet-dark active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50'

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={`animate-spin ${className}`}
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="3"
      />
      <path
        d="M22 12a10 10 0 0 0-10-10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function LoadingScreen({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] animate-fade-in flex-col items-center justify-center gap-3 text-muted">
      <Spinner className="h-8 w-8 text-quizlet" />
      <p className="text-sm">{label}</p>
    </div>
  )
}

export function ErrorScreen({
  message = 'Không thể tải dữ liệu. Hãy thử lại sau.',
}: {
  message?: string
}) {
  return (
    <div className="flex min-h-[50vh] animate-fade-in flex-col items-center justify-center gap-5 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-canvas text-muted">
        <Icon name="alert" className="h-7 w-7" />
      </div>
      <div>
        <p className="font-semibold text-ink">Có lỗi xảy ra</p>
        <p className="mt-1 text-sm text-muted">{message}</p>
      </div>
      <Link to="/" className={pillPrimary}>
        <Icon name="home" className="h-4 w-4" /> Về trang chủ
      </Link>
    </div>
  )
}
