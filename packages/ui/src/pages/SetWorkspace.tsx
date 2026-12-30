import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Flashcard, SetData } from '@zerotohero/shared'
import { api } from '../api'
import { useSet } from '../hooks'
import { describeTerm, useEnglishDictionary } from '../englishDictionary'
import { englishIpa } from '../englishIpa'
import { ErrorScreen, Icon, LoadingScreen } from '../components'
import DeskDialog from '../DeskDialog'
import { pronounce, useSpeechCapability, cancelSpeech } from '../StudyFrame'
import { ConfirmDeleteSetDialog, SetRenameDialog } from '../setActions'
import { displaySetAuthor, displayTitle, loadProgress, progressPercent } from '../utils'

function CopyTerms({ cards }: { cards: Flashcard[] }) {
  const [status, setStatus] = useState<
    'idle' | 'open' | 'copying' | 'copied' | 'failed'
  >('idle')

  useEffect(() => {
    if (status !== 'copied') return
    const timer = window.setTimeout(() => setStatus('idle'), 3200)
    return () => window.clearTimeout(timer)
  }, [status])

  async function copy(withTranslation: boolean) {
    setStatus('copying')
    const cell = (text: string) => text.replace(/[\t\r\n]+/g, ' ').trim()
    try {
      const rows = cards.map(({ term, definition }) =>
        withTranslation ? `${cell(term)}\t${cell(definition)}` : cell(term),
      )
      await navigator.clipboard.writeText(rows.join('\n'))
      setStatus((current) => (current === 'copying' ? 'copied' : current))
    } catch {
      setStatus((current) => (current === 'copying' ? 'failed' : current))
    }
  }

  return (
    <>
      <button
        className="quiet-button"
        disabled={!cards.length}
        aria-haspopup="dialog"
        onClick={() => setStatus('open')}
      >
        <Icon name="clipboard" />
        Sao chép tất cả
      </button>
      <DeskDialog
        open={status === 'open' || status === 'copying' || status === 'failed'}
        title="Sao chép từ vựng"
        subtitle={`Tất cả ${cards.length} thuật ngữ trong học phần, mỗi thuật ngữ một dòng.`}
        onClose={() => setStatus('idle')}
      >
        <div className="answer-stack">
          <button
            className="answer-option"
            disabled={status === 'copying'}
            onClick={() => void copy(false)}
          >
            Chỉ tiếng Anh
            <Icon name="clipboard" />
          </button>
          <button
            className="answer-option"
            disabled={status === 'copying'}
            onClick={() => void copy(true)}
          >
            Tiếng Anh và bản dịch
            <Icon name="clipboard" />
          </button>
        </div>
        {status === 'failed' && (
          <p role="alert">
            Không thể sao chép. Hãy kiểm tra quyền truy cập bộ nhớ tạm rồi thử lại.
          </p>
        )}
      </DeskDialog>
      {status === 'copied' && (
        <div className="desk-toast" role="status">
          Đã sao chép {cards.length} thuật ngữ
        </div>
      )}
    </>
  )
}

export default function SetWorkspace({ id }: { id: string }) {
  const state = useSet(id)
  if (state.status === 'loading')
    return <LoadingScreen label="Đang mở học phần…" />
  if (state.status !== 'ready')
    return <ErrorScreen message="Không mở được học phần này." />
  return <SetContent key={id} set={state.set} />
}
function SetContent({ set }: { set: SetData }) {
  const navigate = useNavigate()
  const dictionary = useEnglishDictionary('ipa')
  const parts = useEnglishDictionary('pos')
  const { available: speechSupported, message: speechMessage } = useSpeechCapability()
  const [cards, setCards] = useState(set.cards)
  const [title, setTitle] = useState(set.title)
  const [search, setSearch] = useState('')
  const [starred, setStarred] = useState(false)
  const [action, setAction] = useState<'rename' | 'delete' | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
  const terms = useMemo(
    () =>
      cards.map((card, index) => {
        const { text, pos } = describeTerm(parts, card.term, card.definition)
        return { card, index, text, pos, ipa: englishIpa(dictionary, text, pos?.tag) }
      }),
    [cards, dictionary, parts],
  )
  const visible = useMemo(
    () =>
      terms.filter(
        ({ card }) =>
          (!starred || card.starred) &&
          norm(card.term + ' ' + card.definition).includes(norm(search)),
      ),
    [terms, search, starred],
  )
  const toggle = async (index: number) => {
    if (saving) return
    setSaving(true)
    try {
      const next = !cards[index].starred
      await api.updateCardStarred(set.id, index, next)
      setCards((prev) =>
        prev.map((c, i) => (i === index ? { ...c, starred: next } : c)),
      )
      setError('')
    } catch {
      setError('Không lưu được dấu sao. Vui lòng thử lại.')
    } finally {
      setSaving(false)
    }
  }
  const allStars = async () => {
    if (saving) return
    setSaving(true)
    try {
      const next = !cards.every((c) => c.starred)
      await api.setAllCardsStarred(set.id, next)
      setCards((prev) => prev.map((c) => ({ ...c, starred: next })))
    } catch {
      setError('Không lưu được dấu sao.')
    } finally {
      setSaving(false)
    }
  }
  useEffect(() => () => cancelSpeech(), [])
  return (
    <div className="set-workspace">
      <Link to="/" className="text-link">
        <Icon name="arrow-left" />
        Thư viện của tôi
      </Link>
      <div className="set-heading">
        <div>
          <p className="eyebrow">
            HỌC PHẦN · {set.origin === 'manual' ? 'CÁ NHÂN' : 'QUIZLET'}
          </p>
          <h1>{displayTitle(title, set.id)}</h1>
          <p>
            {cards.length} thuật ngữ · {displaySetAuthor(set)}
          </p>
        </div>
        <div className="set-heading-actions">
          <button className="quiet-button" onClick={() => setAction('rename')}>
            <Icon name="pencil" />
            Đổi tên
          </button>
          <button
            className="quiet-button"
            aria-label="Xóa học phần"
            onClick={() => setAction('delete')}
          >
            <Icon name="trash" />
          </button>
        </div>
      </div>
      <div className="set-desk">
        <section className="set-modes">
          <p className="eyebrow">HÔM NAY BẠN MUỐN HỌC THẾ NÀO?</p>
          {[
            [
              'flashcards',
              '01',
              'Thẻ ghi nhớ',
              'Lật từng thẻ. Ghi nhớ từng chút.',
              'card',
            ],
            [
              'learn',
              '02',
              'Học & luyện viết',
              'Chọn đáp án hoặc tự viết điều bạn nhớ.',
              'learn',
            ],
            [
              'test',
              '03',
              'Tự kiểm tra',
              'Đo điều đã biết, tìm điều cần ôn.',
              'test',
            ],
            [
              'match',
              '04',
              'Mini game',
              'Ghép thẻ, rắn săn từ — chơi để nhớ lâu hơn.',
              'shuffle',
            ],
          ].map(([route, n, label, desc, icon]) => (
            <Link
              key={route}
              className="mode-choice"
              to={`/set/${set.id}/${route}`}
            >
              <span>{n}</span>
              <Icon name={icon as 'card'} />
              <div>
                <h2>{label}</h2>
                <p>{desc}</p>
              </div>
              <Icon name="arrow-right" />
            </Link>
          ))}
        </section>
        <aside className="set-notebook">
          <p className="eyebrow">MỘT HỌC PHẦN, NHIỀU CÁCH NHỚ.</p>
          <span className="notebook-number">
            {progressPercent(loadProgress(set.id) || {})}
            <small>%</small>
          </span>
          <p>tiến độ tổng hợp</p>
          <div className="notebook-rule" />
          <p>{cards.filter((c) => c.starred).length} thuật ngữ được đánh dấu</p>
          <p>Đánh dấu những từ khó để dành riêng một vòng ôn tập.</p>
          <Link className="primary-button" to={`/set/${set.id}/learn`}>
            Bắt đầu học <Icon name="arrow-right" />
          </Link>
        </aside>
      </div>
      <section className="term-notebook">
        <div className="desk-section-heading">
          <div>
            <p className="eyebrow">GHI CHÉP KIẾN THỨC</p>
            <h2>Thuật ngữ trong học phần</h2>
          </div>
          <div className="term-actions">
            <CopyTerms cards={cards} />
            <button
              className="quiet-button"
              disabled={saving || !cards.length}
              onClick={() => void allStars()}
            >
              {cards.length > 0 && cards.every((c) => c.starred)
                ? 'Bỏ đánh dấu tất cả'
                : 'Đánh dấu tất cả'}
            </button>
          </div>
        </div>
        <div className="term-tools">
          <div className="workspace-search">
            <Icon name="search" />
            <input
              aria-label="Tìm thuật ngữ"
              type="search"
              placeholder="Tìm từ hoặc nghĩa…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            className={`quiet-button ${starred ? 'is-pinned' : ''}`}
            aria-pressed={starred}
            onClick={() => setStarred(!starred)}
          >
            <Icon name="star" />
            {starred ? 'Đã đánh dấu' : 'Tất cả thuật ngữ'}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p className="library-count" role="status">
          {visible.length} thuật ngữ
        </p>
        <div className="term-rows">
          {visible.map(({ card, index, text, ipa, pos }) => (
            <article key={index} className="term-row">
              <span className="term-number">
                {String(index + 1).padStart(2, '0')}
              </span>
              <div className="term-label">
                <div className="term-word">
                  {pos && (
                    <span className="term-pos" data-pos={pos.tag} title={pos.title}>
                      {pos.label}
                    </span>
                  )}
                  <h3>{text}</h3>
                </div>
                {ipa && (
                  <span className="term-ipa" title={ipa.title}>
                    {ipa.text}
                  </span>
                )}
              </div>
              <p>{card.definition}</p>
              <div className="term-controls">
                <button
                  className="quiet-button"
                  aria-label={
                    speechSupported
                      ? `Phát âm ${text}`
                      : (speechMessage || 'Thiết bị không hỗ trợ phát âm')
                  }
                  title={
                    speechSupported
                      ? `Phát âm ${text}`
                      : (speechMessage || 'Thiết bị không hỗ trợ phát âm')
                  }
                  disabled={!speechSupported}
                  onClick={() => void pronounce(text)}
                >
                  <Icon name="volume" />
                </button>
                <button
                  className={`quiet-button ${card.starred ? 'is-pinned' : ''}`}
                  disabled={saving}
                  aria-pressed={!!card.starred}
                  aria-label={`Đánh dấu ${card.term}`}
                  onClick={() => void toggle(index)}
                >
                  <Icon name="star" />
                </button>
              </div>
              {card.imageUrl && (
                <img src={card.imageUrl} loading="lazy" alt={card.term} />
              )}
            </article>
          ))}
        </div>
        {!visible.length && (
          <p className="library-empty">
            Không có thuật ngữ phù hợp. Hãy thử từ khóa hoặc bộ lọc khác.
          </p>
        )}
      </section>
      <SetRenameDialog
        open={action === 'rename'}
        setId={set.id}
        title={title}
        onClose={() => setAction(null)}
        onSaved={setTitle}
      />
      <ConfirmDeleteSetDialog
        open={action === 'delete'}
        title={title}
        cardCount={cards.length}
        onClose={() => setAction(null)}
        onConfirm={async () => {
          await api.removeSet(set.id)
          navigate('/', { replace: true })
        }}
      />
    </div>
  )
}
