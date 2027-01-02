import type { Shot } from '../production'
import type { Context } from './paint'

// Ink on paper. The disc takes the weight of the first headline, splits in
// two, closes again and becomes the mark above the last line.
const ink = '#181714'
const paper = '#fff3d9'
const peel = '#ff5414'
const turn = 2 * Math.PI
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => 1 - (1 - clamp(x)) ** 4
const approach = (x: number) => clamp(x) ** 3

function lines(c: Context, copy: string) {
  const words = copy.split(/\s+/u)

  if (words.length === 2 && copy.length <= 22) return words
  if (copy.length <= 11) return [copy]
  const count = Math.min(9, Math.ceil(copy.length / 12))
  const target = Math.max(1, c.measureText(copy).width / count)
  const result: string[] = []
  let line = ''

  for (const word of words) {
    const width = c.measureText(word).width

    if (line && c.measureText(line).width + width / 2 > target) {
      result.push(line)
      line = ''
    }
    if (width > target * 1.6) {
      // Respect combined marks, emoji and scripts without space-separated words.
      for (const { segment } of new Intl.Segmenter().segment(word)) {
        if (line && c.measureText(line).width >= target) {
          result.push(line)
          line = ''
        }
        line += segment
      }
    } else {
      line = line ? `${line} ${word}` : word
    }
  }

  return [...result, line]
}

function headline(c: Context, copy: string, beat: number) {
  c.font = '1000 144px "Nunito Variable", sans-serif'
  c.textBaseline = 'alphabetic'
  c.textAlign = 'left'
  c.letterSpacing = '-8px'
  const rows = lines(c, copy)
  const center = beat === 3 ? 692 : 286
  const height = beat === 3 ? 220 : 317
  const step = height / rows.length
  const glyphs = rows.map((text, i) => {
    const m = c.measureText(text)
    const w = Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight)
    const h = Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)
    const scale = Math.min((step - 12) / h, 2.05, 446 / w)
    const y = center + (i - (rows.length - 1) / 2) * step

    return () => {
      c.save()
      c.translate(270 - (w * scale) / 2, y - (h * scale) / 2)
      c.scale(scale, scale)
      c.fillText(text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent)
      c.restore()
    }
  })

  return () => {
    for (const draw of glyphs) draw()
  }
}

function disc(c: Context, r: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.arc(0, 0, r, 0, turn)
  c.fill()
}

function arrow(c: Context, color: string) {
  c.fillStyle = color
  c.fill(new Path2D('M-34 -107H34V7L99 -58L145 -12L0 133L-145 -12L-99 -58L-34 7Z'))
}

type Beat = (c: Context, p: number, draw: () => void) => void

const drop: Beat = (c, p, draw) => {
  const lift = ease(p / 0.09)
  const fall = approach((p - 0.09) / 0.17)
  const force = ease((p - 0.26) / 0.06) * (1 - ease((p - 0.32) / 0.16))
  const dy = -48 - 19 * lift + 67 * fall

  c.save()
  c.translate(270, 470 + dy + 13 * force)
  c.scale(1 + 0.03 * force, 1 - 0.1 * force)
  c.translate(-270, -470)
  c.fillStyle = ink
  draw()
  c.restore()
  c.translate(270, 674 + 14 * force)
  c.scale(1 + 0.07 * force, 1 - 0.2 * force)
  disc(c, 182, peel)
  c.translate(0, -32 + 32 * fall)
  arrow(c, ink)
}

const branch: Beat = (c, p, draw) => {
  const split = ease((p - 0.075) / 0.28)
  const tension = ease(p / 0.075) * (1 - split)

  for (const side of [-1, 1]) {
    c.save()
    c.beginPath()
    c.rect(0, side < 0 ? 0 : 286, 540, 286)
    c.clip()
    c.translate(side * (29 * (1 - split) - 7 * tension), side * 9 * split)
    c.fillStyle = paper
    draw()
    c.restore()
    c.save()
    c.translate(270 + side * (39 * split - 5 * tension), 674)
    c.rotate(-side * 0.16 * split)
    c.beginPath()
    c.rect(side < 0 ? -220 : 0, -220, 220, 440)
    c.clip()
    disc(c, 182, peel)
    c.translate(side * 95 * split, 0)
    c.rotate(side * 0.45 * split)
    c.scale(1 - 0.47 * split, 1 - 0.47 * split)
    arrow(c, ink)
    c.restore()
  }
}

const assemble: Beat = (c, p, draw) => {
  c.fillStyle = ink
  const rise = ease(p / 0.31)

  c.save()
  c.globalAlpha = rise
  c.translate(0, 65 * (1 - rise))
  draw()
  c.restore()
  c.translate(270, 674)
  const gap = 39 * (1 - ease((p - 0.105) / 0.29))

  for (const side of [-1, 1]) {
    c.save()
    c.translate(gap * side, 0)
    c.beginPath()
    c.rect(side < 0 ? -215 : 0, -210, 215, 420)
    c.clip()
    disc(c, 182, paper)
    c.restore()
  }
  const confirm = ease((p - 0.29) / 0.21)

  if (confirm > 0) {
    c.strokeStyle = ink
    c.lineWidth = 57
    c.setLineDash([337 * confirm, 400])
    c.stroke(new Path2D('M-113 1L-35 79L115 -78'))
    c.setLineDash([])
  }
}

const lock: Beat = (c, p, draw) => {
  const snap = ease((p - 0.065) / 0.23)
  const wind = ease(p / 0.065)
  const impact = ease((p - 0.295) / 0.06) * (1 - ease((p - 0.355) / 0.12))

  c.save()
  c.translate(270, 315 + 13 * impact)
  c.rotate((0.18 * wind - 0.83) * (1 - snap))
  for (let j = 0; j < 14; j++) {
    c.rotate(turn / 14)
    c.fillStyle = peel
    c.fillRect(-18, 46 + 83 * (1 - snap), 36, 157 + 10 * impact)
  }
  disc(c, 31 * ease((p - 0.24) / 0.18), paper)
  c.restore()
  c.translate(0, 51 * (1 - snap) - 6 * impact)
  c.fillStyle = paper
  draw()
  const width = 456 * ease((p - 0.26) / 0.19)

  c.fillStyle = peel
  c.fillRect(270 - width / 2, 799, width, 6)
}

const actions = [drop, branch, assemble, lock]
const stock = [paper, ink, peel, ink]

export function paintKinetic(
  canvas: HTMLCanvasElement,
  time: number,
  shot: Shot,
  index: number,
  logo?: CanvasImageSource,
): void {
  const c = canvas.getContext('2d')

  if (!c) throw new Error('Canvas unavailable')
  const beat = index % 4
  const p = clamp((time - shot.inicio) / (shot.fim - shot.inicio))

  c.save()
  try {
    c.setTransform(canvas.width / 540, 0, 0, canvas.height / 960, 0, 0)
    c.fillStyle = stock[beat]
    c.fillRect(0, 0, 540, 960)
    const copy = (shot.texto.trim() || shot.objetivo).trim()

    const brand = beat === 3 && logo && copy.toLowerCase() === 'mexerica'
    const paint =
      brand && logo ? () => c.drawImage(logo, 52, 603, 436, 112.5) : headline(c, copy, beat)

    actions[beat](c, p, paint)
  } finally {
    c.restore()
  }
}
