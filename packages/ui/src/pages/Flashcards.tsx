import {
  StudyFrame,
  SessionSettings,
  pronounce,
  useSpeechCapability,
  cancelSpeech,
} from '../StudyFrame'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { Flashcard } from '@zerotohero/shared'
import { ErrorScreen, Icon, LoadingScreen } from '../components'
import { useSet } from '../hooks'
import { saveProgress, shuffleArray } from '../utils'
import { api } from '../api'
import FlashcardDeck from '../FlashcardDeck'
import type { DepartingCard } from '../FlashcardDeck'

/* ==================== Trang Flashcards ==================== */

export default function Flashcards() {
  const { id } = useParams<{ id: string }>()
  const load = useSet(id)

  if (load.status === 'loading')
    return <LoadingScreen label="Đang tải bộ thẻ…" />
  if (load.status === 'error')
    return <ErrorScreen message="Không thể tải bộ thẻ này." />
  if (load.status === 'notfound')
    return (
      <ErrorScreen message="Không tìm thấy bộ học này. Có thể nó đã bị xóa." />
    )

  return (
    <FlashcardsView
      key={load.set.id}
      setId={load.set.id}
      cards={load.set.cards}
      title={load.set.title}
    />
  )
}

/* ==================== FlashcardsView: Logic & State ==================== */

function FlashcardsView({
  setId,
  cards: initialCards,
  title,
}: {
  setId: string
  cards: Flashcard[]
  title: string
}) {
  // Bản sao local của cards — cho phép cập nhật optimistic khi gắn/bỏ sao thẻ
  const [cards, setCards] = useState<Flashcard[]>(initialCards)
  const [originalOrder] = useState<number[]>(() => cards.map((_, i) => i))
  const [order, setOrder] = useState<number[]>(() => cards.map((_, i) => i))
  const [idx, setIdx] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [shuffled, setShuffled] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // Card cũ đang bay ra (shuffle-out) khi chuyển thẻ + loại feedback (known/learning/nav) + hướng
  const [leaving, setLeaving] = useState<DepartingCard | null>(null)
  const { available: speechSupported, message: speechMessage } = useSpeechCapability()
  useEffect(() => () => cancelSpeech(), [])

  // Phân loại thẻ: Set chứa cardIndex gốc trong cards[]
  const [knownSet, setKnownSet] = useState<Set<number>>(new Set())
  const [learningSet, setLearningSet] = useState<Set<number>>(new Set())
  const [isRoundComplete, setIsRoundComplete] = useState(false)
  const [roundNumber, setRoundNumber] = useState(1)

  // Lịch sử thao tác (cho nút Hoàn tác chính xác)
  const [history, setHistory] = useState<
    {
      idx: number
      cardIndex: number
      wasKnown: boolean
      wasLearning: boolean
    }[]
  >([])

  const [optionsOpen, setOptionsOpen] = useState(false)
  const [trackProgress, setTrackProgress] = useState(true)
  const [starredOnly, setStarredOnly] = useState(false)
  const [frontSide, setFrontSide] = useState<'term' | 'definition'>('term')
  const toastTimer = useRef<number | null>(null)
  const leaveTimer = useRef<number | null>(null)
  const cardRotorRef = useRef<HTMLSpanElement>(null)
  const captureCardPose = useCallback(
    () =>
      cardRotorRef.current
        ? getComputedStyle(cardRotorRef.current).transform
        : undefined,
    [],
  )

  // Thứ tự chỉ gồm các thẻ được gắn sao (dùng khi bật "Chỉ học thuật ngữ có gắn sao")
  const starredOrder = useMemo(
    () => cards.map((_, i) => i).filter((i) => cards[i].starred),
    [cards],
  )

  const card = order[idx] !== undefined ? cards[order[idx]] : undefined

  const showToast = (msg: string) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2000)
  }

  // Điều hướng chuyển thẻ tự do khi tắt Theo dõi tiến độ (trackProgress = false)
  const go = useCallback(
    (step: number) => {
      const next = idx + step
      if (next < 0) return
      if (next >= order.length) {
        setIsRoundComplete(true)
        return
      }
      setLeaving({
        card: cards[order[idx]],
        kind: null,
        dir: step > 0 ? 1 : -1,
        transform: captureCardPose(),
        flipped,
        frontSide,
      })
      setIdx(next)
      setFlipped(false)
      saveProgress(setId, {
        flashcards: { done: next + 1, total: order.length },
      })
      if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
      leaveTimer.current = window.setTimeout(() => setLeaving(null), 500)
    },
    [cards, order, idx, setId, flipped, frontSide, captureCardPose],
  )

  // Xử lý khi bấm nút "Đã biết" (✓) hoặc phím mũi tên phải (→)
  const handleKnown = useCallback(() => {
    if (order.length === 0 || idx >= order.length) return
    const cardIndex = order[idx]
    const currentCard = cards[cardIndex]
    const wasKnown = knownSet.has(cardIndex)
    const wasLearning = learningSet.has(cardIndex)

    setKnownSet((prev) => new Set(prev).add(cardIndex))
    setLearningSet((prev) => {
      const next = new Set(prev)
      next.delete(cardIndex)
      return next
    })
    setHistory((h) => [...h, { idx, cardIndex, wasKnown, wasLearning }])

    // Overlay animation bay sang phải (màu xanh mint)
    setLeaving({
      card: currentCard,
      kind: 'known',
      dir: 1,
      flipped,
      frontSide,
      transform: captureCardPose(),
    })
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(() => setLeaving(null), 500)

    if (idx + 1 < order.length) {
      setIdx(idx + 1)
      setFlipped(false)
      saveProgress(setId, {
        flashcards: { done: idx + 2, total: order.length },
      })
    } else {
      setIsRoundComplete(true)
      setFlipped(false)
      saveProgress(setId, {
        flashcards: { done: order.length, total: order.length },
      })
    }
  }, [
    order,
    idx,
    cards,
    knownSet,
    learningSet,
    setId,
    flipped,
    frontSide,
    captureCardPose,
  ])

  // Xử lý khi bấm nút "Đang học" (X) hoặc phím mũi tên trái (←)
  const handleLearning = useCallback(() => {
    if (order.length === 0 || idx >= order.length) return
    const cardIndex = order[idx]
    const currentCard = cards[cardIndex]
    const wasKnown = knownSet.has(cardIndex)
    const wasLearning = learningSet.has(cardIndex)

    setLearningSet((prev) => new Set(prev).add(cardIndex))
    setKnownSet((prev) => {
      const next = new Set(prev)
      next.delete(cardIndex)
      return next
    })
    setHistory((h) => [...h, { idx, cardIndex, wasKnown, wasLearning }])

    // Overlay animation bay sang trái (màu cam sherbert)
    setLeaving({
      card: currentCard,
      kind: 'learning',
      transform: captureCardPose(),
      dir: -1,
      flipped,
      frontSide,
    })
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(() => setLeaving(null), 500)

    if (idx + 1 < order.length) {
      setIdx(idx + 1)
      setFlipped(false)
      saveProgress(setId, {
        flashcards: { done: idx + 2, total: order.length },
      })
    } else {
      setIsRoundComplete(true)
      setFlipped(false)
      saveProgress(setId, {
        flashcards: { done: order.length, total: order.length },
      })
    }
  }, [
    order,
    idx,
    cards,
    knownSet,
    learningSet,
    setId,
    flipped,
    frontSide,
    captureCardPose,
  ])

  // Nút Hoàn tác (Undo)
  const handleUndo = useCallback(() => {
    if (history.length === 0) return
    const last = history[history.length - 1]
    setHistory((h) => h.slice(0, -1))

    // Khôi phục trạng thái phân loại
    setKnownSet((prev) => {
      const next = new Set(prev)
      if (last.wasKnown) next.add(last.cardIndex)
      else next.delete(last.cardIndex)
      return next
    })
    setLearningSet((prev) => {
      const next = new Set(prev)
      if (last.wasLearning) next.add(last.cardIndex)
      else next.delete(last.cardIndex)
      return next
    })

    setIdx(last.idx)
    setIsRoundComplete(false)
    setFlipped(false)
    setLeaving(null)
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    saveProgress(setId, {
      flashcards: { done: last.idx + 1, total: order.length },
    })
  }, [history, setId, order.length])

  // Trộn thẻ
  const toggleShuffle = () => {
    if (!shuffled) {
      setOrder((prev) => {
        const current = prev[idx]
        const rest = prev.filter((_, i) => i !== idx)
        const shuffledRest = shuffleArray(rest)
        return [
          ...shuffledRest.slice(0, idx),
          current,
          ...shuffledRest.slice(idx),
        ]
      })
      setShuffled(true)
      showToast('Trộn thẻ đang BẬT')
    } else {
      setOrder(starredOnly ? starredOrder : originalOrder)
      setShuffled(false)
      setFlipped(false)
      showToast('Trộn thẻ đang TẮT')
    }
  }

  // Bắt đầu vòng học tiếp theo chỉ gồm các thẻ "Đang học"
  const handleStudyLearning = () => {
    const nextOrder = Array.from(learningSet)
    if (nextOrder.length === 0) return
    setOrder(nextOrder)
    setIdx(0)
    setFlipped(false)
    setIsRoundComplete(false)
    setHistory([])
    setRoundNumber((r) => r + 1)
    showToast(
      `Vòng ${roundNumber + 1}: Ôn tập ${nextOrder.length} thẻ đang học`,
    )
  }

  // Khởi động lại toàn bộ Thẻ ghi nhớ
  const handleRestart = () => {
    const initialOrder = starredOnly ? starredOrder : originalOrder
    setOrder(initialOrder)
    setIdx(0)
    setFlipped(false)
    setKnownSet(new Set())
    setLearningSet(new Set())
    setHistory([])
    setLeaving(null)
    setIsRoundComplete(false)
    setRoundNumber(1)
    saveProgress(setId, { flashcards: { done: 0, total: initialOrder.length } })
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    setOptionsOpen(false)
  }

  // Bật/tắt "Chỉ học thuật ngữ có gắn sao"
  const handleStarredOnlyChange = (v: boolean) => {
    if (v && starredOrder.length === 0) {
      showToast('Không có thẻ nào được gắn sao')
      return
    }
    setStarredOnly(v)
    const nextOrder = v ? starredOrder : originalOrder
    setOrder(nextOrder)
    setIdx(0)
    setFlipped(false)
    setShuffled(false)
    setKnownSet(new Set())
    setLearningSet(new Set())
    setHistory([])
    setLeaving(null)
    setIsRoundComplete(false)
    setRoundNumber(1)
    saveProgress(setId, {
      flashcards: { done: 0, total: nextOrder.length },
    })
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
  }

  // Gắn/bỏ sao thẻ theo index gốc trong cards[] — optimistic + persist fire-and-forget
  const toggleStarred = useCallback(
    (cardIndex: number) => {
      const next = !cards[cardIndex]?.starred
      setCards((prev) =>
        prev.map((c, i) => (i === cardIndex ? { ...c, starred: next } : c)),
      )
      api.updateCardStarred(setId, cardIndex, next).catch(() => {
        // Lỗi persist im lặng — UI đã cập nhật optimistic
      })
    },
    [cards, setId],
  )

  // Phím tắt:
  // - Khi Theo dõi tiến độ BẬT: ← để xếp vào Đang học (học tiếp từ sau), → nếu Đã biết (học tiếp từ sau)
  // - Khi Theo dõi tiến độ TẮT: ← lùi thẻ, → tiến thẻ
  // - Space: Lật thẻ
  // - S: Gắn/bỏ sao thẻ
  // - Ctrl+Z: Hoàn tác
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (optionsOpen) return
      if (
        (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
      )
        return

      if (e.code === 'Space') {
        e.preventDefault()
        if (!isRoundComplete) {
          setFlipped((f) => !f)
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (isRoundComplete) return
        if (trackProgress) {
          handleLearning()
        } else {
          go(-1)
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (isRoundComplete) return
        if (trackProgress) {
          handleKnown()
        } else {
          go(1)
        }
      } else if (
        (e.key === 's' || e.key === 'S') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault()
        if (isRoundComplete) return
        const cardIndex = order[idx]
        if (cardIndex !== undefined) toggleStarred(cardIndex)
      } else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        handleUndo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    optionsOpen,
    isRoundComplete,
    trackProgress,
    handleLearning,
    handleKnown,
    go,
    order,
    idx,
    toggleStarred,
    handleUndo,
  ])

  // Dọn timer toast + overlay khi unmount
  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    }
  }, [])

  return (
    <StudyFrame
      setId={setId}
      title={title}
      actions={
        <button
          className="quiet-button"
          onClick={() => setOptionsOpen(!optionsOpen)}
        >
          <Icon name="gear" /> Tùy chọn
        </button>
      }
      aside={
        <>
          <span className="eyebrow">VÒNG HỌC {roundNumber}</span>
          <div className="rail-stat">
            <strong>{knownSet.size}</strong> đã biết
          </div>
          <div className="rail-stat">
            <strong>{learningSet.size}</strong> cần ôn lại
          </div>
          <p>
            Space để lật thẻ.
            <br />← Cần ôn · → Đã biết
            <br />S đánh dấu · Ctrl Z hoàn tác
          </p>
        </>
      }
      mobileSummary={
        <>
          <span>
            <strong>{knownSet.size}</strong> đã biết
          </span>
          <span>
            <strong>{learningSet.size}</strong> cần ôn lại
          </span>
        </>
      }
    >
      {optionsOpen && (
        <SessionSettings onClose={() => setOptionsOpen(false)}>
          <label>
            <input
              type="checkbox"
              checked={trackProgress}
              onChange={(e) => setTrackProgress(e.target.checked)}
            />{' '}
            Theo dõi tiến độ
          </label>
          <label>
            <input
              type="checkbox"
              checked={starredOnly}
              onChange={(e) => handleStarredOnlyChange(e.target.checked)}
            />{' '}
            Chỉ từ đã đánh dấu
          </label>
          <label>
            Mặt trước
            <select
              value={frontSide}
              onChange={(e) =>
                setFrontSide(e.target.value as 'term' | 'definition')
              }
            >
              <option value="term">Thuật ngữ</option>
              <option value="definition">Định nghĩa</option>
            </select>
          </label>
          <button className="quiet-button" onClick={handleRestart}>
            Bắt đầu lại
          </button>
        </SessionSettings>
      )}
      {!cards.length ? (
        <div className="desk-result">
          <h2>Học phần chưa có thẻ.</h2>
        </div>
      ) : isRoundComplete ? (
        <div className="desk-result animate-desk-enter">
          <p className="eyebrow">KHÉP LẠI MỘT VÒNG HỌC</p>
          <h2>
            Bạn vừa tiến thêm
            <br />
            <em>một bước nhỏ.</em>
          </h2>
          <div className="result-number">
            {knownSet.size}
            <small> / {cards.length} đã biết</small>
          </div>
          <p>{learningSet.size} thuật ngữ cần gặp lại.</p>
          <div className="desk-actions">
            <button
              className="primary-button"
              onClick={handleStudyLearning}
              disabled={!learningSet.size}
            >
              Ôn từ chưa nhớ
            </button>
            <button className="quiet-button" onClick={handleRestart}>
              Học lại tất cả
            </button>
          </div>
        </div>
      ) : (
        card && (
          <>
            <div className="desk-section-heading">
              <div>
                <p className="eyebrow">THẺ GHI NHỚ</p>
                <h2>Gặp lại một ý tưởng.</h2>
              </div>
              <span className="desk-counter">
                {idx + 1} <span>/ {order.length}</span>
              </span>
            </div>
            <div className="desk-progress">
              <i style={{ width: `${(idx / order.length) * 100}%` }} />
            </div>
            <div className="paper-toolbar flash-toolbar">
              <span className="eyebrow">THẺ GHI NHỚ · SPACE ĐỂ LẬT</span>
              <div className="flash-toolbar-actions">
                <button
                  className="quiet-button"
                  aria-label={
                    speechSupported
                      ? 'Phát âm thuật ngữ'
                      : (speechMessage || 'Thiết bị không hỗ trợ phát âm')
                  }
                  title={
                    speechSupported
                      ? 'Phát âm thuật ngữ'
                      : (speechMessage || 'Thiết bị không hỗ trợ phát âm')
                  }
                  disabled={!speechSupported}
                  onClick={() => pronounce(card.term)}
                >
                  Nghe
                </button>
                <button
                  className="quiet-button"
                  aria-pressed={!!card.starred}
                  aria-label="Đánh dấu thẻ"
                  onClick={() => toggleStarred(order[idx])}
                >
                  <Icon name="star" />
                </button>
              </div>
            </div>
            <FlashcardDeck
              rotorRef={cardRotorRef}
              card={card}
              cardKey={`${roundNumber}-${order[idx]}-${frontSide}`}
              flipped={flipped}
              frontSide={frontSide}
              onFlip={() => setFlipped((f) => !f)}
              departing={leaving}
            />
            <div className="desk-answer-actions">
              <button onClick={trackProgress ? handleLearning : () => go(-1)}>
                <Icon name="arrow-left" />{' '}
                {trackProgress ? 'Cần ôn lại' : 'Thẻ trước'}
              </button>
              <button
                className="primary-button"
                onClick={trackProgress ? handleKnown : () => go(1)}
              >
                {trackProgress ? 'Đã nhớ' : 'Thẻ tiếp'}{' '}
                <Icon name="arrow-right" />
              </button>
            </div>
            <div className="desk-bottom-tools">
              <button
                className="quiet-button"
                disabled={!history.length}
                onClick={handleUndo}
              >
                Hoàn tác
              </button>
              <button
                className="quiet-button"
                aria-pressed={shuffled}
                onClick={toggleShuffle}
              >
                <Icon name="shuffle" />
                Trộn thẻ
              </button>
            </div>
          </>
        )
      )}
      {toast && <p role="status">{toast}</p>}
    </StudyFrame>
  )
}
