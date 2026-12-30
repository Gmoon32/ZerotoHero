import {
  StudyFrame,
  SessionSettings,
  pronounce,
  useSpeechCapability,
  cancelSpeech,
} from '../StudyFrame'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Flashcard } from '@zerotohero/shared'
import { ErrorScreen, Icon, LoadingScreen } from '../components'
import { useSet } from '../hooks'
import { displayTitle, saveProgress, shuffleArray } from '../utils'

export type LearnType = 'mcq' | 'written'
export type AnswerWith = 'term' | 'definition' | 'both'

interface Session {
  queue: Flashcard[]
  index: number
}

interface WrittenRecord {
  card: Flashcard
  userAnswer: string
  isCorrect: boolean
  revealed?: boolean
}

/**
 * Thuật toán so sánh đáp án từ vựng thông minh:
 * - Không phân biệt chữ hoa, chữ thường
 * - Bỏ qua khoảng trắng thừa ở đầu, cuối và giữa các từ
 * - Bỏ dấu câu ở các mép chuỗi (. , ; ! ?)
 * - Hỗ trợ nhiều đáp án phân tách bởi /, ;, hoặc dấu phẩy
 * - Bỏ qua phần chú thích từ loại trong ngoặc đơn như (v), (n), (adj)
 * - Hỗ trợ động từ có hoặc không có tiền tố "to "
 */
export function checkVocabularyMatch(
  userInput: string,
  correctTerm: string,
): boolean {
  const cleanInput = userInput.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!cleanInput) return false
  const cleanTerm = correctTerm.trim().toLowerCase().replace(/\s+/g, ' ')
  if (cleanInput === cleanTerm) return true

  const stripPunct = (s: string) => s.replace(/^[.,;:!?\s]+|[.,;:!?\s]+$/g, '')
  if (stripPunct(cleanInput) === stripPunct(cleanTerm)) return true

  const candidates: string[] = [cleanTerm]
  const parts = correctTerm
    .split(/[/;,]/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
  if (parts.length > 1) {
    candidates.push(...parts)
  }

  const withoutParens = correctTerm
    .replace(/\s*\([^)]*\)/g, '')
    .trim()
    .toLowerCase()
  if (withoutParens && withoutParens !== cleanTerm) {
    candidates.push(withoutParens)
    const subParts = withoutParens
      .split(/[/;,]/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean)
    candidates.push(...subParts)
  }

  for (const cand of [...candidates]) {
    if (cand.startsWith('to ')) {
      candidates.push(cand.slice(3).trim())
    }
  }

  const inputNorm = cleanInput.startsWith('to ')
    ? cleanInput.slice(3).trim()
    : cleanInput
  for (const c of candidates) {
    const cNorm = c.startsWith('to ') ? c.slice(3).trim() : c
    if (stripPunct(inputNorm) === stripPunct(cNorm)) return true
    if (stripPunct(cleanInput) === stripPunct(c)) return true
  }

  return false
}

function speakWord(text: string) {
  pronounce(text)
}

export default function Learn() {
  const { id } = useParams<{ id: string }>()
  const load = useSet(id)

  if (load.status === 'loading')
    return <LoadingScreen label="Đang chuẩn bị bài học…" />
  if (load.status === 'error')
    return <ErrorScreen message="Không thể tải bộ thẻ này." />
  if (load.status === 'notfound')
    return (
      <ErrorScreen message="Không tìm thấy bộ học này. Có thể nó đã bị xóa." />
    )

  return (
    <LearnView
      key={load.set.id}
      setId={load.set.id}
      cards={load.set.cards}
      title={load.set.title}
    />
  )
}

function LearnView({
  setId,
  cards,
  title,
}: {
  setId: string
  cards: Flashcard[]
  title: string
}) {
  const [learnType, setLearnType] = useState<LearnType>('mcq')
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [answerWith, setAnswerWith] = useState<AnswerWith>('both')
  const [trackProgress, setTrackProgress] = useState(true)
  const [starredOnly, setStarredOnly] = useState(false)
  const [starNote, setStarNote] = useState(false)
  const starTimer = useRef<number | null>(null)
  const [resetKey, setResetKey] = useState(0)

  const showStarNote = () => {
    setStarNote(true)
    if (starTimer.current) window.clearTimeout(starTimer.current)
    starTimer.current = window.setTimeout(() => setStarNote(false), 2500)
  }

  useEffect(() => {
    return () => {
      if (starTimer.current) window.clearTimeout(starTimer.current)
      cancelSpeech()
    }
  }, [])

  const handleRestart = () => {
    if (starredOnly && cards.filter((c) => c.starred).length === 0) {
      showStarNote()
      return
    }
    setStarNote(false)
    setResetKey((k) => k + 1)
  }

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
    >
      <div className="desk-section-heading">
        <div>
          <p className="eyebrow">GHI NHỚ CHỦ ĐỘNG</p>
          <h2>Thử điều bạn nhớ.</h2>
        </div>
      </div>
      <div className="desk-switch" role="tablist" aria-label="Cách học">
        <button
          role="tab"
          aria-selected={learnType === 'mcq'}
          onClick={() => setLearnType('mcq')}
        >
          Trắc nghiệm
        </button>
        <button
          role="tab"
          aria-selected={learnType === 'written'}
          onClick={() => setLearnType('written')}
        >
          Luyện viết
        </button>
      </div>
      {optionsOpen && (
        <SessionSettings onClose={() => setOptionsOpen(false)}>
          <label>
            <input
              type="checkbox"
              checked={starredOnly}
              onChange={(e) => setStarredOnly(e.target.checked)}
            />{' '}
            Chỉ từ đã đánh dấu
          </label>
          <label>
            <input
              type="checkbox"
              checked={trackProgress}
              onChange={(e) => setTrackProgress(e.target.checked)}
            />{' '}
            Theo dõi tiến độ
          </label>
          <label>
            Trả lời bằng
            <select
              value={answerWith}
              onChange={(e) => setAnswerWith(e.target.value as AnswerWith)}
            >
              <option value="term">Thuật ngữ</option>
              <option value="definition">Định nghĩa</option>
              <option value="both">Cả hai</option>
            </select>
          </label>
          <button className="quiet-button" onClick={handleRestart}>
            Bắt đầu lại
          </button>
        </SessionSettings>
      )}
      {learnType === 'mcq' ? (
        <McqLearnSession
          key={`mcq-${resetKey}`}
          setId={setId}
          cards={cards}
          title={title}
          answerWith={answerWith}
          trackProgress={trackProgress}
          starredOnly={starredOnly}
          optionsOpen={optionsOpen}
          onOpenOptions={() => setOptionsOpen(true)}
          onRestart={handleRestart}
          onSwitchToWritten={() => setLearnType('written')}
        />
      ) : (
        <WrittenLearnSession
          key={`written-${resetKey}`}
          setId={setId}
          cards={cards}
          title={title}
          trackProgress={trackProgress}
          starredOnly={starredOnly}
          optionsOpen={optionsOpen}
          onOpenOptions={() => setOptionsOpen(true)}
          onRestart={handleRestart}
          onSwitchToMcq={() => setLearnType('mcq')}
        />
      )}
    </StudyFrame>
  )
}

/* =========================================================================
 * 1. CHẾ ĐỘ LUYỆN VIẾT / KIỂM TRA TỪ VỰNG (VOCABULARY TEST)
 * ========================================================================= */

function WrittenLearnSession({
  setId,
  cards,
  title,
  trackProgress,
  starredOnly,
  optionsOpen,
  onOpenOptions,
  onRestart,
  onSwitchToMcq,
}: {
  setId: string
  cards: Flashcard[]
  title: string
  trackProgress: boolean
  starredOnly: boolean
  optionsOpen: boolean
  onOpenOptions: () => void
  onRestart: () => void
  onSwitchToMcq: () => void
}) {
  const initialPool = useMemo(() => {
    const filtered = starredOnly ? cards.filter((c) => c.starred) : cards
    return shuffleArray(filtered.length > 0 ? filtered : cards)
  }, [cards, starredOnly])

  const [pool, setPool] = useState<Flashcard[]>(initialPool)
  const [started, setStarted] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [inputVal, setInputVal] = useState('')
  const [isWaiting, setIsWaiting] = useState(false)
  const [isCorrect, setIsCorrect] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [emptyWarning, setEmptyWarning] = useState(false)
  const [records, setRecords] = useState<WrittenRecord[]>([])
  const { available: speechSupported, message: speechMessage } = useSpeechCapability()

  const inputRef = useRef<HTMLInputElement>(null)
  const progressInit = useRef(true)

  const currentCard = pool[currentIndex]
  const isFinished = started && currentIndex >= pool.length

  const correctRecords = useMemo(
    () => records.filter((r) => r.isCorrect),
    [records],
  )
  const wrongRecords = useMemo(
    () => records.filter((r) => !r.isCorrect),
    [records],
  )

  // Lưu tiến độ khi trả lời đúng
  useEffect(() => {
    if (progressInit.current) {
      progressInit.current = false
      return
    }
    if (trackProgress && pool.length > 0) {
      saveProgress(setId, {
        learn: { known: correctRecords.length, total: pool.length },
      })
    }
  }, [correctRecords.length, pool.length, setId, trackProgress])

  // Tự động focus vào ô Input khi sang câu mới
  useEffect(() => {
    if (started && !isFinished && !isWaiting) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus()
      }, 50)
      return () => window.clearTimeout(timer)
    }
  }, [started, currentIndex, isFinished, isWaiting])

  // Xử lý gửi đáp án để chấm điểm
  const handleCheck = useCallback(() => {
    if (isWaiting || !currentCard) return
    const trimmed = inputVal.trim()
    if (!trimmed) {
      setEmptyWarning(true)
      inputRef.current?.focus()
      return
    }

    setEmptyWarning(false)
    const matched = checkVocabularyMatch(trimmed, currentCard.term)
    setIsCorrect(matched)
    setRevealed(false)
    setIsWaiting(true)

    setRecords((prev) => [
      ...prev,
      {
        card: currentCard,
        userAnswer: trimmed,
        isCorrect: matched,
      },
    ])
  }, [isWaiting, currentCard, inputVal])

  // Xử lý khi nhấn "Bạn không biết?" (bỏ qua câu hỏi)
  const handleGiveUp = useCallback(() => {
    if (isWaiting || !currentCard) return
    setEmptyWarning(false)
    setIsCorrect(false)
    setRevealed(true)
    setIsWaiting(true)

    setRecords((prev) => [
      ...prev,
      {
        card: currentCard,
        userAnswer: inputVal.trim(),
        isCorrect: false,
        revealed: true,
      },
    ])
  }, [isWaiting, currentCard, inputVal])

  // Chuyển sang câu hỏi tiếp theo
  const advanceNext = useCallback(() => {
    setIsWaiting(false)
    setInputVal('')
    setIsCorrect(false)
    setRevealed(false)
    setEmptyWarning(false)
    setCurrentIndex((i) => i + 1)
  }, [])

  // Phím tắt toàn cục cho Luyện viết
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (optionsOpen) return
      if (
        (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
      )
        return

      // Khi đang hiển thị kết quả (isWaiting), nhấn Enter để chuyển sang câu kế
      if (isWaiting && e.key === 'Enter') {
        e.preventDefault()
        advanceNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [optionsOpen, isWaiting, advanceNext])

  // Bắt đầu lại toàn bộ
  const restartAll = () => {
    const nextPool = shuffleArray(
      starredOnly ? cards.filter((c) => c.starred) : cards,
    )
    setPool(nextPool.length > 0 ? nextPool : shuffleArray(cards))
    setCurrentIndex(0)
    setInputVal('')
    setIsWaiting(false)
    setIsCorrect(false)
    setRevealed(false)
    setEmptyWarning(false)
    setRecords([])
    setStarted(true)
  }

  // Chỉ làm lại các từ đã trả lời sai
  const retryWrongOnly = () => {
    if (wrongRecords.length === 0) return
    const wrongCards = wrongRecords.map((r) => r.card)
    setPool(shuffleArray(wrongCards))
    setCurrentIndex(0)
    setInputVal('')
    setIsWaiting(false)
    setIsCorrect(false)
    setRevealed(false)
    setEmptyWarning(false)
    setRecords([])
    setStarted(true)
  }

  /* -------------------------------------------------------------
   * A. MÀN HÌNH BẮT ĐẦU (START SCREEN)
   * ------------------------------------------------------------- */
  if (!started) {
    return (
      <div className="desk-result animate-desk-enter">
        <p className="eyebrow">LUYỆN VIẾT · {pool.length} THUẬT NGỮ</p>
        <h2>
          Để trí nhớ
          <br />
          <em>tự lên tiếng.</em>
        </h2>
        <p>
          Đọc nghĩa, nhớ lại từ và gõ câu trả lời của bạn.
          <br />
          Enter để kiểm tra. Mỗi lần thử là một lần học.
        </p>
        <button
          className="primary-button"
          disabled={!pool.length}
          onClick={() => setStarted(true)}
        >
          Bắt đầu luyện viết <Icon name="arrow-right" />
        </button>
      </div>
    )
  }

  /* -------------------------------------------------------------
   * D. MÀN HÌNH KẾT QUẢ (RESULT SCREEN)
   * ------------------------------------------------------------- */
  if (isFinished) {
    const totalCount = pool.length
    const correctCount = correctRecords.length
    const wrongCount = wrongRecords.length
    const accuracy =
      totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0

    return (
      <div className="desk-result animate-desk-enter">
        <p className="eyebrow">KẾT QUẢ LUYỆN VIẾT</p>
        <h2>
          Một lần luyện,
          <br />
          <em>một lần nhớ sâu.</em>
        </h2>
        <div className="result-number">
          {correctRecords.length}
          <small> / {pool.length} câu đúng</small>
        </div>
        <p>{wrongRecords.length} từ cần luyện thêm.</p>
        <div className="desk-actions">
          <button
            className="primary-button"
            disabled={!wrongRecords.length}
            onClick={retryWrongOnly}
          >
            Luyện lại từ sai
          </button>
          <button className="quiet-button" onClick={restartAll}>
            Làm lại tất cả
          </button>
        </div>
        <div className="result-review">
          {wrongRecords.map((r, i) => (
            <div key={i}>
              <strong>{r.card.term}</strong>
              <span>{r.card.definition}</span>
              <button
                className="quiet-button"
                disabled={!speechSupported}
                title={
                  speechSupported
                    ? 'Nghe lại cách phát âm'
                    : (speechMessage || 'Thiết bị không hỗ trợ phát âm')
                }
                onClick={() => speakWord(r.card.term)}
              >
                Nghe lại
              </button>
            </div>
          ))}
        </div>
      </div>
    )
  }

  /* -------------------------------------------------------------
   * B. MÀN HÌNH LÀM BÀI (PRACTICE SCREEN) & C. PHẢN HỒI
   * ------------------------------------------------------------- */
  return (
    <div className="desk-session">
      <div className="desk-progress">
        <i
          style={{
            width: `${pool.length ? (currentIndex / pool.length) * 100 : 0}%`,
          }}
        />
      </div>
      <div className="question-sheet animate-desk-enter" key={currentIndex}>
        <div className="paper-toolbar">
          <p className="eyebrow">VIẾT THUẬT NGỮ TƯƠNG ỨNG</p>
          <span className="desk-counter">
            {currentIndex + 1} / {pool.length}
          </span>
        </div>
        <h3>{currentCard.definition}</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            isWaiting ? advanceNext() : handleCheck()
          }}
        >
          <label className="eyebrow" htmlFor="written-answer">
            CÂU TRẢ LỜI CỦA BẠN
          </label>
          <input
            id="written-answer"
            ref={inputRef}
            className="desk-input"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={inputVal}
            readOnly={isWaiting}
            onChange={(e) => {
              setInputVal(e.target.value)
              setEmptyWarning(false)
            }}
            placeholder="Nhập từ bạn nhớ…"
            aria-invalid={emptyWarning || (isWaiting && !isCorrect)}
          />
          {emptyWarning && (
            <p role="alert">Hãy nhập câu trả lời trước khi kiểm tra.</p>
          )}
          {isWaiting && (
            <div
              className={`answer-feedback ${isCorrect ? 'is-correct' : 'is-wrong'}`}
              role="status"
            >
              <strong>
                {isCorrect
                  ? 'Chính xác. Bạn đã nhớ!'
                  : 'Gặp lại từ này một lần nữa.'}
              </strong>
              <p>{currentCard.term}</p>
              <button
                type="button"
                className="quiet-button"
                disabled={!speechSupported}
                title={
                  speechSupported
                    ? 'Nghe cách phát âm'
                    : (speechMessage || 'Thiết bị không hỗ trợ phát âm')
                }
                onClick={() => speakWord(currentCard.term)}
              >
                Nghe phát âm
              </button>
            </div>
          )}
          <div className="desk-answer-actions">
            <button
              type="button"
              className="quiet-button"
              disabled={isWaiting}
              onClick={handleGiveUp}
            >
              Chưa nhớ từ này
            </button>
            <button className="primary-button" type="submit">
              {isWaiting ? 'Tiếp tục' : 'Kiểm tra'} <Icon name="arrow-right" />
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/* =========================================================================
 * 2. CHẾ ĐỘ TRẮC NGHIỆM (MULTIPLE CHOICE QUESTION - MCQ)
 * ========================================================================= */

function McqLearnSession({
  setId,
  cards,
  title,
  answerWith,
  trackProgress,
  starredOnly,
  optionsOpen,
  onOpenOptions,
  onRestart,
  onSwitchToWritten,
}: {
  setId: string
  cards: Flashcard[]
  title: string
  answerWith: AnswerWith
  trackProgress: boolean
  starredOnly: boolean
  optionsOpen: boolean
  onOpenOptions: () => void
  onRestart: () => void
  onSwitchToWritten: () => void
}) {
  const initialPool = useMemo(() => {
    const pool = starredOnly ? cards.filter((c) => c.starred) : cards
    return pool.length > 0 ? pool : cards
  }, [cards, starredOnly])

  const [session, setSession] = useState<Session>(() => ({
    queue: shuffleArray(initialPool),
    index: 0,
  }))
  const [known, setKnown] = useState(0)
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [selectedOption, setSelectedOption] = useState<string | null>(null)
  const [isWaiting, setIsWaiting] = useState(false)
  const [lastWrong, setLastWrong] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const progressInit = useRef(true)

  const total = cards.length
  const current = session.queue[session.index]
  const done = session.queue.length === 0

  const keyOf = (c: Flashcard) => c.termId ?? c.term

  const markSeen = (c: Flashcard) => {
    setSeen((prev) => {
      if (prev.has(keyOf(c))) return prev
      const next = new Set(prev)
      next.add(keyOf(c))
      return next
    })
  }

  // Lưu tiến độ Học mỗi khi known thay đổi
  useEffect(() => {
    if (progressInit.current) {
      progressInit.current = false
      return
    }
    saveProgress(setId, { learn: { known, total } })
  }, [known, setId, total])

  const options = useMemo(() => {
    if (!current) return []
    const others = cards.filter((c) => keyOf(c) !== keyOf(current))
    const wrongOptions = shuffleArray(others).slice(0, 3)
    return shuffleArray([current, ...wrongOptions])
  }, [current, cards])

  const timerRef = useRef<number | null>(null)

  const advanceNext = useCallback((isCorrect: boolean) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (isCorrect) {
      setKnown((k) => k + 1)
      setSession((s) => {
        const queue = s.queue.filter((_, i) => i !== s.index)
        return { queue, index: Math.min(s.index, queue.length - 1) }
      })
    } else {
      setSession((s) => {
        const { queue, index } = s
        const card = queue[index]
        return {
          queue: [...queue.slice(0, index), ...queue.slice(index + 1), card],
          index,
        }
      })
    }
    setSelectedOption(null)
    setIsWaiting(false)
    setLastWrong(false)
    setRevealed(false)
  }, [])

  const handleSelect = useCallback(
    (option: Flashcard, viaHint = false) => {
      if (isWaiting || !current) return
      setSelectedOption(keyOf(option))
      setIsWaiting(true)
      markSeen(current)

      const isCorrect = keyOf(option) === keyOf(current)
      const isWrong = !isCorrect || viaHint
      setLastWrong(isWrong)
      setRevealed(isWrong)

      if (!isWrong) {
        timerRef.current = window.setTimeout(() => {
          advanceNext(true)
        }, 700)
      }
    },
    [isWaiting, current, advanceNext],
  )

  // Bàn phím số 1-4 để chọn đáp án trắc nghiệm
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (optionsOpen) return
      if (
        (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
      )
        return

      if (isWaiting && lastWrong) {
        e.preventDefault()
        advanceNext(false)
        return
      }

      if (!isWaiting) {
        const num = parseInt(e.key)
        if (num >= 1 && num <= options.length) {
          handleSelect(options[num - 1])
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isWaiting, lastWrong, options, optionsOpen, advanceNext, handleSelect])

  if (done) {
    return (
      <div className="desk-result animate-desk-enter">
        <p className="eyebrow">HOÀN THÀNH PHIÊN HỌC</p>
        <h2>
          Kiến thức đang
          <br />
          <em>ở lại cùng bạn.</em>
        </h2>
        <div className="result-number">
          {total}
          <small> thuật ngữ đã học</small>
        </div>
        <div className="desk-actions">
          <button className="primary-button" onClick={onRestart}>
            Học lại
          </button>
          <button className="quiet-button" onClick={onSwitchToWritten}>
            Thử luyện viết <Icon name="arrow-right" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="desk-session">
      <div className="desk-progress">
        <i style={{ width: `${total ? (known / total) * 100 : 0}%` }} />
      </div>
      <div
        className="question-sheet animate-desk-enter"
        key={`${session.queue.length}-${session.index}`}
      >
        <div className="paper-toolbar">
          <p className="eyebrow">CHỌN ĐÁP ÁN PHÙ HỢP</p>
          <span className="desk-counter">
            {known} / {total} đã nhớ
          </span>
        </div>
        <h3>{answerWith === 'term' ? current.term : current.definition}</h3>
        <div className="answer-stack">
          {options.map((option, i) => {
            const correct = keyOf(option) === keyOf(current)
            const picked = selectedOption === keyOf(option)
            return (
              <button
                key={keyOf(option)}
                className={`answer-option ${isWaiting && correct ? 'is-correct' : ''} ${isWaiting && picked && !correct ? 'is-wrong' : ''}`}
                disabled={isWaiting && !(lastWrong && correct)}
                onClick={() =>
                  isWaiting ? advanceNext(false) : handleSelect(option)
                }
              >
                <span>{i + 1}</span>
                {answerWith === 'term' ? option.definition : option.term}
                {isWaiting && correct && <Icon name="check" />}
              </button>
            )
          })}
        </div>
        <div className="desk-section-heading">
          <button
            className="quiet-button"
            disabled={isWaiting}
            onClick={() => {
              setRevealed(true)
              handleSelect(current, true)
            }}
          >
            Chưa nhớ từ này
          </button>
          <span className="eyebrow">PHÍM 1–4 ĐỂ CHỌN</span>
        </div>
        {isWaiting && (
          <p
            role="status"
            className={`answer-feedback ${lastWrong ? 'is-wrong' : 'is-correct'}`}
          >
            {lastWrong
              ? 'Chọn đáp án đúng để ghi nhớ và tiếp tục.'
              : 'Đúng rồi. Thêm một từ được nhớ.'}
          </p>
        )}
      </div>
    </div>
  )
}

const ANSWER_WITH_OPTIONS: { value: AnswerWith; label: string }[] = [
  { value: 'term', label: 'Thuật ngữ' },
  { value: 'definition', label: 'Định nghĩa' },
  { value: 'both', label: 'Cả hai' },
]
