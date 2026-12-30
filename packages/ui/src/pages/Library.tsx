import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { SetListItem } from '@zerotohero/shared'
import { api } from '../api'
import { Icon } from '../components'
import { ConfirmDeleteSetDialog, SetRenameDialog } from '../setActions'
import { displaySetAuthor, displayTitle, loadProgress, progressPercent } from '../utils'

type Meta = Record<string, { pinned?: boolean; archived?: boolean }>
const readMeta = (): Meta => {
  try {
    const parsed = JSON.parse(localStorage.getItem('zth-library-meta') || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : {}
  } catch {
    return {}
  }
}
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()

export default function Library({
  search,
  onAdd,
  refreshSignal,
}: {
  search: string
  onAdd: () => void
  refreshSignal: number
}) {
  const [sets, setSets] = useState<SetListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [meta, setMeta] = useState<Meta>(readMeta)
  const [tab, setTab] = useState('all')
  const [sort, setSort] = useState('recent')
  const [layout, setLayout] = useState('grid')
  const [action, setAction] = useState<{
    kind: 'rename' | 'delete'
    set: SetListItem
  } | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const imported = () => {
      setMeta(readMeta())
      setRetry((n) => n + 1)
    }
    window.addEventListener('zth-progress-imported', imported)
    return () => window.removeEventListener('zth-progress-imported', imported)
  }, [])
  const trigger = useRef<HTMLElement | null>(null)
  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .listSets()
      .then((data) => {
        if (active) {
          setSets(data)
          setError('')
        }
      })
      .catch(() => {
        if (active)
          setError(
            'Không tải được thư viện. Dữ liệu trên máy vẫn được giữ lại.',
          )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshSignal, retry])
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[contenteditable]')
        )
      ) {
        e.preventDefault()
        document
          .querySelector<HTMLInputElement>('[aria-label="Tìm học phần"]')
          ?.focus()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  const updateMeta = (id: string, key: 'pinned' | 'archived') =>
    setMeta((prev) => {
      const next = { ...prev, [id]: { ...prev[id], [key]: !prev[id]?.[key] } }
      try {
        localStorage.setItem('zth-library-meta', JSON.stringify(next))
      } catch {
        setError('Không lưu được thiết lập thư viện trên máy này.')
      }
      return next
    })
  const visible = useMemo(
    () =>
      sets
        .filter((s) => {
          const m = meta[s.id]
          return (
            (tab === 'archive'
              ? m?.archived
              : !m?.archived && (tab !== 'pinned' || m?.pinned)) &&
            normalize(s.title + ' ' + (s.author || '')).includes(
              normalize(search.trim()),
            )
          )
        })
        .sort((a, b) =>
          sort === 'name'
            ? a.title.localeCompare(b.title, 'vi')
            : sort === 'count'
              ? b.cardCount - a.cardCount
              : Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt),
        ),
    [sets, meta, tab, search, sort],
  )
  const total = sets.reduce((n, s) => n + s.cardCount, 0)
  const continuing = sets.find(
    (s) => !meta[s.id]?.archived && loadProgress(s.id),
  )
  const openAction = (
    kind: 'rename' | 'delete',
    set: SetListItem,
    el: HTMLElement,
  ) => {
    trigger.current = el.closest('details')?.querySelector('summary') || el
    el.closest('details')?.removeAttribute('open')
    setAction({ kind, set })
  }
  const close = () => {
    setAction(null)
    setTimeout(() => trigger.current?.isConnected && trigger.current.focus(), 0)
  }
  return (
    <div className="library-page">
      <div className="library-title">
        <div className="library-heading-copy">
          <p className="eyebrow">GÓC HỌC TẬP / THƯ VIỆN</p>
          <h1>
            Học một chút,
            <br />
            <em>tiến xa mỗi ngày.</em>
          </h1>
          <p>Mọi học phần của bạn, gọn gàng trong một không gian.</p>
        </div>
        <div className="library-heading-action">
          <div className="library-art" aria-hidden="true">
            <svg viewBox="0 0 270 180" fill="none">
              <ellipse
                cx="138"
                cy="158"
                rx="104"
                ry="11"
                fill="#67462f"
                opacity=".08"
              />
              <g className="animate-notebook-enter notebook-back">
                <rect
                  x="64"
                  y="25"
                  width="115"
                  height="130"
                  rx="12"
                  transform="rotate(-12 64 25)"
                  fill="#c5c9b5"
                  stroke="#a2aa8c"
                />
                <path d="m76 37 24 114" stroke="#8d9676" opacity=".6" />
              </g>
              <g className="animate-notebook-enter notebook-middle">
                <rect
                  x="105"
                  y="16"
                  width="115"
                  height="135"
                  rx="12"
                  transform="rotate(10 105 16)"
                  fill="#e2c7aa"
                  stroke="#c4a381"
                />
                <path d="m117 30-19 110" stroke="#b59472" opacity=".6" />
              </g>
              <g className="animate-notebook-enter notebook-front">
                <rect
                  x="80"
                  y="34"
                  width="114"
                  height="128"
                  rx="12"
                  fill="#fffaf2"
                  stroke="#cbb69f"
                />
                <path d="M96 35v126" stroke="#d6bfa4" />
                <rect
                  x="111"
                  y="58"
                  width="64"
                  height="5"
                  rx="2.5"
                  fill="#73503c"
                />
                <rect
                  x="111"
                  y="72"
                  width="45"
                  height="3"
                  rx="1.5"
                  fill="#c4af98"
                />
                <path
                  d="M111 100h56m-56 12h48m-48 12h32"
                  stroke="#e3d6c6"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <circle cx="170" cy="141" r="11" fill="#73503c" />
                <path
                  d="m166 141 3 3 5-6"
                  stroke="#fffaf2"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </svg>
          </div>
          <button className="primary-button" onClick={onAdd}>
            <Icon name="plus" /> Thêm học phần
          </button>
        </div>
      </div>
      <section className="library-overview" aria-label="Tổng quan thư viện">
        <div>
          <span className="stat-icon">
            <Icon name="book" />
          </span>
          <p>
            <strong>{sets.length.toString().padStart(2, '0')}</strong>
            <span>học phần trong thư viện</span>
          </p>
        </div>
        <div>
          <span className="stat-icon">
            <Icon name="card" />
          </span>
          <p>
            <strong>{total.toLocaleString('vi')}</strong>
            <span>thuật ngữ đã lưu</span>
          </p>
        </div>
        <div>
          <span className="stat-icon">
            <Icon name="star" />
          </span>
          <p>
            <strong>
              {sets
                .filter((s) => meta[s.id]?.pinned)
                .length.toString()
                .padStart(2, '0')}
            </strong>
            <span>học phần được ghim</span>
          </p>
        </div>
        <span className="offline-badge">
          <i /> Lưu trên thiết bị
        </span>
      </section>
      {continuing && !search && tab === 'all' && (
        <section className="continue-banner">
          <div>
            <p className="eyebrow">TIẾP NỐI NHỊP HỌC</p>
            <h2>{displayTitle(continuing.title)}</h2>
            <p>
              {progressPercent(loadProgress(continuing.id) || {})}% tiến độ tổng
              hợp · {continuing.cardCount} thuật ngữ
            </p>
          </div>
          <Link className="primary-button" to={`/set/${continuing.id}/learn`}>
            Tiếp tục học <Icon name="arrow-right" />
          </Link>
        </section>
      )}
      <section aria-label="Danh sách học phần">
        <div className="library-toolbar">
          <div
            className="library-tabs"
            role="tablist"
            aria-label="Lọc thư viện"
          >
            {[
              ['all', 'Tất cả học phần'],
              ['pinned', 'Đã ghim'],
              ['archive', 'Lưu trữ'],
            ].map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
                {key === 'all' && (
                  <span>
                    {sets.filter((s) => !meta[s.id]?.archived).length}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="library-controls">
            <select
              aria-label="Sắp xếp học phần"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="recent">Mới lưu gần nhất</option>
              <option value="name">Tên A → Z</option>
              <option value="count">Số thuật ngữ</option>
            </select>
            <button
              className="quiet-button"
              aria-label={
                layout === 'grid' ? 'Xem dạng danh sách' : 'Xem dạng lưới'
              }
              onClick={() => setLayout(layout === 'grid' ? 'list' : 'grid')}
            >
              <Icon name={layout === 'grid' ? 'clipboard' : 'card'} />
            </button>
          </div>
        </div>
        <p className="library-count" role="status">
          {loading
            ? 'Đang mở thư viện…'
            : `${visible.length} học phần${search ? ` cho “${search}”` : ' · Sẵn sàng khi bạn cần'}`}
        </p>
        {error && (
          <div className="library-empty" role="alert">
            <p>{error}</p>
            <button
              className="primary-button"
              onClick={() => setRetry((n) => n + 1)}
            >
              Thử lại
            </button>
          </div>
        )}
        {loading ? (
          <div className="library-grid">
            {[1, 2, 3].map((n) => (
              <div key={n} className="library-skeleton animate-pulse" />
            ))}
          </div>
        ) : (
          !error && (
            <div
              key={`${tab}-${sort}-${layout}-${search}`}
              className={`library-grid ${layout === 'list' ? 'is-list' : ''}`}
            >
              {visible.map((s, i) => {
                const p = loadProgress(s.id)
                return (
                  <article
                    className="library-card"
                    key={s.id}
                    style={{ '--card-order': Math.min(i, 7) } as CSSProperties}
                  >
                    <div className="card-top">
                      <span className={`card-symbol tone-${i % 3}`}>
                        <Icon name="book" />
                      </span>
                      <span className="card-source">
                        {s.origin === 'manual' ? 'Cá nhân' : 'Quizlet'}
                      </span>
                      <button
                        className={`quiet-button pin-button ${meta[s.id]?.pinned ? 'is-pinned' : ''}`}
                        aria-label={`${meta[s.id]?.pinned ? 'Bỏ ghim' : 'Ghim'} ${s.title}`}
                        aria-pressed={!!meta[s.id]?.pinned}
                        onClick={() => updateMeta(s.id, 'pinned')}
                      >
                        <Icon name="star" />
                      </button>
                    </div>
                    <Link to={`/set/${s.id}`} className="card-main">
                      <h2>{displayTitle(s.title, s.id)}</h2>
                      <p>
                        {s.cardCount} thuật ngữ{' '}
                        <span>{displaySetAuthor(s)}</span>
                      </p>
                    </Link>
                    <div className="card-progress">
                      <span>
                        {p
                          ? `${progressPercent(p)}% đã học`
                          : 'Một khởi đầu mới'}
                      </span>
                      <div>
                        <i
                          style={{ width: `${p ? progressPercent(p) : 0}%` }}
                        />
                      </div>
                    </div>
                    <footer>
                      <Link to={`/set/${s.id}/flashcards`}>
                        Mở học phần <Icon name="arrow-right" />
                      </Link>
                      <details className="card-menu">
                        <summary aria-label={`Tùy chọn ${s.title}`}>
                          <Icon name="ellipsis" />
                        </summary>
                        <div>
                          <button
                            onClick={(e) =>
                              openAction('rename', s, e.currentTarget)
                            }
                          >
                            <Icon name="pencil" />
                            Đổi tên
                          </button>
                          <button onClick={() => updateMeta(s.id, 'archived')}>
                            <Icon name={meta[s.id]?.archived ? 'archive-restore' : 'archive'} />
                            {meta[s.id]?.archived
                              ? 'Đưa về thư viện'
                              : 'Lưu trữ'}
                          </button>
                          <button
                            onClick={(e) =>
                              openAction('delete', s, e.currentTarget)
                            }
                          >
                            <Icon name="trash" />
                            Xóa khỏi máy
                          </button>
                        </div>
                      </details>
                    </footer>
                  </article>
                )
              })}
            </div>
          )
        )}
        {!loading && !error && !visible.length && (
          <div className="library-empty">
            <Icon name="book" />
            <h2>
              {search
                ? 'Chưa tìm thấy học phần'
                : 'Một góc trống cho kiến thức mới'}
            </h2>
            <p>
              {search
                ? 'Thử tìm theo tên học phần hoặc tác giả.'
                : tab === 'archive'
                  ? 'Các học phần lưu trữ sẽ xuất hiện ở đây.'
                  : 'Thêm học phần hoặc kết nối Quizlet để bắt đầu.'}
            </p>
            <button className="primary-button" onClick={onAdd}>
              Thêm học phần
            </button>
          </div>
        )}
      </section>
      <p className="library-footnote">
        Một không gian yên tĩnh để tập trung vào điều bạn muốn học.
      </p>
      <SetRenameDialog
        open={action?.kind === 'rename'}
        setId={action?.set.id || ''}
        title={action?.set.title || ''}
        onClose={close}
        onSaved={(title) =>
          setSets((prev) =>
            prev.map((s) => (s.id === action?.set.id ? { ...s, title } : s)),
          )
        }
      />
      <ConfirmDeleteSetDialog
        open={action?.kind === 'delete'}
        title={action?.set.title || ''}
        cardCount={action?.set.cardCount}
        onClose={close}
        onConfirm={async () => {
          if (action) {
            await api.removeSet(action.set.id)
            setSets((prev) => prev.filter((s) => s.id !== action.set.id))
          }
        }}
      />
    </div>
  )
}
