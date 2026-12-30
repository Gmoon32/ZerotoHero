import { StudyFrame, SessionSettings } from '../StudyFrame'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type { Flashcard } from '@zerotohero/shared'
import { ErrorScreen, Icon, LoadingScreen } from '../components'
import { useSet } from '../hooks'
import { saveProgress, shuffleArray } from '../utils'
import biteUrl from '../assets/sound/bite.mp3'
import collisionUrl from '../assets/sound/collision.wav'
import SnakeGame from '../games/SnakeGame'
import GamePreview from '../games/GamePreview'
import '../games/games.css'

/* ==================== Hằng số ==================== */

const MATCH_BEST_KEY = 'quizlet-match-best'
const MATCH_AUDIO_KEY = 'quizlet-match-audio'
const MATCH_PAIRS = 6

/* Định dạng giây kiểu Việt Nam: 1 chữ số thập phân, dấu phẩy (vd: 30,0 hoặc 63,2) */
const fmtSec = (sec: number) =>
  sec.toLocaleString('vi-VN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

/* ==================== Tiện ích ==================== */

/** Bỏ qua phím khi người dùng đang gõ vào ô nhập liệu */
function readBestTime(): number | null {
  try {
    const raw = localStorage.getItem(MATCH_BEST_KEY)
    const n = raw ? Number(raw) : NaN
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

function saveBestTime(sec: number): void {
  try {
    localStorage.setItem(MATCH_BEST_KEY, String(sec))
  } catch {
    /* bỏ qua khi localStorage không khả dụng */
  }
}

function readAudioPref(): boolean {
  try {
    const raw = localStorage.getItem(MATCH_AUDIO_KEY)
    return raw !== null ? raw === 'true' : true
  } catch {
    return true
  }
}

function saveAudioPref(enabled: boolean): void {
  try {
    localStorage.setItem(MATCH_AUDIO_KEY, String(enabled))
  } catch {
    /* bỏ qua khi localStorage không khả dụng */
  }
}

interface MatchCard {
  id: string
  pairId: number
  text: string
  isTerm: boolean
}

/** Chọn tối đa 6 cặp ngẫu nhiên, tạo 12 thẻ (hoặc ít hơn nếu tổng thẻ < 6) và trộn ngẫu nhiên */
function buildMatchCards(
  cards: Flashcard[],
  starredOnly: boolean = false,
): MatchCard[] {
  let pool = cards
  if (starredOnly) {
    const starred = cards.filter((c) => c.starred)
    if (starred.length >= 2) {
      pool = starred
    }
  }
  const picked = shuffleArray(pool).slice(0, MATCH_PAIRS)
  const all: MatchCard[] = []
  picked.forEach((card, i) => {
    all.push({ id: `t-${i}`, pairId: i, text: card.term, isTerm: true })
    all.push({ id: `d-${i}`, pairId: i, text: card.definition, isTerm: false })
  })
  return shuffleArray(all)
}

function ClassicMatch({
  setId,
  title,
  cards,
  onBackToHub,
}: {
  setId: string
  title: string
  cards: Flashcard[]
  onBackToHub?: () => void
}) {
  const [screen, setScreen] = useState<'start' | 'play' | 'win'>('start')
  const [starredOnly, setStarredOnly] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [audioEnabled, setAudioEnabled] = useState(readAudioPref)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  // HTML5 drag only works with a mouse / stylus; phones use tap-to-select instead.
  const [finePointer] = useState(
    () =>
      typeof window === 'undefined' ||
      !window.matchMedia ||
      window.matchMedia('(pointer: fine)').matches,
  )

  const [matchCards, setMatchCards] = useState<MatchCard[]>(() =>
    buildMatchCards(cards, false),
  )
  const [selected, setSelected] = useState<string[]>([])
  const [matched, setMatched] = useState<Set<string>>(new Set()) // đang hiệu ứng biến mất xanh lá
  const [removed, setRemoved] = useState<Set<string>>(new Set()) // đã biến mất khỏi bàn chơi
  const [mismatch, setMismatch] = useState<Set<string>>(new Set()) // đang rung đỏ ghép sai
  const [penalty, setPenalty] = useState(false) // badge +1.0s nhấp nháy
  const [elapsedMs, setElapsedMs] = useState(0)
  const [finalScore, setFinalScore] = useState(0)
  const [best, setBest] = useState<number | null>(readBestTime)
  const [isNewBest, setIsNewBest] = useState(false)

  const startRef = useRef(0)
  const matchedPairsRef = useRef(0)
  const lockRef = useRef(false)
  const timersRef = useRef<number[]>([])
  const dropdownRef = useRef<HTMLDivElement>(null)

  const biteAudioRef = useRef<HTMLAudioElement | null>(null)
  const collisionAudioRef = useRef<HTMLAudioElement | null>(null)

  const starredCount = useMemo(
    () => cards.filter((c) => c.starred).length,
    [cards],
  )

  // Đóng dropdown khi click ra ngoài
  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false)
      }
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [])

  /* Dọn dẹp timer khi unmount */
  useEffect(
    () => () => {
      timersRef.current.forEach((t) => window.clearTimeout(t))
    },
    [],
  )

  const later = (fn: () => void, ms: number) => {
    const t = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t)
      fn()
    }, ms)
    timersRef.current.push(t)
  }

  const playMatchSound = useCallback(() => {
    if (!audioEnabled) return
    try {
      if (!biteAudioRef.current) {
        biteAudioRef.current = new Audio(biteUrl)
        biteAudioRef.current.volume = 0.6
      }
      biteAudioRef.current.currentTime = 0
      biteAudioRef.current.play().catch(() => {})
    } catch {}
  }, [audioEnabled])

  const playMismatchSound = useCallback(() => {
    if (!audioEnabled) return
    try {
      if (!collisionAudioRef.current) {
        collisionAudioRef.current = new Audio(collisionUrl)
        collisionAudioRef.current.volume = 0.7
      }
      collisionAudioRef.current.currentTime = 0
      collisionAudioRef.current.play().catch(() => {})
    } catch {}
  }, [audioEnabled])

  /* Đồng hồ bấm giờ: chỉ chạy khi đang chơi, cập nhật mỗi 100ms */
  useEffect(() => {
    if (screen !== 'play') return
    startRef.current = Date.now()
    const t = window.setInterval(() => {
      setElapsedMs(Date.now() - startRef.current)
    }, 100)
    return () => window.clearInterval(t)
  }, [screen])

  const begin = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t))
    timersRef.current = []
    const newCards = buildMatchCards(cards, starredOnly)
    setMatchCards(newCards)
    setSelected([])
    setMatched(new Set())
    setRemoved(new Set())
    setMismatch(new Set())
    setPenalty(false)
    setElapsedMs(0)
    setFinalScore(0)
    setIsNewBest(false)
    matchedPairsRef.current = 0
    lockRef.current = false
    setScreen('play')
  }

  const finish = () => {
    const score = Math.ceil((Date.now() - startRef.current) / 100) / 10
    setFinalScore(score)
    const rounded = Math.round(score * 10) / 10
    const prev = readBestTime()
    if (prev === null || rounded < prev) {
      saveBestTime(rounded)
      setBest(rounded)
      setIsNewBest(true)
    } else {
      setIsNewBest(false)
    }
    saveProgress(setId, { match: { done: totalPairs, total: totalPairs } })
    setScreen('win')
  }

  const totalPairs = matchCards.length / 2

  const handlePair = (firstId: string, secondId: string) => {
    const firstCard = matchCards.find((c) => c.id === firstId)
    const secondCard = matchCards.find((c) => c.id === secondId)
    if (!firstCard || !secondCard) return

    if (
      firstCard.pairId === secondCard.pairId &&
      firstCard.isTerm !== secondCard.isTerm
    ) {
      // Ghép ĐÚNG -> màu xanh mint, co nhỏ biến mất mượt mà (không phát âm thanh)
      const nextMatched = new Set(matched)
      nextMatched.add(firstId)
      nextMatched.add(secondId)
      setMatched(nextMatched)
      setSelected([])

      matchedPairsRef.current += 1
      if (matchedPairsRef.current >= totalPairs) {
        later(finish, 400)
      } else {
        later(() => {
          setRemoved((prev) => {
            const next = new Set(prev)
            next.add(firstId)
            next.add(secondId)
            return next
          })
        }, 300)
      }
    } else {
      // Ghép SAI -> viền đỏ cam, rung lắc, phạt +1.0 giây vào đồng hồ (không phát âm thanh)
      lockRef.current = true
      startRef.current -= 1000 // phạt đẩy lùi mốc thời gian 1 giây
      setPenalty(true)
      const nextMismatch = new Set(mismatch)
      nextMismatch.add(firstId)
      nextMismatch.add(secondId)
      setSelected([])
      setMismatch(nextMismatch)
      later(() => setPenalty(false), 800)
      later(() => {
        setMismatch((prev) => {
          const next = new Set(prev)
          next.delete(firstId)
          next.delete(secondId)
          return next
        })
        lockRef.current = false
      }, 500)
    }
  }

  const handleCardClick = (card: MatchCard) => {
    if (screen !== 'play' || lockRef.current) return
    if (matched.has(card.id) || removed.has(card.id)) return

    if (selected.length === 0) {
      setSelected([card.id])
      return
    }

    if (selected.length === 1) {
      if (selected[0] === card.id) {
        // Nhấp lại vào thẻ đã chọn -> bỏ chọn
        setSelected([])
        return
      }
      setSelected([selected[0], card.id])
      handlePair(selected[0], card.id)
    }
  }

  const handleDragStart = (e: React.DragEvent, cardId: string) => {
    if (screen !== 'play' || lockRef.current) return
    e.dataTransfer.setData('text/plain', cardId)
    e.dataTransfer.effectAllowed = 'move'
    if (!selected.includes(cardId)) {
      setSelected([cardId])
    }
  }

  const handleDrop = (e: React.DragEvent, targetCardId: string) => {
    e.preventDefault()
    const sourceCardId = e.dataTransfer.getData('text/plain')
    if (sourceCardId && sourceCardId !== targetCardId) {
      handlePair(sourceCardId, targetCardId)
    }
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
      aside={
        <>
          <p className="eyebrow">THỜI GIAN</p>
          <div className="result-number">
            {fmtSec(screen === 'win' ? finalScore : elapsedMs / 1000)}
            <small> giây</small>
          </div>
          <p>Kỷ lục: {best === null ? 'Chưa có' : fmtSec(best) + ' giây'}</p>
        </>
      }
      mobileSummary={
        <span>
          Kỷ lục
          <strong>{best === null ? 'Chưa có' : `${fmtSec(best)} giây`}</strong>
        </span>
      }
    >
      <div className="desk-section-heading">
        <div>
          <p className="eyebrow">KẾT NỐI KIẾN THỨC</p>
          <h2>Tìm một nửa còn lại.</h2>
        </div>
        <button className="quiet-button" onClick={onBackToHub}>
          <Icon name="arrow-left" /> Chọn mini game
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
            Chỉ từ đánh dấu (cần ít nhất 2)
          </label>
          <label>
            <input
              type="checkbox"
              checked={audioEnabled}
              onChange={(e) => {
                setAudioEnabled(e.target.checked)
                saveAudioPref(e.target.checked)
              }}
            />{' '}
            Âm thanh
          </label>
        </SessionSettings>
      )}
      {screen === 'start' ? (
        <div className="desk-result animate-desk-enter">
          <div className="match-illustration">
            <span>từ</span>
            <span>nghĩa</span>
          </div>
          <p className="eyebrow">GHÉP THẺ</p>
          <h2>
            Hai mảnh ghép.
            <br />
            <em>Một kết nối mới.</em>
          </h2>
          <p>
            {finePointer
              ? 'Chọn hoặc kéo một thuật ngữ vào nghĩa tương ứng.'
              : 'Chạm một thuật ngữ, rồi chạm nghĩa tương ứng.'}
            <br />
            Ghép sai sẽ cộng thêm một giây.
          </p>
          <button className="primary-button" onClick={begin}>
            Bắt đầu ghép <Icon name="arrow-right" />
          </button>
        </div>
      ) : screen === 'win' ? (
        <div className="desk-result animate-desk-enter">
          <p className="eyebrow">
            HOÀN THÀNH · {isNewBest ? 'KỶ LỤC MỚI' : 'LÀM TỐT LẮM'}
          </p>
          <h2>
            Mọi thứ đã
            <br />
            <em>kết nối với nhau.</em>
          </h2>
          <div className="result-number">
            {fmtSec(finalScore)}
            <small> giây</small>
          </div>
          <button className="primary-button" onClick={begin}>
            Chơi một vòng nữa
          </button>
        </div>
      ) : (
        <>
          <div className="desk-section-heading">
            <p className="library-count">
              {removed.size / 2} / {totalPairs} cặp đã ghép
            </p>
            <span className="desk-counter">
              {fmtSec(elapsedMs / 1000)}s {penalty && '+1s'}
            </span>
          </div>
          <div className="match-board">
            {matchCards.map((card) => (
              <button
                key={card.id}
                draggable={finePointer && !removed.has(card.id)}
                onDragStart={
                  finePointer ? (e) => handleDragStart(e, card.id) : undefined
                }
                onDragOver={finePointer ? (e) => e.preventDefault() : undefined}
                onDrop={finePointer ? (e) => handleDrop(e, card.id) : undefined}
                onClick={() => handleCardClick(card)}
                disabled={removed.has(card.id)}
                aria-pressed={selected.includes(card.id)}
                className={`match-tile ${card.isTerm ? 'term-tile' : 'definition-tile'} ${selected.includes(card.id) ? 'is-selected' : ''} ${mismatch.has(card.id) ? 'is-wrong animate-desk-shake' : ''} ${matched.has(card.id) ? 'is-matched' : ''} ${removed.has(card.id) ? 'is-removed' : ''}`}
              >
                <small>{card.isTerm ? 'THUẬT NGỮ' : 'ĐỊNH NGHĨA'}</small>
                {card.text}
              </button>
            ))}
          </div>
          <p className="library-footnote">
            {finePointer
              ? 'Chọn hai thẻ hoặc kéo và thả để ghép.'
              : 'Chạm hai thẻ để ghép cặp.'}
          </p>
        </>
      )}
    </StudyFrame>
  )
}

/* ==================== Trò chơi 2: Rắn Săn Mồi ==================== */

function GameHub({
  setId,
  title,
  cards,
}: {
  setId: string
  title: string
  cards: Flashcard[]
}) {
  const [params, setParams] = useSearchParams()
  const game = params.get('game')
  const back = () => setParams({}, { replace: true })
  const canPlaySnake = cards.some(
    (card) => card.term.trim() && card.definition.trim(),
  )
  if (game === 'match' && cards.length) {
    return (
      <ClassicMatch
        setId={setId}
        title={title}
        cards={cards}
        onBackToHub={back}
      />
    )
  }
  if (game === 'snake' && canPlaySnake) {
    return (
      <StudyFrame
        setId={setId}
        title={title}
        actions={
          <button className="quiet-button" onClick={back}>
            <Icon name="arrow-left" /> Chọn mini game
          </button>
        }
      >
        <SnakeGame cards={cards} setId={setId} />
      </StudyFrame>
    )
  }
  return (
    <StudyFrame
      setId={setId}
      title={title}
      aside={
        <>
          <p className="eyebrow">CHƠI ĐỂ NHỚ LÂU</p>
          <p>
            Một chút thử thách.
            <br />
            Một chút thư giãn.
            <br />
            Từ vựng vẫn ở đây.
          </p>
        </>
      }
    >
      <section className="game-hub" aria-labelledby="game-hub-title">
        <header className="game-hub-heading">
          <div>
            <p className="eyebrow">GÓC MINI GAME · 02 TRÒ CHƠI</p>
            <h2 id="game-hub-title">
              Đổi nhịp học.
              <br />
              <em>Thêm chút niềm vui.</em>
            </h2>
          </div>
          <p>
            Chọn một trò chơi.
            <br />
            Mang theo {cards.length} từ vựng của bạn.
          </p>
        </header>
        {!cards.length && (
          <p role="status" className="answer-feedback">
            Học phần chưa có thẻ. Thêm từ vựng để bắt đầu chơi.
          </p>
        )}
        <div className="game-choices">
          <button
            className="game-choice animate-desk-enter"
            disabled={!cards.length}
            onClick={() => setParams({ game: 'match' })}
          >
            <GamePreview kind="match" />
            <div className="game-choice-copy">
              <span className="game-genre">01 · KẾT NỐI & PHẢN XẠ</span>
              <h3>Ghép thẻ</h3>
              <p>
                Tìm đúng cặp từ và nghĩa.
                <br />
                Chinh phục kỷ lục của chính mình.
              </p>
              <span className="game-choice-cta">
                Chơi ghép thẻ <Icon name="arrow-right" />
              </span>
            </div>
          </button>
          <button
            className="game-choice snake-choice animate-desk-enter"
            disabled={!canPlaySnake}
            onClick={() => setParams({ game: 'snake' })}
          >
            <GamePreview kind="snake" />
            <div className="game-choice-copy">
              <span className="game-genre">02 · KHÉO LÉO & TRÍ NHỚ</span>
              <h3>Rắn săn từ</h3>
              <p>
                Săn táo xanh, đón táo vàng.
                <br />
                Nhớ đúng từ để nhận điểm thưởng.
              </p>
              <span className="game-choice-cta">
                Chơi rắn săn từ <Icon name="arrow-right" />
              </span>
            </div>
          </button>
        </div>
        <p className="game-hub-footnote">
          <Icon name="book" /> Dùng từ trong học phần này · Chơi ngoại tuyến ·
          Không giới hạn lượt chơi
        </p>
      </section>
    </StudyFrame>
  )
}

/* ==================== Trang Ghép Thẻ (MatchPage) ==================== */

export default function MatchPage() {
  const { id = '' } = useParams()
  const state = useSet(id)

  if (state.status === 'loading')
    return <LoadingScreen label="Đang mở góc mini game…" />
  if (state.status === 'error' || state.status === 'notfound')
    return (
      <ErrorScreen message="Không thể tải bộ thẻ này. Có thể nó đã bị xóa." />
    )

  return (
    <div className="w-full flex-1 flex flex-col">
      <GameHub
        key={state.set.id}
        setId={state.set.id}
        title={state.set.title}
        cards={state.set.cards}
      />
    </div>
  )
}
