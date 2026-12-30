import type { LoginStatus } from '@zerotohero/shared'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from './components'
import ProgressBackup from './ProgressBackup'
import ProfileMenu from './ProfileMenu'

export default function WorkspaceHeader({
  search,
  onSearch,
  login,
  loggingIn,
  syncing,
  syncPreviewLoading,
  onSync,
  onLogin,
  onLogout,
  onAdd,
}: {
  search: string
  onSearch: (v: string) => void
  login: LoginStatus | null | undefined
  loggingIn: boolean
  syncing: boolean
  syncPreviewLoading?: boolean
  onSync: () => void
  onLogin: () => void
  onLogout: () => Promise<void>
  onAdd: () => void
}) {
  const busy = syncing || syncPreviewLoading
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <>
      <aside className="workspace-sidebar">
        <Link to="/" className="workspace-brand">
          <span className="brand-mark">z.</span>
          <span>
            ZerotoHero<small>Không gian học tập</small>
          </span>
        </Link>
        <p className="eyebrow">KHÔNG GIAN CỦA BẠN</p>
        <Link to="/" className="sidebar-link active">
          <Icon name="book" /> Thư viện học phần
        </Link>
        <button className="sidebar-link" onClick={onAdd}>
          <Icon name="plus" /> Thêm học phần
        </button>
        <button
          className="sidebar-link"
          onClick={onSync}
          disabled={busy || loggingIn}
        >
          <Icon name="refresh" className={busy ? 'animate-spin' : ''} />
          {busy ? 'Đang đồng bộ…' : 'Đồng bộ Quizlet'}
        </button>
        <div className="sidebar-note">
          <span className="eyebrow">MỖI NGÀY MỘT CHÚT</span>
          <p>Mỗi học phần nhỏ, một bước tiến xa.</p>
          <span>Học theo nhịp của riêng bạn.</span>
        </div>
        <ProfileMenu {...{ login, loggingIn, busy, onSync, onLogin, onLogout }} />
      </aside>
      <header className="workspace-header">
        <Link to="/" className="mobile-brand">
          z.
        </Link>
        <div className="workspace-search">
          <Icon name="search" />
          <input
            type="search"
            aria-label="Tìm học phần"
            placeholder="Tìm một học phần…"
            value={search}
            onChange={(e) => {
              onSearch(e.target.value)
              if (location.pathname !== '/') navigate('/')
            }}
          />
          <kbd>/</kbd>
        </div>
        <button
          className="quiet-button"
          onClick={onSync}
          disabled={busy || loggingIn}
          aria-label="Đồng bộ học phần"
        >
          <Icon name="refresh" className={busy ? 'animate-spin' : ''} />
        </button>
        <ProgressBackup />
        <ProfileMenu mobile {...{ login, loggingIn, busy, onSync, onLogin, onLogout }} />
      </header>
      <button
        type="button"
        className="mobile-add-fab"
        onClick={onAdd}
        aria-label="Thêm học phần"
        title="Thêm học phần"
      >
        <Icon name="plus" />
      </button>
    </>
  )
}
