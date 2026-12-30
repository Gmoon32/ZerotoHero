import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Flashcard } from '@zerotohero/shared'
import { Icon } from '../components'
import { shuffleArray } from '../utils'
import {
  answerGold,
  COLUMNS,
  createSnake,
  GOLD_POINTS,
  GREEN_POINTS,
  GREENS_PER_GOLD,
  normalizeWord,
  resumeSnake,
  ROWS,
  STEP_MS,
  stepSnake,
  turnSnake,
  WRONG_PENALTY,
  type Direction,
  type SnakeState,
} from './snakeEngine'
import { CELL_SIZE, paintSnake } from './snakeCanvas'

const KEYS: Record<string, Direction> = {
  arrowup: 'up',
  w: 'up',
  arrowdown: 'down',
  s: 'down',
  arrowleft: 'left',
  a: 'left',
  arrowright: 'right',
  d: 'right',
}
function readBest(key: string) {
  try {
    const n = Number(localStorage.getItem(key))
    return Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

export default function SnakeGame({
  cards,
  setId,
}: {
  cards: Flashcard[]
  setId: string
}) {
  const words = useMemo(
    () => cards.filter((c) => c.term.trim() && c.definition.trim()),
    [cards],
  )
  const [game, setGame] = useState(createSnake)
  const live = useRef(game)
  const canvas = useRef<HTMLCanvasElement>(null)
  const bestKey = `zth-snake-v2-best-${setId}`
  const [best, setBest] = useState(() => readBest(bestKey))
  const [question, setQuestion] = useState<Flashcard | null>(null)
  const [answer, setAnswer] = useState('')
  const questionInput = useRef<HTMLInputElement>(null)
  const continueButton = useRef<HTMLButtonElement>(null)
  const questionBag = useRef<Flashcard[]>([])
  const lastQuestion = useRef<Flashcard | null>(null)
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  const commit = useCallback((next: SnakeState) => {
    live.current = next
    setGame(next)
  }, [])
  const pause = useCallback(() => {
    if (live.current.phase === 'running')
      commit({ ...live.current, phase: 'paused', queued: null })
  }, [commit])
  const steer = useCallback(
    (direction: Direction) => commit(turnSnake(live.current, direction)),
    [commit],
  )
  const start = () => {
    if (!words.length) return
    questionBag.current = []
    setQuestion(null)
    setAnswer('')
    commit(resumeSnake(createSnake()))
    canvas.current?.focus()
  }
  const resume = () => {
    commit(resumeSnake(live.current))
    canvas.current?.focus()
  }

  useEffect(() => {
    const pref = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(pref.matches)
    pref.addEventListener('change', change)
    return () => pref.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    let previous = live.current.body,
      last = performance.now(),
      frame = 0
    const draw = (now: number) => {
      if (live.current.phase === 'running' && now - last >= STEP_MS) {
        previous = live.current.body
        commit(stepSnake(live.current))
        last = now // Never fast-forward into a wall after a background stall.
      }
      paintSnake(
        ctx,
        live.current,
        previous,
        reduced || live.current.phase !== 'running'
          ? 1
          : Math.min(1, (now - last) / STEP_MS),
      )
      if (live.current.phase === 'running') frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [game.phase, reduced, commit])
  useEffect(() => {
    if (game.score <= best) return
    setBest(game.score)
    try {
      localStorage.setItem(bestKey, String(game.score))
    } catch {
      /* Storage may be unavailable. */
    }
  }, [game.score, best, bestKey])
  useEffect(() => {
    if (game.phase !== 'quiz') return
    if (!questionBag.current.length) {
      questionBag.current = shuffleArray(words)
      if (
        questionBag.current.length > 1 &&
        questionBag.current[questionBag.current.length - 1] ===
          lastQuestion.current
      )
        questionBag.current.reverse()
    }
    const next = questionBag.current.pop() ?? words[0]
    lastQuestion.current = next
    setQuestion(next)
    setAnswer('')
    questionInput.current?.focus()
  }, [game.phase, words])
  useEffect(() => {
    if (game.phase === 'feedback') continueButton.current?.focus()
  }, [game.phase])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]'))
        return
      if (event.key === 'Escape') {
        if (live.current.phase === 'running') {
          event.preventDefault()
          pause()
        } else if (live.current.phase === 'paused') {
          event.preventDefault()
          resume()
        }
        return
      }
      if (live.current.phase !== 'running') return
      const direction = KEYS[event.key.toLowerCase()]
      if (direction) {
        event.preventDefault()
        steer(direction)
      }
    }
    const onVisibility = () => {
      if (document.hidden) pause()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', pause)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', pause)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [pause, steer, commit])

  const quiz = game.phase === 'quiz' || game.phase === 'feedback'
  const ended = game.phase === 'over' || game.phase === 'won'
  const overlay = game.phase !== 'running'
  return (
    <section
      className={`snake-game ${game.phase === 'running' ? 'is-running' : ''}`}
      aria-label="Rắn săn từ"
    >
      <div className="snake-title-row">
        <div>
          <p className="eyebrow">CHƠI MỘT CHÚT · NHỚ MỘT TỪ</p>
          <h2>
            Rắn săn từ<span>.</span>
          </h2>
        </div>
        <button
          className="quiet-button"
          disabled={game.phase !== 'running' && game.phase !== 'paused'}
          onClick={() => (game.phase === 'paused' ? resume() : pause())}
        >
          {game.phase === 'paused' ? 'Tiếp tục' : 'Tạm dừng'} <kbd>Esc</kbd>
        </button>
      </div>
      <div className="snake-hud">
        <div>
          <span>Điểm của bạn</span>
          <strong aria-label="Điểm hiện tại">
            {game.score.toLocaleString('vi-VN')}
          </strong>
        </div>
        <div>
          <span>
            <Icon name="trophy" /> Kỷ lục học phần
          </span>
          <strong>{best.toLocaleString('vi-VN')}</strong>
        </div>
        <div className="gold-progress">
          <span>
            {game.food?.kind === 'gold'
              ? 'Táo vàng đã xuất hiện'
              : quiz
                ? 'Thử thách táo vàng'
                : 'Sắp đến táo vàng'}
          </span>
          <div
            aria-label={`${game.greens} trên ${GREENS_PER_GOLD} táo xanh`}
            className="apple-progress"
          >
            {Array.from({ length: GREENS_PER_GOLD }, (_, i) => (
              <i key={i} className={i < game.greens ? 'filled' : ''} />
            ))}
            <b>→</b>
            <i className="gold" />
          </div>
        </div>
      </div>
      <div className={`snake-field ${overlay ? 'is-idle' : ''} ${quiz ? 'has-question' : ''}`}>
        <div className="snake-field-label">
          <span>VƯỜN TỪ VỰNG</span>
          <span>
            {game.phase === 'running'
              ? 'ĐANG CHƠI'
              : quiz
                ? 'DÒ TỪ · RẮN ĐÃ DỪNG'
                : 'MỘT CHÚT TẬP TRUNG'}
          </span>
        </div>
        <canvas
          ref={canvas}
          width={COLUMNS * CELL_SIZE}
          height={ROWS * CELL_SIZE}
          tabIndex={0}
          aria-label="Sân chơi rắn. Dùng phím mũi tên hoặc W A S D để di chuyển, Escape để tạm dừng."
        />
        {overlay && (
          <div className={`snake-screen ${quiz ? 'snake-quiz-screen' : ''}`}>
            {quiz ? (
              <div
                className="snake-question animate-desk-enter"
                role="region"
                aria-labelledby="gold-question-title"
              >
                <span className="gold-badge">
                  TÁO VÀNG · +{GOLD_POINTS} ĐIỂM
                </span>
                <h3 id="gold-question-title">Bạn còn nhớ từ này?</h3>
                <p className="gold-definition">{question?.definition}</p>
                {game.phase === 'quiz' ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (
                        !answer.trim() ||
                        !question ||
                        live.current.phase !== 'quiz'
                      )
                        return
                      commit(
                        answerGold(
                          live.current,
                          normalizeWord(answer) ===
                            normalizeWord(question.term),
                        ),
                      )
                    }}
                  >
                    <label htmlFor="gold-answer">
                      Nhập thuật ngữ tương ứng
                    </label>
                    <input
                      id="gold-answer"
                      ref={questionInput}
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      required
                    />
                    <p className="gold-help">
                      Không phân biệt hoa thường. Sai −{WRONG_PENALTY} điểm.
                    </p>
                    <button
                      className="primary-button"
                      disabled={!answer.trim()}
                    >
                      Kiểm tra từ <Icon name="arrow-right" />
                    </button>
                  </form>
                ) : (
                  <div
                    className={`gold-feedback ${game.correct ? 'is-correct' : 'is-wrong'}`}
                  >
                    <p role="status">
                      {game.correct
                        ? `Chính xác! +${GOLD_POINTS} điểm`
                        : `Chưa đúng. −${WRONG_PENALTY} điểm (tối thiểu 0)`}
                    </p>
                    <p>
                      Thuật ngữ: <strong>{question?.term}</strong>
                    </p>
                    <button
                      ref={continueButton}
                      className="primary-button"
                      onClick={resume}
                    >
                      Tiếp tục chơi <Icon name="arrow-right" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="snake-intro animate-desk-enter">
                <span className="snake-intro-mark">
                  <Icon
                    name={
                      ended
                        ? 'trophy'
                        : game.phase === 'paused'
                          ? 'eye'
                          : 'learn'
                    }
                  />
                </span>
                <p className="eyebrow">
                  {ended
                    ? 'KHÉP LẠI MỘT VÒNG CHƠI'
                    : game.phase === 'paused'
                      ? 'TẠM DỪNG'
                      : 'MỘT KHU VƯỜN NHỎ'}
                </p>
                <h3>
                  {ended ? (
                    game.phase === 'won' ? (
                      'Khu vườn đã đầy!'
                    ) : (
                      'Thêm một vòng nữa?'
                    )
                  ) : game.phase === 'paused' ? (
                    'Nghỉ một nhịp.'
                  ) : (
                    <>
                      Săn táo xanh.
                      <br />
                      <em>Chinh phục táo vàng.</em>
                    </>
                  )}
                </h3>
                <p>
                  {ended
                    ? `${game.score} điểm · ${game.golds} câu trả lời đúng`
                    : game.phase === 'paused'
                      ? 'Rắn sẽ chờ đến khi bạn sẵn sàng.'
                      : `Sau ${GREENS_PER_GOLD} táo xanh, ăn táo vàng và nhớ lại từ vựng trong học phần này.`}
                </p>
                {!words.length && (
                  <p>
                    Học phần cần ít nhất một cặp thuật ngữ và định nghĩa để
                    chơi.
                  </p>
                )}
                <button
                  className="primary-button"
                  disabled={!words.length}
                  onClick={game.phase === 'paused' ? resume : start}
                >
                  {ended
                    ? 'Chơi lại'
                    : game.phase === 'paused'
                      ? 'Tiếp tục chơi'
                      : 'Bắt đầu săn từ'}{' '}
                  <Icon name="arrow-right" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="snake-footer">
        <div className="snake-rules">
          <span>
            <i className="apple-dot green" /> Táo xanh +{GREEN_POINTS}
          </span>
          <span>
            <i className="apple-dot gold" /> Dò đúng +{GOLD_POINTS}
          </span>
          <span>Dò sai −{WRONG_PENALTY}</span>
        </div>
        <div
          className={`snake-dpad ${game.phase === 'running' ? 'is-active' : ''}`}
          role="group"
          aria-label="Điều khiển rắn"
        >
          {(['up', 'left', 'down', 'right'] as Direction[]).map((d, i) => (
            <button
              key={d}
              className={`direction-${d}`}
              aria-label={`Đi ${['lên', 'trái', 'xuống', 'phải'][i]}`}
              disabled={game.phase !== 'running'}
              onClick={() => steer(d)}
            >
              {['↑', '←', '↓', '→'][i]}
            </button>
          ))}
        </div>
        <p>Mũi tên / WASD để đi · Esc tạm dừng</p>
      </div>
    </section>
  )
}
