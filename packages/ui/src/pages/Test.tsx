import { StudyFrame, SessionSettings } from '../StudyFrame'
import { Fragment, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Flashcard } from '@zerotohero/shared'
import { ErrorScreen, LoadingScreen } from '../components'
import { useSet } from '../hooks'
import { displayTitle, saveProgress, shuffleArray } from '../utils'

interface Question {
  prompt: string
  isTermPrompt: boolean
  options: string[]
  correctIndex: number
  term: string
  definition: string
  imageUrl?: string
  kind: 'mcq' | 'truefalse' | 'matching' | 'written'
  /** Định nghĩa đang được đánh giá (chỉ dùng cho câu Đúng/Sai) */
  statement?: string
  /** Các cặp thuật ngữ — định nghĩa (chỉ dùng cho câu Ghép thẻ) */
  pairs?: { term: string; definition: string }[]
  /** Đáp án đúng (chỉ dùng cho câu Tự luận) */
  answer?: string
}

type QuestionKind = 'mcq' | 'truefalse' | 'matching' | 'written'

/** Trả lời bằng: người dùng trả lời bằng Thuật ngữ / Định nghĩa / Cả hai */
type AnswerWith = 'term' | 'definition' | 'both'

interface GradingOptions {
  /** Chỉ cần 1 đáp án: chấm đúng nếu câu trả lời chứa ít nhất 1 đáp án đúng (tách bởi / , ;) */
  multipleAnswers: boolean
  /** Cơ hội thứ hai: chọn sai trắc nghiệm được thử lại 1 lần */
  secondChance: boolean
  /** Nhập lại câu trả lời đúng: câu tự luận sai phải nhập lại đúng mới tính là đã trả lời */
  retypeCorrect: boolean
  /** Chấm điểm thông minh: chấp nhận đáp án gần đúng (Levenshtein ≤ 2, bỏ dấu câu cuối) */
  smartGrading: boolean
  /** Hỗ trợ lỗi đánh máy: chấp nhận đáp án chứa các từ đúng theo thứ tự */
  typoSupport: boolean
}

const DEFAULT_GRADING_OPTIONS: GradingOptions = {
  multipleAnswers: false,
  secondChance: false,
  retypeCorrect: false,
  smartGrading: false,
  typoSupport: false,
}

interface AnswerRecord {
  question: Question
  selected: number
  correct: boolean
  /** Câu trả lời tự luận của người dùng (chỉ dùng cho câu Tự luận) */
  writtenAnswer?: string
  /** Câu ghép thẻ đã bị xem đáp án bằng "Bạn không biết?" (tính là sai) */
  revealed?: boolean
}

type Phase = 'quiz' | 'done'

const MAX_QUESTIONS = 20

const ALL_QUESTION_KINDS: QuestionKind[] = [
  'truefalse',
  'mcq',
  'matching',
  'written',
]

/** Nhãn tiếng Việt cho từng loại câu hỏi (dùng cho tiêu đề nhóm câu hỏi) */
const KIND_LABELS: Record<QuestionKind, string> = {
  truefalse: 'Đúng/Sai',
  mcq: 'Trắc nghiệm',
  matching: 'Ghép thẻ',
  written: 'Tự luận',
}

export default function Test() {
  const { id } = useParams<{ id: string }>()
  const load = useSet(id)

  if (load.status === 'loading')
    return <LoadingScreen label="Đang chuẩn bị bài kiểm tra…" />
  if (load.status === 'error')
    return <ErrorScreen message="Không thể tải bộ thẻ này." />
  if (load.status === 'notfound')
    return (
      <ErrorScreen message="Không tìm thấy bộ học này. Có thể nó đã bị xóa." />
    )

  return (
    <TestView
      key={load.set.id}
      setId={load.set.id}
      cards={load.set.cards}
      title={load.set.title}
    />
  )
}

/**
 * Sinh câu hỏi: trộn ngẫu nhiên 2 chiều, phân bố đều số câu cho các loại câu hỏi đã chọn.
 * - Đúng/Sai: ghép thuật ngữ với định nghĩa của chính nó (Đúng) hoặc của thẻ khác (Sai)
 * - Trắc nghiệm: 4 đáp án, prompt theo "Trả lời bằng"
 * - Ghép thẻ: 3–4 cặp thuật ngữ — định nghĩa, tự động đúng khi ghép hết
 * - Tự luận: nhập câu trả lời, chấm bằng so sánh chuỗi
 * Luôn sinh đủ `count` câu: mỗi câu ghép thẻ vẫn chỉ tính là 1 câu (dùng 3–4 cặp),
 * tái sử dụng thẻ khi pool đã cạn để đủ số lượng.
 */
function buildQuestions(
  cards: Flashcard[],
  count: number,
  types: QuestionKind[],
  answerWith: AnswerWith,
  gradingOptions: GradingOptions,
): Question[] {
  const n = Math.min(Math.max(1, count), cards.length)
  const pool = shuffleArray(cards.map((_, i) => i))

  const perType = Math.floor(n / types.length)
  const remainder = n % types.length
  const questions: Question[] = []
  let cursor = 0

  types.forEach((kind, ti) => {
    const take = perType + (ti < remainder ? 1 : 0)
    if (take <= 0) return

    if (kind === 'matching') {
      // Mỗi câu ghép thẻ dùng 3–4 cặp (4 khi bộ thẻ đủ); sinh đủ `take` câu, xoay vòng khi cạn thẻ
      const pairCount = Math.max(1, Math.min(4, cards.length))
      for (let m = 0; m < take; m++) {
        questions.push(buildMatching(cards, matchingIdxs(pool, pairCount)))
      }
      return
    }

    const idxs = pool.slice(cursor, cursor + take)
    cursor += take
    if (idxs.length === 0) return

    switch (kind) {
      case 'truefalse':
        idxs.forEach((ci) => questions.push(buildTrueFalse(cards, ci)))
        break
      case 'mcq':
        idxs.forEach((ci) => questions.push(buildMcq(cards, ci, answerWith)))
        break
      case 'written':
        idxs.forEach((ci) =>
          questions.push(buildWritten(cards[ci], answerWith)),
        )
        break
    }
  })

  return shuffleArray(questions)
}

/** Chọn `pairCount` thẻ phân biệt cho 1 câu ghép thẻ, xoay vòng ngẫu nhiên khi pool cạn thẻ */
function matchingIdxs(pool: number[], pairCount: number): number[] {
  const start = Math.floor(Math.random() * pool.length)
  const idxs: number[] = []
  for (let k = 0; k < pairCount; k++) {
    idxs.push(pool[(start + k) % pool.length])
  }
  return idxs
}

/** Câu Đúng/Sai: ghép thuật ngữ với định nghĩa của chính nó (Đúng) hoặc của thẻ khác (Sai) */
function buildTrueFalse(cards: Flashcard[], ci: number): Question {
  const card = cards[ci]
  const isTrue = Math.random() < 0.5
  const paired = isTrue
    ? card.definition
    : (shuffleArray(cards.filter((_, j) => j !== ci))[0]?.definition ??
      card.definition)
  return {
    prompt: card.term,
    isTermPrompt: true,
    options: ['Đúng', 'Sai'],
    correctIndex: isTrue ? 0 : 1,
    term: card.term,
    definition: paired,
    imageUrl: card.imageUrl,
    kind: 'truefalse',
    statement: paired,
  }
}

/** Câu trắc nghiệm: 4 đáp án, prompt theo "Trả lời bằng" */
function buildMcq(
  cards: Flashcard[],
  ci: number,
  answerWith: AnswerWith,
): Question {
  const card = cards[ci]
  const isTermPrompt =
    answerWith === 'both' ? Math.random() < 0.5 : answerWith === 'definition'
  const correct = isTermPrompt ? card.definition : card.term

  const distractors = shuffleArray(cards.filter((_, j) => j !== ci))
    .slice(0, 3)
    .map((c) => (isTermPrompt ? c.definition : c.term))

  const options = shuffleArray([correct, ...distractors])
  return {
    prompt: isTermPrompt ? card.term : card.definition,
    isTermPrompt,
    options,
    correctIndex: options.indexOf(correct),
    term: card.term,
    definition: card.definition,
    imageUrl: card.imageUrl,
    kind: 'mcq',
  }
}

/** Câu ghép thẻ: các cặp thuật ngữ — định nghĩa, tự động đúng khi ghép hết */
function buildMatching(cards: Flashcard[], idxs: number[]): Question {
  const pairs = idxs.map((ci) => ({
    term: cards[ci].term,
    definition: cards[ci].definition,
  }))
  return {
    prompt: 'Ghép thuật ngữ với định nghĩa tương ứng',
    isTermPrompt: true,
    options: [],
    correctIndex: 0,
    term: pairs[0].term,
    definition: pairs[0].definition,
    kind: 'matching',
    pairs,
  }
}

/** Câu tự luận: nhập câu trả lời, chấm bằng so sánh chuỗi */
function buildWritten(card: Flashcard, answerWith: AnswerWith): Question {
  const isTermPrompt =
    answerWith === 'both' ? Math.random() < 0.5 : answerWith === 'definition'
  return {
    prompt: isTermPrompt ? card.term : card.definition,
    isTermPrompt,
    options: [],
    correctIndex: 0,
    term: card.term,
    definition: card.definition,
    imageUrl: card.imageUrl,
    kind: 'written',
    answer: isTermPrompt ? card.definition : card.term,
  }
}

/** Khoảng cách Levenshtein giữa 2 chuỗi (dùng cho "Chấm điểm thông minh") */
function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j]
      dp[j] = Math.min(
        dp[j] + 1, // xóa
        dp[j - 1] + 1, // chèn
        prev + (a[i - 1] === b[j - 1] ? 0 : 1), // thay thế
      )
      prev = tmp
    }
  }
  return dp[n]
}

/** Chuẩn hóa đáp án cho "Chấm điểm thông minh": bỏ hoa thường, gộp khoảng trắng, bỏ dấu câu cuối */
function normalizeAnswer(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?]+$/, '')
}

/**
 * Chấm câu tự luận:
 * - multipleAnswers: tách bởi / , ; — đúng nếu chứa ít nhất 1 đáp án đúng
 * - typoSupport: các từ của đáp án đúng xuất hiện theo đúng thứ tự trong câu trả lời
 * - smartGrading: chuẩn hóa rồi so sánh, chấp nhận sai lệch Levenshtein ≤ 2
 * - Mặc định: so sánh chuỗi không phân biệt hoa thường
 */
function gradeWritten(
  q: Question,
  answer: string,
  grading: GradingOptions,
): boolean {
  const user = answer.trim().toLowerCase()
  if (!user) return false
  const correct = (q.answer ?? '').trim().toLowerCase()
  if (grading.multipleAnswers) {
    const userTokens = user
      .split(/[\/,;]/)
      .map((t) => t.trim())
      .filter(Boolean)
    const correctTokens = correct
      .split(/[\/,;]/)
      .map((t) => t.trim())
      .filter(Boolean)
    return userTokens.some((ut) => correctTokens.includes(ut))
  }
  if (grading.typoSupport) {
    const correctWords = correct.split(/\s+/).filter(Boolean)
    if (correctWords.length === 0) return false
    let pos = 0
    for (const w of correctWords) {
      const found = user.indexOf(w, pos)
      if (found === -1) return false
      pos = found + w.length
    }
    return true
  }
  if (grading.smartGrading) {
    const u = normalizeAnswer(user)
    const c = normalizeAnswer(correct)
    if (u === c) return true
    return levenshtein(u, c) <= 2
  }
  return user === correct
}

function TestView({
  setId,
  cards,
  title,
}: {
  setId: string
  cards: Flashcard[]
  title: string
}) {
  const [phase, setPhase] = useState<Phase>('quiz')
  const [questions, setQuestions] = useState<Question[]>(() =>
    buildQuestions(
      cards,
      Math.min(MAX_QUESTIONS, cards.length),
      ALL_QUESTION_KINDS,
      'both',
      {
        ...DEFAULT_GRADING_OPTIONS,
      },
    ),
  )
  const [selections, setSelections] = useState<Record<number, number>>({})
  const [writtenAnswers, setWrittenAnswers] = useState<Record<number, string>>(
    {},
  )
  const [checked, setChecked] = useState(false)
  const [results, setResults] = useState<AnswerRecord[]>([])
  const [settingsOpen, setSettingsOpen] = useState(true)
  const [revealed, setRevealed] = useState<Record<number, boolean>>({})

  // Cơ hội thứ hai: đáp án sai đã chọn (chưa phải cuối cùng) theo từng câu
  const [wrongPicks, setWrongPicks] = useState<Record<number, number>>({})
  // Xác nhận gửi bài khi còn câu chưa trả lời
  const [confirmOpen, setConfirmOpen] = useState(false)
  // Tăng mỗi lần bắt đầu/làm lại để reset state nội bộ của các câu ghép thẻ (S5)
  const [sessionId, setSessionId] = useState(0)
  const [questionCount, setQuestionCount] = useState(() =>
    Math.min(MAX_QUESTIONS, cards.length),
  )
  const [answerTypes, setAnswerTypes] =
    useState<QuestionKind[]>(ALL_QUESTION_KINDS)
  const [answerWith, setAnswerWith] = useState<AnswerWith>('both')
  const [gradingOptions, setGradingOptions] = useState<GradingOptions>({
    ...DEFAULT_GRADING_OPTIONS,
  })
  // Thời gian làm bài (N13)
  const [startTime, setStartTime] = useState(() => Date.now())
  const [elapsedMs, setElapsedMs] = useState(0)

  const start = (
    count?: number,
    types?: QuestionKind[],
    answerWith?: AnswerWith,
    gradingOptions?: GradingOptions,
  ) => {
    const n = count ?? Math.min(MAX_QUESTIONS, cards.length)
    const t = types ?? ALL_QUESTION_KINDS
    const aw = answerWith ?? 'both'
    const g = gradingOptions ?? { ...DEFAULT_GRADING_OPTIONS }
    setQuestions(buildQuestions(cards, n, t, aw, g))
    setQuestionCount(n)
    setAnswerTypes(t)
    setAnswerWith(aw)
    setGradingOptions(g)
    setSelections({})
    setWrittenAnswers({})
    setRevealed({})
    setWrongPicks({})
    setSessionId((s) => s + 1)
    setChecked(false)
    setResults([])
    setConfirmOpen(false)
    setStartTime(Date.now())
    setElapsedMs(0)
    setPhase('quiz')
  }

  /** Làm lại với đúng thiết lập đã dùng */
  const retry = () => {
    setQuestions(
      buildQuestions(
        cards,
        questionCount,
        answerTypes,
        answerWith,
        gradingOptions,
      ),
    )
    setSelections({})
    setWrittenAnswers({})
    setRevealed({})
    setWrongPicks({})
    setSessionId((s) => s + 1)
    setChecked(false)
    setResults([])
    setConfirmOpen(false)
    setStartTime(Date.now())
    setElapsedMs(0)
    setPhase('quiz')
  }

  const autoScrollToNext = (qIdx: number) => {
    const nextIdx = qIdx + 1
    if (nextIdx < questions.length) {
      window.setTimeout(() => {
        const nextCard = document.getElementById(
          `test-question-card-${nextIdx}`,
        )
        if (nextCard) {
          nextCard.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      }, 250)
    } else {
      window.setTimeout(() => {
        const submitCard = document.getElementById('test-submit-section')
        if (submitCard) {
          submitCard.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      }, 250)
    }
  }

  const handleSelect = (qIdx: number, optIdx: number) => {
    if (checked) return
    const q = questions[qIdx]
    // Cơ hội thứ hai: chọn sai lần đầu (MCQ/Đúng-Sai) chưa phải là cuối cùng
    if (
      gradingOptions.secondChance &&
      (q.kind === 'mcq' || q.kind === 'truefalse') &&
      optIdx !== q.correctIndex &&
      wrongPicks[qIdx] === undefined
    ) {
      setWrongPicks((prev) => ({ ...prev, [qIdx]: optIdx }))
      return
    }
    if (optIdx === q.correctIndex) {
      // Chọn đúng (hoặc sau khi dùng cơ hội thứ hai): xóa đánh dấu sai
      setWrongPicks((prev) => {
        const next = { ...prev }
        delete next[qIdx]
        return next
      })
    }
    setSelections((prev) => ({ ...prev, [qIdx]: optIdx }))
    // Tự động cuộn mượt mà xuống câu tiếp theo
    autoScrollToNext(qIdx)
  }

  /** "Bạn không biết?": xem đáp án → câu này bị tính là sai (KHÔNG tự chọn đáp án đúng) */
  const handleReveal = (qIdx: number) => {
    setRevealed((prev) => ({ ...prev, [qIdx]: true }))
    // Xóa đánh dấu sai của "Cơ hội thứ hai" để UI sạch sau khi xem đáp án
    setWrongPicks((prev) => {
      const next = { ...prev }
      delete next[qIdx]
      return next
    })
    autoScrollToNext(qIdx)
  }

  const check = () => {
    const elapsed = Date.now() - startTime
    setElapsedMs(elapsed)
    const newResults = questions.map((q, i) => {
      if (q.kind === 'matching') {
        // Ghép thẻ: tự động đúng khi đã ghép hết các cặp, trừ khi dùng "Bạn không biết?" (xem đáp án → sai)
        const wasRevealed = !!revealed[i]
        return {
          question: q,
          selected: selections[i] ?? -1,
          correct: selections[i] !== undefined && !wasRevealed,
          revealed: wasRevealed,
        }
      }
      if (q.kind === 'written') {
        const answer = writtenAnswers[i] ?? ''
        return {
          question: q,
          selected: -1,
          correct: gradeWritten(q, answer, gradingOptions),
          writtenAnswer: answer,
          revealed: !!revealed[i],
        }
      }
      return {
        question: q,
        selected: selections[i] ?? -1,
        correct: selections[i] === q.correctIndex,
        revealed: !!revealed[i],
      }
    })
    setResults(newResults)
    setChecked(true)
    // Lưu tiến độ Kiểm tra và chuyển ngay sang màn hình chấm điểm kết quả (ScoreScreen)
    const score = newResults.filter((r) => r.correct).length
    saveProgress(setId, { test: { score, total: questions.length } })
    setConfirmOpen(false)
    setPhase('done')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const next = () => {
    check()
  }

  if (phase === 'done') {
    return (
      <StudyFrame setId={setId} title={title}>
        <ScoreScreen
          setId={setId}
          results={results}
          total={questions.length}
          elapsedMs={elapsedMs}
          onRetry={retry}
        />
      </StudyFrame>
    )
  }

  const answeredCount = questions.filter((q, i) => {
    // Đã dùng "Bạn không biết?" → tính là đã trả lời (sai)
    if (revealed[i]) return true
    if (q.kind === 'written') {
      const ans = writtenAnswers[i] ?? ''
      // "Nhập lại câu trả lời đúng": câu tự luận sai phải gõ lại đúng mới tính là đã trả lời
      if (
        gradingOptions.retypeCorrect &&
        checked &&
        !(results[i]?.correct ?? false)
      ) {
        return gradeWritten(q, ans, gradingOptions)
      }
      return ans.trim().length > 0
    }
    return selections[i] !== undefined
  }).length
  const allAnswered = answeredCount === questions.length

  // "Nhập lại câu trả lời đúng": còn câu tự luận sai chưa gõ lại đúng → chặn nút Xem kết quả
  const retypePending =
    gradingOptions.retypeCorrect &&
    checked &&
    questions.some(
      (q, i) =>
        q.kind === 'written' &&
        !(results[i]?.correct ?? false) &&
        !gradeWritten(q, writtenAnswers[i] ?? '', gradingOptions),
    )

  // Nhóm các câu hỏi liên tiếp cùng loại để hiện tiêu đề nhóm (N5)
  const groupStarts = new Set<number>()
  const groupCounts: Record<number, number> = {}
  questions.forEach((q, i) => {
    if (i === 0 || questions[i - 1].kind !== q.kind) {
      groupStarts.add(i)
      let count = 1
      let j = i + 1
      while (j < questions.length && questions[j].kind === q.kind) {
        count++
        j++
      }
      groupCounts[i] = count
    }
  })

  const handleSubmitClick = () => {
    if (allAnswered) {
      check()
    } else {
      setConfirmOpen(true)
    }
  }

  return (
    <StudyFrame
      setId={setId}
      title={title}
      actions={
        <button
          className="quiet-button"
          onClick={() => setSettingsOpen(!settingsOpen)}
        >
          Cấu hình bài kiểm tra
        </button>
      }
    >
      <div className="desk-section-heading">
        <div>
          <p className="eyebrow">TỰ KIỂM TRA</p>
          <h2>Một khoảng dừng để nhìn lại.</h2>
        </div>
        <span className="desk-counter">
          {answeredCount} / {questions.length}
        </span>
      </div>
      <div className="desk-progress">
        <i
          style={{
            width:
              (questions.length
                ? (answeredCount / questions.length) * 100
                : 0) + '%',
          }}
        />
      </div>
      <SettingsModal
        open={settingsOpen}
        title={title}
        maxQuestions={cards.length}
        onClose={() => setSettingsOpen(false)}
        onStart={(count, types, aw, grading) => {
          setSettingsOpen(false)
          start(count, types, aw, grading)
        }}
      />
      {questions.map((q, i) => {
        const result = results[i]
        return (
          <section
            key={sessionId + '-' + i}
            id={'test-question-card-' + i}
            className="question-sheet animate-desk-enter"
          >
            <div className="paper-toolbar">
              <span className="eyebrow">
                CÂU {i + 1} · {KIND_LABELS[q.kind]}
              </span>
              <span className="eyebrow">
                {checked ? (result?.correct ? 'ĐÚNG' : 'CẦN ÔN THÊM') : ''}
              </span>
            </div>
            <h3>{q.prompt}</h3>
            {q.statement && <p className="answer-feedback">{q.statement}</p>}
            {q.kind === 'matching' ? (
              <MatchingQuestion
                q={q}
                checked={checked}
                onComplete={() => handleSelect(i, 0)}
                onReveal={() => handleReveal(i)}
              />
            ) : q.kind === 'written' ? (
              <WrittenQuestion
                q={q}
                checked={checked}
                revealed={!!revealed[i]}
                retype={
                  gradingOptions.retypeCorrect && checked && !result?.correct
                }
                value={writtenAnswers[i] || ''}
                onChange={(v) =>
                  setWrittenAnswers((prev) => ({ ...prev, [i]: v }))
                }
                onAutoNext={() => autoScrollToNext(i)}
                correct={result?.correct}
              />
            ) : (
              <div className="answer-stack">
                {q.options.map((option, n) => (
                  <button
                    key={n}
                    className={
                      'answer-option ' +
                      (selections[i] === n ? 'is-selected ' : '') +
                      ((checked || revealed[i]) && n === q.correctIndex
                        ? 'is-correct '
                        : '') +
                      ((checked &&
                        selections[i] === n &&
                        n !== q.correctIndex) ||
                      wrongPicks[i] === n
                        ? 'is-wrong'
                        : '')
                    }
                    disabled={checked || !!revealed[i]}
                    onClick={() => handleSelect(i, n)}
                  >
                    <span>{n + 1}</span>
                    {option}
                  </button>
                ))}
              </div>
            )}
            {q.kind !== 'matching' && (
              <button
                className="quiet-button"
                disabled={checked || !!revealed[i]}
                onClick={() => handleReveal(i)}
              >
                Chưa biết đáp án
              </button>
            )}
            {checked && (
              <div
                className={
                  'answer-feedback ' +
                  (result?.correct ? 'is-correct' : 'is-wrong')
                }
              >
                <strong>
                  {result?.correct ? 'Chính xác' : 'Đáp án để ghi nhớ'}
                </strong>
                <p>
                  {q.kind === 'written'
                    ? q.answer
                    : q.kind === 'matching'
                      ? 'Xem lại các cặp ghép'
                      : q.options[q.correctIndex]}
                </p>
              </div>
            )}
          </section>
        )
      })}
      <div className="test-submit-bar">
        <p>
          {checked
            ? 'Đã chấm bài · Xem kết quả khi bạn sẵn sàng'
            : answeredCount + ' / ' + questions.length + ' câu đã trả lời'}
        </p>
        <button
          className="primary-button"
          onClick={checked ? next : handleSubmitClick}
          disabled={checked && retypePending}
        >
          {checked ? 'Xem kết quả' : 'Chấm bài'}
        </button>
      </div>
      {confirmOpen && (
        <SessionSettings onClose={() => setConfirmOpen(false)}>
          <p>
            Còn {questions.length - answeredCount} câu chưa trả lời. Bạn muốn
            chấm bài bây giờ?
          </p>
          <div className="desk-actions">
            <button
              className="quiet-button"
              onClick={() => setConfirmOpen(false)}
            >
              Tiếp tục làm
            </button>
            <button
              className="primary-button"
              onClick={() => {
                setConfirmOpen(false)
                check()
              }}
            >
              Chấm bài ngay
            </button>
          </div>
        </SessionSettings>
      )}
    </StudyFrame>
  )
}

/* ================= Câu hỏi ghép thẻ ================= */

function MatchingQuestion({
  q,
  checked,
  onComplete,
  onReveal,
}: {
  q: Question
  checked: boolean
  onComplete: () => void
  onReveal: () => void
}) {
  const pairs = q.pairs ?? []
  const [selected, setSelected] = useState<{
    side: 'term' | 'def'
    idx: number
  } | null>(null)
  const [matched, setMatched] = useState<boolean[]>(() =>
    pairs.map(() => false),
  )
  const [wrong, setWrong] = useState<{ term: number; def: number } | null>(null)
  const [revealed, setRevealed] = useState(false)
  // Cột định nghĩa được trộn cố định theo từng câu hỏi
  const [defOrder] = useState(() => shuffleArray(pairs.map((_, i) => i)))

  const allMatched = matched.every(Boolean)

  /** Ghép thử 1 cặp: đúng nếu cùng chỉ số, sai thì nháy đỏ rồi xóa lựa chọn */
  const tryMatch = (t: number, d: number) => {
    if (t === d) {
      const next = [...matched]
      next[t] = true
      setMatched(next)
      setSelected(null)
      if (next.every(Boolean)) onComplete()
    } else {
      setWrong({ term: t, def: d })
      setSelected(null)
      window.setTimeout(() => setWrong(null), 600)
    }
  }

  const handleTerm = (t: number) => {
    if (checked || revealed || matched[t]) return
    if (selected?.side === 'def') {
      tryMatch(t, selected.idx)
      return
    }
    setSelected(
      selected?.side === 'term' && selected.idx === t
        ? null
        : { side: 'term', idx: t },
    )
  }

  const handleDef = (d: number) => {
    if (checked || revealed || matched[d]) return
    if (selected?.side === 'term') {
      tryMatch(selected.idx, d)
      return
    }
    setSelected(
      selected?.side === 'def' && selected.idx === d
        ? null
        : { side: 'def', idx: d },
    )
  }

  /** Bạn không biết? — hiện toàn bộ đáp án (câu này sẽ bị tính là sai) */
  const reveal = () => {
    setMatched(pairs.map(() => true))
    setRevealed(true)
    setSelected(null)
    onReveal()
    onComplete()
  }

  const itemCls = (isMatched: boolean, isSelected: boolean, isWrong: boolean) =>
    `flex min-h-[52px] w-full items-center gap-2 rounded-lg border-2 px-3.5 py-2.5 text-left text-sm transition ${
      isMatched
        ? 'border-success bg-success/10 text-ink opacity-60'
        : isWrong
          ? 'border-danger bg-danger/10 text-ink'
          : isSelected
            ? 'border-quizlet bg-quizlet/10 text-white'
            : 'border-border text-ink-soft hover:border-quizlet active:scale-[0.98]'
    }`

  return (
    <div>
      <p className="library-count">Chọn một từ, rồi chọn nghĩa tương ứng.</p>
      <div className="test-matching">
        <div>
          <p className="test-matching-label">THUẬT NGỮ</p>
          {pairs.map((p, t) => (
            <button
              key={t}
              className={
                'answer-option ' +
                (matched[t] ? 'is-correct ' : '') +
                (selected?.side === 'term' && selected.idx === t
                  ? 'is-selected '
                  : '') +
                (wrong?.term === t ? 'is-wrong animate-desk-shake' : '')
              }
              disabled={checked || revealed || matched[t]}
              onClick={() => handleTerm(t)}
            >
              {p.term}
            </button>
          ))}
        </div>
        <div>
          <p className="test-matching-label">ĐỊNH NGHĨA</p>
          {defOrder.map((d) => (
            <button
              key={d}
              className={
                'answer-option ' +
                (matched[d] ? 'is-correct ' : '') +
                (selected?.side === 'def' && selected.idx === d
                  ? 'is-selected '
                  : '') +
                (wrong?.def === d ? 'is-wrong animate-desk-shake' : '')
              }
              disabled={checked || revealed || matched[d]}
              onClick={() => handleDef(d)}
            >
              {pairs[d].definition}
            </button>
          ))}
        </div>
      </div>
      <button
        className="quiet-button"
        disabled={checked || allMatched || revealed}
        onClick={reveal}
      >
        Xem các cặp đúng
      </button>
    </div>
  )
}

/* ================= Câu hỏi tự luận ================= */

function WrittenQuestion({
  q,
  checked,
  revealed,
  retype,
  value,
  onChange,
  onAutoNext,
  correct,
}: {
  q: Question
  checked: boolean
  /** "Bạn không biết?": đã xem đáp án → khóa input và hiện đáp án đúng */
  revealed: boolean
  /** "Nhập lại câu trả lời đúng": input vẫn mở sau khi chấm để gõ lại đáp án */
  retype: boolean
  value: string
  onChange: (v: string) => void
  onAutoNext?: () => void
  correct?: boolean
}) {
  return (
    <div>
      <label className="eyebrow">
        CÂU TRẢ LỜI CỦA BẠN
        <input
          className="desk-input"
          value={value}
          disabled={(checked && !retype) || revealed}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim()) {
              e.preventDefault()
              onAutoNext?.()
            }
          }}
          placeholder="Viết điều bạn nhớ…"
        />
      </label>
      {revealed && <p className="answer-feedback">{q.answer}</p>}
      {retype && (
        <p className="library-count">Nhập lại đáp án đúng: {q.answer}</p>
      )}
    </div>
  )
}

/** Định dạng thời gian hiển thị tiếng Việt */
function formatTimeVietnamese(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  if (m === 0) return `${s} giây`
  if (s === 0) return `${m} phút`
  return `${m} phút ${s} giây`
}

function ScoreScreen({
  setId,
  results,
  total,
  elapsedMs,
  onRetry,
}: {
  setId?: string
  results: AnswerRecord[]
  total: number
  elapsedMs: number
  onRetry: () => void
}) {
  const correctCount = results.filter((r) => r.correct).length
  const wrongCount = total - correctCount
  const pct = total > 0 ? Math.round((correctCount / total) * 100) : 0

  const getHeadline = () => {
    if (pct >= 80) return 'Xuất sắc! Bạn nắm rất vững bộ thẻ này!'
    if (pct >= 60) return 'Khá tốt! Ôn thêm một chút nữa là hoàn hảo!'
    return 'Hãy đối tốt với bản thân, và tiếp tục ôn luyện!'
  }

  const scrollToQuestion = (index: number) => {
    const el = document.getElementById(`review-question-${index}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  return (
    <div className="desk-result animate-desk-enter">
      <p className="eyebrow">
        KẾT QUẢ TỰ KIỂM TRA · {formatTimeVietnamese(elapsedMs)}
      </p>
      <h2>
        Biết mình đang ở đâu,
        <br />
        <em>để đi tiếp thật vững.</em>
      </h2>
      <div className="result-number">
        {pct}
        <small>% chính xác</small>
      </div>
      <p>
        {correctCount} đúng · {wrongCount} cần ôn · {total} câu hỏi
      </p>
      <button className="primary-button" onClick={onRetry}>
        Tạo bài kiểm tra mới
      </button>
      <div className="result-review">
        {results.map((r, i) => (
          <div key={i}>
            <strong>
              {i + 1}. {r.correct ? 'Đúng' : 'Cần ôn'}
            </strong>
            <span>
              {r.question.prompt}
              <br />
              {r.question.kind === 'written'
                ? r.question.answer
                : r.question.definition}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ================= Modal thiết lập bài kiểm tra ================= */

const QUESTION_TYPE_OPTIONS: { kind: QuestionKind; label: string }[] = [
  { kind: 'truefalse', label: 'Đúng/Sai' },
  { kind: 'mcq', label: 'Trắc nghiệm' },
  { kind: 'matching', label: 'Ghép thẻ' },
  { kind: 'written', label: 'Tự luận' },
]

const ANSWER_WITH_OPTIONS: { value: AnswerWith; label: string }[] = [
  { value: 'term', label: 'Thuật ngữ' },
  { value: 'definition', label: 'Định nghĩa' },
  { value: 'both', label: 'Cả hai' },
]

function SettingsModal({
  open,
  title,
  maxQuestions,
  onClose,
  onStart,
}: {
  open: boolean
  title: string
  maxQuestions: number
  onClose: () => void
  onStart: (
    count: number,
    types: QuestionKind[],
    answerWith: AnswerWith,
    gradingOptions: GradingOptions,
  ) => void
}) {
  const [count, setCount] = useState(Math.min(MAX_QUESTIONS, maxQuestions))
  const [types, setTypes] = useState<QuestionKind[]>(ALL_QUESTION_KINDS)
  const [answerWith, setAnswerWith] = useState<AnswerWith>('both')
  const [multipleAnswers, setMultipleAnswers] = useState(false)
  const [secondChance, setSecondChance] = useState(false)
  const [retypeCorrect, setRetypeCorrect] = useState(false)
  const [smartGrading, setSmartGrading] = useState(false)
  const [typoSupport, setTypoSupport] = useState(false)

  // Đóng bằng phím Esc (chỉ khi modal đang mở)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const clamped = Math.min(Math.max(1, count), maxQuestions)

  const toggleType = (kind: QuestionKind) => {
    setTypes((prev) => {
      if (prev.includes(kind)) {
        if (prev.length === 1) return prev
        return prev.filter((k) => k !== kind)
      }
      return [...prev, kind]
    })
  }

  return (
    <SessionSettings onClose={onClose}>
      <p className="library-count">
        Chọn cách bạn muốn thử sức. Kết quả sẽ được lưu vào tiến độ học phần.
      </p>
      <label>
        Số câu hỏi
        <input
          className="desk-input"
          type="number"
          min={1}
          max={maxQuestions}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        />
      </label>
      <div className="settings-grid">
        {ALL_QUESTION_KINDS.map((kind) => (
          <label key={kind}>
            <input
              type="checkbox"
              checked={types.includes(kind)}
              onChange={() => toggleType(kind)}
            />
            {KIND_LABELS[kind]}
          </label>
        ))}
      </div>
      <label>
        Trả lời bằng
        <select
          value={answerWith}
          onChange={(e) => setAnswerWith(e.target.value as AnswerWith)}
        >
          <option value="both">Cả hai</option>
          <option value="term">Thuật ngữ</option>
          <option value="definition">Định nghĩa</option>
        </select>
      </label>
      <div className="settings-grid">
        <label>
          <input
            type="checkbox"
            checked={multipleAnswers}
            onChange={(e) => setMultipleAnswers(e.target.checked)}
          />
          Chấp nhận một trong nhiều đáp án
        </label>
        <label>
          <input
            type="checkbox"
            checked={secondChance}
            onChange={(e) => setSecondChance(e.target.checked)}
          />
          Thử lại khi chọn sai
        </label>
        <label>
          <input
            type="checkbox"
            checked={retypeCorrect}
            onChange={(e) => setRetypeCorrect(e.target.checked)}
          />
          Nhập lại đáp án đúng
        </label>
        <label>
          <input
            type="checkbox"
            checked={smartGrading}
            onChange={(e) => setSmartGrading(e.target.checked)}
          />
          Chấm điểm thông minh
        </label>
        <label>
          <input
            type="checkbox"
            checked={typoSupport}
            onChange={(e) => setTypoSupport(e.target.checked)}
          />
          Hỗ trợ lỗi đánh máy
        </label>
      </div>
      <div className="desk-actions">
        <button
          className="primary-button"
          disabled={!maxQuestions}
          onClick={() =>
            onStart(clamped, types, answerWith, {
              multipleAnswers,
              secondChance,
              retypeCorrect,
              smartGrading,
              typoSupport,
            })
          }
        >
          Bắt đầu kiểm tra
        </button>
      </div>
    </SessionSettings>
  )
}
