export const COLUMNS = 24
export const ROWS = 16
export const STEP_MS = 160
export const GREENS_PER_GOLD = 4
export const GREEN_POINTS = 10
export const GOLD_POINTS = 50
export const WRONG_PENALTY = 20

export type Cell = { x: number; y: number }
export type Direction = 'up' | 'down' | 'left' | 'right'
export type Food = Cell & { kind: 'green' | 'gold' }
export type SnakeState = {
  body: Cell[]
  direction: Direction
  queued: Direction | null
  food: Food | null
  score: number
  greens: number
  golds: number
  phase: 'ready' | 'running' | 'paused' | 'quiz' | 'feedback' | 'over' | 'won'
  correct: boolean | null
}
const vectors: Record<Direction, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y

// Enumerating free cells is bounded, including when only one cell remains.
export function placeFood(
  body: Cell[],
  kind: Food['kind'],
  random = Math.random,
): Food | null {
  const occupied = new Set(body.map((p) => `${p.x},${p.y}`))
  const free: Cell[] = []
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLUMNS; x++) {
      if (!occupied.has(`${x},${y}`)) free.push({ x, y })
    }
  if (!free.length) return null
  return {
    ...free[Math.min(free.length - 1, Math.floor(random() * free.length))],
    kind,
  }
}

export function createSnake(random = Math.random): SnakeState {
  const body = [
    { x: 7, y: 8 },
    { x: 6, y: 8 },
    { x: 5, y: 8 },
    { x: 4, y: 8 },
  ]
  return {
    body,
    direction: 'right',
    queued: null,
    food: placeFood(body, 'green', random),
    score: 0,
    greens: 0,
    golds: 0,
    phase: 'ready',
    correct: null,
  }
}

export function turnSnake(state: SnakeState, direction: Direction): SnakeState {
  if (state.phase !== 'running' || state.queued) return state
  const current = vectors[state.direction],
    next = vectors[direction]
  if (
    (current.x === -next.x && current.y === -next.y) ||
    direction === state.direction
  )
    return state
  return { ...state, queued: direction }
}

export function stepSnake(state: SnakeState, random = Math.random): SnakeState {
  if (state.phase !== 'running') return state
  const direction = state.queued ?? state.direction,
    vector = vectors[direction]
  const head = { x: state.body[0].x + vector.x, y: state.body[0].y + vector.y }
  const eats = !!state.food && same(head, state.food)
  // Moving into the departing tail is legal on a non-growing step.
  const obstacle = eats ? state.body : state.body.slice(0, -1)
  if (
    head.x < 0 ||
    head.x >= COLUMNS ||
    head.y < 0 ||
    head.y >= ROWS ||
    obstacle.some((p) => same(p, head))
  ) {
    return { ...state, direction, queued: null, phase: 'over' }
  }
  const body = [head, ...state.body]
  if (!eats) body.pop()
  if (!eats) return { ...state, body, direction, queued: null }
  if (state.food!.kind === 'gold') {
    return {
      ...state,
      body,
      direction,
      queued: null,
      food: null,
      phase: 'quiz',
      correct: null,
    }
  }
  const greens = state.greens + 1
  const food = placeFood(
    body,
    greens === GREENS_PER_GOLD ? 'gold' : 'green',
    random,
  )
  return {
    ...state,
    body,
    direction,
    queued: null,
    greens,
    score: state.score + GREEN_POINTS,
    food,
    phase: food ? 'running' : 'won',
  }
}

export function answerGold(
  state: SnakeState,
  correct: boolean,
  random = Math.random,
): SnakeState {
  if (state.phase !== 'quiz') return state
  return {
    ...state,
    score: Math.max(0, state.score + (correct ? GOLD_POINTS : -WRONG_PENALTY)),
    greens: 0,
    golds: state.golds + (correct ? 1 : 0),
    correct,
    food: placeFood(state.body, 'green', random),
    phase: 'feedback',
  }
}

export function resumeSnake(state: SnakeState): SnakeState {
  if (
    state.phase !== 'paused' &&
    state.phase !== 'feedback' &&
    state.phase !== 'ready'
  )
    return state
  return { ...state, phase: state.food ? 'running' : 'won', queued: null }
}

export function normalizeWord(word: string): string {
  return word.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}
