/** Fallback hiển thị tiêu đề — không sửa DB, chỉ guard UI: nếu title rỗng hoặc toàn số hoặc placeholder `Bộ 123` thì trả `Bộ ${id}` */
export function displayTitle(title: string | undefined | null, id?: string): string {
  const t = String(title ?? '').trim()
  if (!t || /^\d+$/.test(t) || /^Bộ \d+$/.test(t)) return id ? `Bộ ${id}` : 'Bộ học chưa đặt tên'
  return t
}

/** Hiển thị tác giả có sẵn; không gán học phần nhập về cho người dùng. */
export function displaySetAuthor(set: { author?: string; origin?: string }): string {
  const author = set.author?.trim()
  return author
    ? `Học phần của ${author}`
    : set.origin === 'manual'
      ? 'Học phần của bạn'
      : 'Chưa rõ tác giả'
}

/** Định dạng ngày ISO theo kiểu Việt Nam: 19/08/2026 */
export function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

/** Trộn ngẫu nhiên một mảng (Fisher–Yates), trả về mảng mới. */
export function shuffleArray<T>(input: readonly T[]): T[] {
  const arr = [...input]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/* ================= Tiến độ học tập (localStorage) ================= */

/** Tiến độ đã lưu của một bộ học, theo từng chế độ. */
export interface SetProgress {
  learn?: { known: number; total: number }
  flashcards?: { done: number; total: number }
  test?: { score: number; total: number }
  match?: { done: number; total: number }
}

const progressKey = (setId: string) => `quizlet-progress-${setId}`

/** Đọc tiến độ đã lưu của một bộ học (null nếu chưa có hoặc dữ liệu hỏng). */
export function loadProgress(setId: string): SetProgress | null {
  try {
    const raw = localStorage.getItem(progressKey(setId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as SetProgress
    if (typeof parsed !== 'object' || parsed === null) return null
    return parsed
  } catch {
    return null
  }
}

/** Ghi (merge) một phần tiến độ cho bộ học. */
export function saveProgress(setId: string, patch: Partial<SetProgress>): void {
  try {
    const current = loadProgress(setId) ?? {}
    localStorage.setItem(progressKey(setId), JSON.stringify({ ...current, ...patch }))
  } catch {
    /* bỏ qua lỗi localStorage (private mode…) */
  }
}

/** Phần trăm tiến độ tổng hợp: trung bình các chế độ đã có dữ liệu, làm tròn. */
export function progressPercent(p: SetProgress): number {
  const pcts: number[] = []
  if (p.learn && p.learn.total > 0) pcts.push((p.learn.known / p.learn.total) * 100)
  if (p.flashcards && p.flashcards.total > 0) pcts.push((p.flashcards.done / p.flashcards.total) * 100)
  if (p.test && p.test.total > 0) pcts.push((p.test.score / p.test.total) * 100)
  if (p.match && p.match.total > 0) pcts.push((p.match.done / p.match.total) * 100)
  if (pcts.length === 0) return 0
  return Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)
}
