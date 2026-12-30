import { COLUMNS, ROWS, type Cell, type SnakeState } from './snakeEngine'

export const CELL_SIZE = 30
export function paintSnake(
  ctx: CanvasRenderingContext2D,
  state: SnakeState,
  previous: Cell[],
  progress: number,
) {
  const w = COLUMNS * CELL_SIZE,
    h = ROWS * CELL_SIZE
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#eee5d7'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#d1bfaa'
  for (let x = 15; x < w; x += CELL_SIZE)
    for (let y = 15; y < h; y += CELL_SIZE) {
      ctx.beginPath()
      ctx.arc(x, y, 1, 0, Math.PI * 2)
      ctx.fill()
    }
  if (state.food) {
    const { x, y, kind } = state.food
    const px = x * CELL_SIZE + 15,
      py = y * CELL_SIZE + 15
    ctx.save()
    ctx.translate(px, py)
    if (kind === 'gold') {
      ctx.fillStyle = '#bd89232b'
      ctx.beginPath()
      ctx.arc(0, 0, 22, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#bb872a'
      ctx.lineWidth = 1.5
      ctx.setLineDash([2, 4])
      ctx.beginPath()
      ctx.arc(0, 0, 20, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.fillStyle = kind === 'gold' ? '#bd8226' : '#647d4a'
    ctx.beginPath()
    ctx.moveTo(0, -7)
    ctx.bezierCurveTo(-17, -17, -15, 15, -2, 12)
    ctx.bezierCurveTo(15, 17, 17, -17, 0, -7)
    ctx.fill()
    ctx.strokeStyle = '#66503b'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(0, -7)
    ctx.quadraticCurveTo(-1, -13, 3, -15)
    ctx.stroke()
    ctx.fillStyle = kind === 'gold' ? '#e6c46b' : '#9eb276'
    ctx.beginPath()
    ctx.ellipse(6, -12, 5, 2.5, -0.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff5d5b0'
    ctx.beginPath()
    ctx.ellipse(-6, -2, 2, 4, 0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  const points = state.body.map((cell, i) => {
    const from = previous[i] ?? previous[previous.length - 1] ?? cell
    return {
      x: (from.x + (cell.x - from.x) * progress) * CELL_SIZE + 15,
      y: (from.y + (cell.y - from.y) * progress) * CELL_SIZE + 15,
    }
  })
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 23
  ctx.strokeStyle = '#ac927b55'
  ctx.beginPath()
  points.forEach((p, i) =>
    i ? ctx.lineTo(p.x, p.y + 3) : ctx.moveTo(p.x, p.y + 3),
  )
  ctx.stroke()
  ctx.strokeStyle = '#80634b'
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
  ctx.stroke()
  for (let i = 1; i < points.length; i++) {
    const p = points[i]
    ctx.fillStyle = '#e0ccac55'
    ctx.beginPath()
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
    ctx.fill()
  }
  const head = points[0]
  ctx.translate(head.x, head.y)
  const angle = {
    right: 0,
    down: Math.PI / 2,
    left: Math.PI,
    up: -Math.PI / 2,
  }[state.direction]
  ctx.rotate(angle)
  ctx.fillStyle = '#4e392b'
  ctx.beginPath()
  ctx.roundRect(-13, -13, 27, 26, 10)
  ctx.fill()
  for (const y of [-7, 7]) {
    ctx.fillStyle = '#fff6e8'
    ctx.beginPath()
    ctx.arc(5, y, 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#35271f'
    ctx.beginPath()
    ctx.arc(6.5, y, 2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}
