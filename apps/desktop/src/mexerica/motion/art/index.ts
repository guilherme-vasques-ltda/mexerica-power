import { citrus } from './citrus'
import {
  cream,
  gradient,
  ink,
  layer,
  lime,
  oval,
  path,
  sans,
  serif,
  spark,
  textureSeed,
  turn,
} from './paint'

import type { Context } from './paint'

type Script = {
  marca: string
  titulo: string
  destaque: string
  final: string
  versao: 'A' | 'B'
  segundos: number
}

const { min, max, sin, cos } = Math
const ease = (x: number) => 1 - (1 - min(1, max(x, 0))) ** 4

function paper(c: Context) {
  const next = textureSeed()
  const image = c.createImageData(540, 960)
  const bytes = image.data

  for (let j = 0; j < bytes.length; j += 4) {
    const gray = next() < 0.5 ? 255 : 0

    bytes[j] = gray
    bytes[j + 1] = gray
    bytes[j + 2] = gray
    bytes[j + 3] = next() * 16
  }
  c.putImageData(image, 0, 0)
}

function background(c: Context, theme: number) {
  c.fillStyle = [
    gradient(c, [0, 0], [150, 919], '#ed370d', '#ff6214', '#ff8f06'),
    gradient(c, [30, 0], [390, 910], '#002d24', '#00432e', '#006338'),
    '#ffe9a8',
    '#deff83',
  ][theme]
  c.fillRect(0, 0, 540, 960)
  if (theme === 0) {
    c.translate(275, 638)
    for (let i = 0; i < 25; i++) {
      c.rotate(turn / 25)
      path(c, 'M0 0 L-63 -700 H63Z', '#fff69919')
    }
  }
  if (theme === 1) {
    const next = textureSeed()

    for (let i = 0; i < 92; i++) {
      const x = 540 * next()
      const y = 960 * next()
      const r = 1 + 14 * next() ** 4

      oval(c, [x, y], [r, r], '#53d88916', ['#e3ff934a', 1.4])
      oval(c, [x - 0.25 * r, y - 0.52 * r], [r * 0.24, r * 0.16], '#d2ffbb7a')
    }
  }
}

const backgrounds: HTMLCanvasElement[] = []
let texture: HTMLCanvasElement | undefined

function splitCopy(c: Context, copy: string) {
  const [first, ...rest] = copy.split(/[|\n]+/)

  if (rest.length) return [first.trim(), rest.join(' ').trim()].filter(Boolean)
  if (c.measureText(copy).width <= 466) return [copy]
  const words = copy.split(/\s+/)

  if (words.length === 1) {
    // A long word or a language without spaces can split only between graphemes.
    const chars = Array.from(new Intl.Segmenter().segment(copy), (s) => s.segment)
    const middle = Math.ceil(chars.length / 2)

    return [chars.slice(0, middle).join(''), chars.slice(middle).join('')].filter(Boolean)
  }
  const half = c.measureText(copy).width / 2
  let split = 1
  let diff = Infinity

  for (let j = 1; j < words.length; j++) {
    const width = c.measureText(words.slice(0, j).join(' ')).width

    if (Math.abs(width - half) < diff) {
      split = j
      diff = Math.abs(width - half)
    }
  }

  return [words.slice(0, split).join(' '), words.slice(split).join(' ')]
}

function caption(c: Context, copy: string, alternate: boolean, elapsed: number) {
  const size = alternate ? 124 : 99

  c.save()
  c.font = `900 ${String(size)}px ${alternate ? sans : serif}`
  c.letterSpacing = '-3px'
  const words = copy.trim()
  const lines = splitCopy(c, alternate ? words.toUpperCase() : words)
  const widest = max(1, ...lines.map((line) => c.measureText(line).width))
  const scale = min(1, (alternate ? 680 : 525) / widest)
  const height = size * 0.91 * scale

  c.translate(270, 191)
  c.scale(min(scale, 466 / widest), 1)
  lines.forEach((line, i) => {
    const f = ease(elapsed * 2.65 - i * 0.22)
    const y = (i - (lines.length - 1) / 2) * height

    c.globalAlpha = 0.35 + 0.65 * f
    c.save()
    c.translate(alternate ? (1 - 2 * i) * 26 * (1 - f) : 0, y + 30 * (1 - f))
    c.scale(1, scale)
    c.fillText(line, 0, 0)
    c.restore()
  })
  c.restore()
}

function abstract(c: Context, t: number, entry: number, alternate: boolean, accent: string) {
  c.save()
  c.translate(270, 590)
  c.rotate((alternate ? -1 : 1) * (t * 0.36 + entry * 0.55))
  const count = alternate ? 20 : 14

  for (let i = 0; i < count; i++) {
    c.rotate(turn / count)
    const r = 122 + 19 * cos(2 * t + (3 * turn * i) / count)

    c.save()
    c.translate(0, -r)
    c.rotate((alternate ? -0.52 : 0.53) + 0.38 * sin(2 * t + (i * turn) / count))
    c.fillStyle = i % 3 === 0 ? accent : '#ff8f06'
    c.beginPath()
    const length = 57 + 34 * entry

    c.roundRect(-24, -length, 48, length * 2, alternate ? 4 : 24)
    c.fill()
    c.restore()
  }
  spark(c, [0, 0], 31 + 4 * sin(3 * t), accent)
  c.restore()
}

function photo(c: Context, image: HTMLImageElement, t: number, entry: number, alternate: boolean) {
  // Uniform contain, including the entrance movement, keeps the source inside the frame.
  const sign = alternate ? -1 : 1
  const scale = min(450 / image.naturalWidth, 480 / image.naturalHeight)
  const zoom = scale * (0.91 + 0.07 * entry + 0.02 * cos(t * 2))
  const w = image.naturalWidth * zoom
  const h = image.naturalHeight * zoom

  c.save()
  c.translate(270 + 18 * sign * (1 - entry), 586 + 7 * sin(t * 2))
  c.rotate(sign * (0.025 * sin(t * 2) + 0.06 * (1 - entry)))
  c.drawImage(image, -w / 2, -h / 2, w, h)
  c.restore()
}

function signature(c: Context, brand: string, sample: boolean, scene: number) {
  c.font = `900 32px ${serif}`
  c.fillText(brand, 270, 46, 418)
  if (!sample) {
    for (let j = 0; j < 3; j++) {
      c.globalAlpha = j === scene ? 1 : 0.4
      c.fillRect(214 + j * 39, 900, 33, 4)
    }

    return
  }
  c.font = `700 16px ${sans}`
  c.letterSpacing = '3px'
  c.beginPath()
  c.roundRect(116, 881, 308, 42, 23)
  c.strokeStyle = c.fillStyle
  c.lineWidth = 1.6
  c.stroke()
  c.fillText('TANGERINA  /  COM GÁS', 270, 902, 274)
}

/** The same film clock drives thumbnails, playback, seeking and export. */
export function paintMotion(
  canvas: HTMLCanvasElement,
  seconds: number,
  plan: Script,
  image?: HTMLImageElement,
): void {
  const c = canvas.getContext('2d')

  if (!c) throw new Error('Canvas unavailable')
  const time = 8 * min(1, max(0, seconds / plan.segundos))
  const scene = Number(time >= 2) + Number(time >= 5.6)
  const elapsed = time - [0, 2, 5.6][scene]
  const entry = ease(elapsed * 2.4)
  const alternate = plan.versao === 'B'
  const theme = (alternate ? [1, 3, 1] : [0, 1, 2])[scene]
  const accent = [cream, alternate ? lime : cream, ink, ink][theme]
  const sample = !image && plan.marca.trim().toUpperCase() === 'GOMO'

  backgrounds[theme] ??= layer(540, 960, (ctx) => background(ctx, theme))
  texture ??= layer(540, 960, paper)
  c.save()
  try {
    c.setTransform(canvas.width / 540, 0, 0, canvas.height / 960, 0, 0)
    c.drawImage(backgrounds[theme], 0, 0)
    if (image?.naturalWidth && image.naturalHeight) photo(c, image, time, entry, alternate)
    else if (sample) citrus(c, { time, scene, entry, alternate, accent })
    else abstract(c, time, entry, alternate, accent)
    c.fillStyle = accent
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    caption(c, [plan.titulo, plan.destaque, plan.final][scene], alternate, elapsed)
    signature(c, plan.marca, sample, scene)
    c.globalAlpha = 1
    c.drawImage(texture, 0, 0)
  } finally {
    c.restore()
  }
}
