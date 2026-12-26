import { showing, result } from './messages'
import { sin, ink, leaf, smooth, out } from './paint'

import type { Frame } from './paint'

function header(f: Frame) {
  const { box, dot, line, type, img, event } = f

  box([0, 0, 500, 100], '#fffdf5')
  img('fruta', 51, 55, 55)
  type(event.nome, [94, 44], [27, ink, 950], [299, 'left'])
  type('Dani, Caio e Lume', [94, 78], [20, '#745e4e', 700], [268, 'left'])
  for (let i = 0; i < 3; i++) dot(429 + i * 12, 56, 3.3, ink)
  line([0, 100, 500, 100], '#e9e2d1', 1.6)
}
function heading(f: Frame, t: number, done: boolean) {
  const { layer, type, img, L } = f

  const a = out(t, done ? 14.83 : 4.91, 0.5)
  const cx = L ? 191 : 270

  layer(
    [cx, (L ? 250 : 125) + 24 * (1 - a), 0, 1],
    () => {
      type(
        done ? 'Todo mundo' : 'Um grupo.',
        [0, L ? -35 : -27],
        [L ? 51 : 58, ink, 1000],
        [L ? 342 : 474],
      )
      type(
        done ? 'participa.' : 'Um pedido.',
        [0, L ? 27 : 35],
        [L ? 63 : 67, leaf, 900],
        [L ? 346 : 465, 'center', 'F', -0.026],
      )
    },
    a,
  )
  if (L) {
    img('claro', cx, 75, 209)
    layer([cx, 410 + 4 * sin(t * 4), -0.09 * sin(t * 2), 1], () => {
      img(done ? 'base-comemorar' : 'designer-acenar', 0, 0, 175)
    })
  }
}
export function view(f: Frame, t: number, done: boolean) {
  const { L } = f

  const x = L ? 678 : 270
  const a = out(t, 4.92, 0.48)
  const scroll = done ? smooth(t, 15.35, 0.62) : smooth(t, 6.37, 0.55)
  const last = smooth(t, 9.5, 0.57)
  const mid = smooth(t, 8.01, 0.54)
  const limit = done ? 432 + 66 * scroll : 532 - 55 * last
  const ymax = L ? limit : 668
  const bottom = done ? 620 + 160 * scroll : 337 + 155 * scroll + 148 * mid + 140 * last
  const p = Math.min(ymax, bottom)
  const scale = L ? 0.936 : 0.925
  const y = (L ? 269 : 512) + (1 - a) * 70

  return { x, y, scale, p, dy: bottom - p }
}
export function chat(f: Frame, t: number, done = false) {
  const { g, layer, box, dot, bg } = f

  bg('#f6edd6')
  heading(f, t, done)
  const { x, y, scale, p, dy } = view(f, t, done)
  const a = out(t, 4.92, 0.44)

  layer(
    [x, y, -0.013 * (1 - a), scale],
    () => {
      box([-249, -p / 2 + 8, 501, p + 3], '#45301a13', 30)
      box([-250, -p / 2, 500, p], '#fffdf5', 27, '#dfd5bf', 1.5)
      g.save()
      g.translate(-250, -p / 2)
      box([0, 0, 500, p], null, 27)
      g.clip()
      g.translate(0, -dy)
      header(f)
      if (done) result(f, t)
      else showing(f, t)
      g.restore()
    },
    a,
  )
  if (!done && t > 11.09) {
    const center = x + scale * 158

    dot(center, y + scale * (709 - dy - p / 2), smooth(t, 11.09, 0.41) * 1100, leaf)
  }
}
