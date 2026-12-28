import type { Production } from '../../production'

export const { PI, sin, cos } = Math
export const tau = PI * 2
export const ink = '#2c190e',
  cream = '#fff8e7',
  orange = '#ff681c',
  leaf = '#164b37',
  lime = '#d5ee7c',
  butter = '#ffcf49',
  green = '#3e8950',
  purple = '#d6beff'
const sat = (x: number) => Math.max(0, Math.min(1, x))

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const at = (t: number, a: number, d: number) => sat((t - a) / d)
export function smooth(t: number, a: number, d: number) {
  const p = at(t, a, d)

  return p * p * (3 - 2 * p)
}
export const out = (t: number, a: number, d: number) => 1 - (1 - at(t, a, d)) ** 4
export function pop(t: number, a: number, d: number) {
  const k = at(t, a, d)

  return 1 - Math.cos(1.5 * PI * k) * (1 - k) ** 3
}

// Balance the two display lines. Give the line with smaller type more space.
export function lines(text: string, pivot = 0.54) {
  const words = text.trim().split(/\s+/u)

  if (words.length === 1) return [words[0], '']
  const target = pivot * text.length
  let split = 1

  for (let i = 2; i < words.length; i++) {
    if (
      Math.abs(words.slice(0, i).join(' ').length - target) <
      Math.abs(words.slice(0, split).join(' ').length - target)
    )
      split = i
  }

  return [words.slice(0, split).join(' '), words.slice(split).join(' ')]
}

type Point = [number, number]
type Bounds = [number, number, number, number]
type Signature = [number, string?, number?]
type Layout = [number, CanvasTextAlign?, ('N' | 'F')?, number?]
type Brush = string | CanvasGradient | null

export function paint(g: CanvasRenderingContext2D, images: ReadonlyMap<string, HTMLImageElement>) {
  function layer([x, y, r, s]: Bounds, draw: () => void, a = 1) {
    if (a <= 0 || !s) return
    g.save()
    g.translate(x, y)
    g.rotate(r)
    g.scale(s, s)
    g.globalAlpha *= sat(a)
    try {
      draw()
    } finally {
      g.restore()
    }
  }
  function box([x, y, w, h]: Bounds, col: Brush, r: number | number[] = 0, b?: string, lw = 1) {
    if (!w || !h) return
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    if (col) {
      g.fillStyle = col
      g.fill()
    }
    if (b) {
      g.strokeStyle = b
      g.lineWidth = lw
      g.stroke()
    }
  }
  function oval(x: number, y: number, w: number, h: number, col: string) {
    g.beginPath()
    g.ellipse(x, y, w, h, 0, 0, tau)
    g.fillStyle = col
    g.fill()
  }
  function dot(x: number, y: number, r: number, col: string) {
    oval(x, y, r, r, col)
  }
  function path(d: string, col: Brush, b?: string, lw = 1) {
    const p = new Path2D(d)

    if (col) {
      g.fillStyle = col
      g.fill(p)
    }
    if (b) {
      g.lineWidth = lw
      g.lineJoin = 'round'
      g.lineCap = 'round'
      g.strokeStyle = b
      g.stroke(p)
    }
  }
  function line([x, y, u, v]: Bounds, col: string, w = 2) {
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(u, v)
    g.lineCap = 'round'
    g.strokeStyle = col
    g.lineWidth = w
    g.stroke()
  }
  function type(
    s: string,
    [x, y]: Point,
    [size, col = ink, weight = 1000]: Signature,
    [width, align = 'center', family, tracking = -0.045]: Layout = [999],
  ) {
    g.save()
    g.textAlign = align
    g.textBaseline = 'alphabetic'
    g.font = `${String(weight)} ${String(size)}px "${family === 'F' ? 'Fraunces' : 'Nunito Variable'}", sans-serif`
    g.letterSpacing = `${String(size * tracking)}px`
    const m = g.measureText(s),
      fit = Math.min(1, width / Math.max(m.width, 1))

    g.translate(x, y)
    g.scale(fit, fit)
    g.fillStyle = col
    g.fillText(s, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
    g.restore()
  }
  function img(key: string, x: number, y: number, w: number) {
    const im = images.get(key)

    if (!im) throw new Error('Missing launch image')
    const h = (w * im.naturalHeight) / im.naturalWidth

    g.drawImage(im, x - w / 2, y - h / 2, w, h)
  }

  return { g, layer, box, oval, dot, path, line, type, img }
}
function decorations(p: ReturnType<typeof paint>) {
  const { layer, oval, dot, path } = p

  function bloom([x, y]: Point, r: number, color: string, rot = 0, n = 12) {
    layer([x, y, rot, r], () => {
      for (let i = 0; i < n; i++) {
        p.g.rotate(tau / n)
        oval(0, -0.62, 0.23, 0.4, color)
      }
      dot(0, 0, 0.5, color)
    })
  }
  function sprout(x: number, y: number, r: number, rot: number, col = leaf) {
    layer([x, y, rot, r], () => {
      path('M0 0 Q-46 -5 -43 -41 Q1 -45 0 0 M2 -3 Q-3 -54 63 -59 Q56 -1 2 -3', col)
      path('M-26 -27 Q-12 -17 0 0 Q12 -24 38 -39', null, '#ffffff42', 2)
    })
  }
  function fruit(x: number, y: number, r: number, a = 0) {
    layer([x, y, a, r], () => {
      oval(0, 0, 1, 0.92, orange)
      sprout(0, -0.83, 0.014, 0.25, green)
      dot(-0.58, -0.16, 0.054, '#f9bf3b')
      dot(-0.52, -0.34, 0.04, '#f9bf3b')
    })
  }
  function flower(x: number, y: number, r: number, col: string) {
    bloom([x, y], r, col, 0.25, 7)
    dot(x, y, r * 0.35, butter)
  }
  function point(x: number, y: number, t: number, hit: number) {
    const h = 1 - 0.22 * Math.sin(at(t, hit - 0.063, 0.14) * PI)

    layer([x, y, 0.08, h], () => path('M0 0L6 52L18 39L28 60L41 54L30 33L49 30Z', ink, cream, 3))
  }

  return { bloom, sprout, fruit, flower, point }
}

export function frame(
  g: CanvasRenderingContext2D,
  images: ReadonlyMap<string, HTMLImageElement>,
  edit: Production,
  paper: HTMLCanvasElement,
) {
  const L = g.canvas.width > g.canvas.height,
    W = L ? 960 : 540,
    H = L ? 540 : 960
  const p = paint(g, images)
  const event = edit.evento

  if (!event) throw new Error('Missing launch event')
  const name = lines(event.nome, 0.59)
  const text = (id: string) => edit.cenas.find((s) => s.id === id)?.texto ?? ''

  function bg(col: string) {
    g.fillStyle = col
    g.fillRect(-3, -3, W + 6, H + 6)
  }

  return { ...p, ...decorations(p), paper, bg, L, W, H, event, name, text }
}
export type Frame = ReturnType<typeof frame>
