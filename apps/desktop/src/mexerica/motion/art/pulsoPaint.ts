import type { Context } from './paint'

// Film colors and Portuguese sample copy stay fixed across desktop themes and locales.
export const pulsoCopy = {
  hora: 'SHOW ÀS 22H',
  problema: 'MUDANÇA DE PALCO',
  pedido: 'Palco 05. Corrijam o cartaz e o post.',
  prova: 'Hoje, às 22h.',
  aceite: 'Aprovado',
  assinatura: 'mexerica.app',
} as const
// Keep the printed stage number above the social player's bottom controls.
export const posterBox = { scale: 0.78, top: 48, left: 59.4 }
export const off = '#fff5dc'
export const black = '#141310'
export const orange = '#ff5510'
type Point = [number, number]
type Bounds = [number, number, number, number]
type TypeStyle = [size: number, col?: string, weight?: number]
type Layout = [align: CanvasTextAlign, max?: number, spacing?: number]
const { PI } = Math
const sat = (x: number) => Math.max(0, Math.min(1, x))

export const ease = (t: number, start: number, d: number) => 1 - (1 - sat((t - start) / d)) ** 4
export function smooth(t: number, start: number, d: number) {
  const u = sat((t - start) / d)

  return u * u * (3 - 2 * u)
}

function typography(c: Context) {
  function label(
    s: string,
    [x, y]: Point,
    [size, col = off, weight = 770]: TypeStyle,
    [align, max = 480, spacing = -0.035]: Layout = ['left'],
  ) {
    c.save()
    c.font = `${String(weight)} ${String(size)}px "Nunito Variable", Nunito, sans-serif`
    c.fillStyle = col
    c.letterSpacing = `${String(size * spacing)}px`
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillText(s, x, y, max)
    c.restore()
  }
  function bold(s: string, [x, y, w, h]: Bounds, color: string) {
    c.save()
    c.font = '1000 220px "Nunito Variable", Nunito, sans-serif'
    c.letterSpacing = '-14px'
    c.textBaseline = 'alphabetic'
    const z = c.measureText(s)

    c.translate(x, y)
    c.scale(
      w / (z.actualBoundingBoxLeft + z.actualBoundingBoxRight),
      h / (z.actualBoundingBoxAscent + z.actualBoundingBoxDescent),
    )
    c.fillStyle = color
    c.fillText(s, z.actualBoundingBoxLeft, z.actualBoundingBoxAscent)
    c.restore()
  }

  return { label, bold }
}

export type PulsoFrame = ReturnType<typeof pulsoFrame>
export function pulsoFrame(
  c: Context,
  t: number,
  images: ReadonlyMap<string, CanvasImageSource>,
  copy: ReadonlyMap<string, string>,
) {
  function asset(name: string) {
    const image = images.get(name)

    if (!image) throw new Error('Missing PULSO image')

    return image
  }
  function text(id: keyof typeof pulsoCopy) {
    const value = copy.get(id)?.trim()

    if (!value) return pulsoCopy[id]

    return value
  }
  function tr([x, y]: Point, sc: number, f: () => void, r = 0, k = 1) {
    c.save()
    c.translate(x, y)
    c.rotate(r)
    c.scale(sc, sc)
    c.globalAlpha *= sat(k)
    try {
      f()
    } finally {
      c.restore()
    }
  }
  function rect(
    [x, y, w, h]: Bounds,
    fill: string | CanvasGradient | null,
    r = 0,
    outline?: string,
    sw = 1,
  ) {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (outline) {
      c.strokeStyle = outline
      c.lineWidth = sw
      c.stroke()
    }
  }
  function dots(x: number, y: number, r: number, col: string) {
    c.beginPath()
    c.arc(x, y, r, 0, PI * 2)
    c.fillStyle = col
    c.fill()
  }
  function stroke(d: string, col = off, lw = 2) {
    c.strokeStyle = col
    c.lineWidth = lw
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.stroke(new Path2D(d))
  }
  function icon([x, y]: Point, r: number, n: number, color: string, angle = 0) {
    tr(
      [x, y],
      1,
      () => {
        for (let i = 0; i < n; i++) {
          c.rotate((PI * 2) / n)
          rect([-r * 0.066, -r, r * 0.132, r], color)
        }
      },
      angle,
    )
  }
  function logo(x: number, y: number, w: number) {
    const image = asset('logo')
    const aspect =
      'height' in image &&
      typeof image.height === 'number' &&
      typeof image.width === 'number' &&
      image.width > 0
        ? image.height / image.width
        : 97.15 / 376.47

    c.drawImage(image, x, y, w, w * aspect)
  }
  function cursor(x: number, y: number, when: number) {
    tr(
      [x, y],
      1 - 0.22 * Math.exp(-(((t - when) / 0.075) ** 2)),
      () => {
        const p = smooth(t, when, 0.3)

        if (p > 0)
          rect(
            [-42 * p, -42 * p, 84 * p, 84 * p],
            null,
            42,
            `rgba(255,245,220,${String(1 - p)})`,
            3,
          )
        const d = 'M0 0L4 49L16 36L25 56L36 51L26 31L42 29Z'

        c.fillStyle = off
        c.fill(new Path2D(d))
        stroke(d, black, 2.5)
      },
      -0.082,
    )
  }
  function photo([x, y, w, h]: Bounds, p: CanvasImageSource, r = 0) {
    c.save()
    rect([x, y, w, h], null, r)
    c.clip()
    try {
      c.drawImage(p, x, y, w, h)
    } finally {
      c.restore()
    }
  }
  function darken(amount: number) {
    const g = c.createLinearGradient(0, 0, 0, 980)

    g.addColorStop(0, `rgba(0,0,0,${String(amount)})`)
    g.addColorStop(0.54, 'transparent')
    g.addColorStop(1, '#000000ad')
    rect([0, 0, 540, 960], g)
  }

  return {
    c,
    t,
    asset,
    text,
    tr,
    rect,
    dots,
    stroke,
    ...typography(c),
    icon,
    logo,
    cursor,
    photo,
    darken,
  }
}
