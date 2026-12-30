import assert from 'node:assert/strict'
import { answerGold, COLUMNS, createSnake, GOLD_POINTS, GREENS_PER_GOLD, normalizeWord, placeFood, resumeSnake, ROWS, stepSnake, turnSnake, type SnakeState } from '../packages/ui/src/games/snakeEngine'

let count = 0
function check(name: string, test: () => void) { test();count++;console.log(`PASS ${name}`) }
const running = () => resumeSnake(createSnake(() => .2))
const foodAhead = (s: SnakeState, kind: 'green' | 'gold' = 'green'): SnakeState => ({ ...s, food: { x: s.body[0].x + 1, y: s.body[0].y, kind } })

check('ready, start, legal food placement and immutable movement', () => {
  const ready = createSnake(() => 0)
  assert.equal(ready.phase, 'ready');assert.equal(stepSnake(ready), ready)
  const s = resumeSnake(ready), before = structuredClone(s), next = stepSnake(s)
  assert.deepEqual(s, before);assert.equal(next.body[0].x, s.body[0].x + 1)
  assert.equal(next.body.length, s.body.length)
  assert(!s.body.some(p => p.x === s.food!.x && p.y === s.food!.y))
})
check('no reverse or multiple turns between movement steps', () => {
  const s = running();assert.equal(turnSnake(s, 'left'), s)
  const up = turnSnake(s, 'up');assert.equal(turnSnake(up, 'left'), up)
  const next = stepSnake(up);assert.equal(next.direction, 'up');assert.equal(next.queued, null)
  assert.equal(turnSnake(next, 'left').queued, 'left')
})
check('four green apples award points then spawn gold', () => {
  let s = running()
  for (let i = 0; i < GREENS_PER_GOLD; i++) s = stepSnake(foodAhead(s), () => .3)
  assert.equal(s.score, 40);assert.equal(s.greens, 4);assert.equal(s.food!.kind, 'gold')
  assert.equal(s.phase, 'running');assert.equal(s.body.length, 8)
})
check('gold freezes movement and steering until answer and explicit continue', () => {
  const s = stepSnake(foodAhead(running(), 'gold'))
  assert.equal(s.phase, 'quiz');assert.equal(stepSnake(s), s);assert.equal(turnSnake(s, 'up'), s)
  const feedback = answerGold(s, true, () => .4)
  assert.equal(feedback.phase, 'feedback');assert.equal(stepSnake(feedback), feedback)
  assert.equal(resumeSnake(feedback).phase, 'running')
})
check('correct gold answer rewards once and resets green cycle', () => {
  const quiz = stepSnake(foodAhead({ ...running(), score: 40, greens: 4 }, 'gold'))
  const result = answerGold(quiz, true)
  assert.equal(result.score, 40 + GOLD_POINTS);assert.equal(result.golds, 1)
  assert.equal(result.greens, 0);assert.equal(result.food!.kind, 'green')
  assert.equal(answerGold(result, true), result)
})
check('wrong answer subtracts twenty once, score never negative', () => {
  const quiz = stepSnake(foodAhead({ ...running(), score: 40, greens: 4 }, 'gold'))
  const result = answerGold(quiz, false)
  assert.equal(result.score, 20);assert.equal(result.golds, 0);assert.equal(result.correct, false)
  assert.equal(answerGold(result, false), result)
  assert.equal(answerGold({ ...quiz, score: 10 }, false).score, 0)
})
check('pause is stationary; resume clears queued turn', () => {
  const s: SnakeState = { ...running(), phase: 'paused', queued: 'up' }
  assert.equal(stepSnake(s), s);assert.equal(turnSnake(s, 'left'), s)
  assert.equal(resumeSnake(s).queued, null)
})
check('wall and body collisions finish the game', () => {
  const wall = { ...running(), body: [{ x: COLUMNS - 1, y: 2 }, { x: COLUMNS - 2, y: 2 }] }
  assert.equal(stepSnake(wall).phase, 'over')
  const body = { ...running(), body: [{ x: 4, y: 4 }, { x: 5, y: 4 }, { x: 5, y: 5 }, { x: 4, y: 5 }] }
  assert.equal(stepSnake(body).phase, 'over')
})
check('departing tail cell remains legal when not growing', () => {
  const s: SnakeState = { ...running(), direction: 'down', body: [{ x: 4, y: 4 }, { x: 5, y: 4 }, { x: 5, y: 5 }, { x: 4, y: 5 }], food: { x: 0, y: 0, kind: 'green' } }
  assert.equal(stepSnake(s).phase, 'running')
})
check('full board terminates food placement and permits win after gold', () => {
  const body = Array.from({ length: COLUMNS * ROWS }, (_, i) => ({ x: i % COLUMNS, y: Math.floor(i / COLUMNS) }))
  assert.equal(placeFood(body, 'green'), null)
  assert.deepEqual(placeFood(body.slice(1), 'gold', () => .999), { x: 0, y: 0, kind: 'gold' })
  const feedback = answerGold({ ...running(), body, phase: 'quiz', food: null }, true)
  assert.equal(resumeSnake(feedback).phase, 'won')
})
check('word grading handles case, Unicode and whitespace but preserves accents', () => {
  assert.equal(normalizeWord('  Xin  CHÀO  '), normalizeWord('xin chào'))
  assert.equal(normalizeWord('SU\u031b\u0303A'), normalizeWord('sữa'))
  assert.notEqual(normalizeWord('tra'), normalizeWord('trà'))
})
check('restart restores score, body, direction, phase and green counter', () => {
  const s = resumeSnake(createSnake())
  assert.equal(s.score, 0);assert.equal(s.greens, 0);assert.equal(s.golds, 0)
  assert.equal(s.body.length, 4);assert.equal(s.correct, null);assert.equal(s.phase, 'running')
})
console.log(`${count} snake engine checks passed`)
