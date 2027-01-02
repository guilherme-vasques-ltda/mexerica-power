import { phrases, reveal } from '../phrasing'
import type { Shot } from '../production'

const yellow = '#ffcb09'
const paper = '#fff9e5'
const navy = '#06104c'
const cobalt = '#123eef'
const unit = (x: number) => Math.max(0, Math.min(x, 1))

function pop(x: number) {
  const q = 1 - unit(x)

  return 1 + 1.5 * q ** 2 - 2.5 * q ** 3
}

// Clip type against the leading or trailing edge of the printed wave on the
// 24 fps base film. The lettering remains independent of the footage.
function clipWave(ctx: CanvasRenderingContext2D, time: number) {
  const frame = Math.floor(time * 24 + 0.00001) / 24

  for (const [cut, duration] of [
    [9.875, 0.33],
    [18.5, 0.28],
    [26.5, 0.36],
  ]) {
    const q = (frame - cut) / duration + 0.5

    if (q <= 0 || q >= 1) continue
    const before = time < cut
    const edge = (2.5 * q - 0.74) * 1920 + (before ? 810 : -130)
    const outer = before ? 1920 : 0

    ctx.beginPath()
    ctx.moveTo(0, outer)
    for (let x = 0; x <= 1080; x += 5) {
      ctx.lineTo(x, edge - 0.44 * (x - 540) + 95 * Math.sin(x * 0.0056 + 2 - q * 4))
    }
    ctx.lineTo(1080, outer)
    ctx.closePath()
    ctx.clip()
  }
}

type Position = [x: number, y: number, size: number]
type Ink = [color: string, maxWidth: number, angle: number, slant: number, shadow: number]
type Strip = [foreground: string, background: string, angle: number, maxWidth?: number]

type Label = { text: string; shown: string; scale?: number }
function lettering(ctx: CanvasRenderingContext2D) {
  function stamp(
    label: Label | undefined,
    position: Position,
    ink: Ink,
    scale: number,
    background?: string,
  ) {
    const [x, y, size] = position
    const [color, max, angle, slant, shadow] = ink

    if (!label?.shown) return
    const { text, shown } = label

    scale = label.scale ?? scale
    if (scale < 0.002) return
    ctx.font = `${size}px "${background ? 'Samba Archivo' : 'Samba Anton'}", sans-serif`
    const box = ctx.measureText(text)
    const height = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent
    const width = box.actualBoundingBoxLeft + box.actualBoundingBoxRight + height * slant
    const w = width + (background ? 0.88 * size : 0)
    const h = height + (background ? 0.52 * size : 0)
    const zoom = scale * Math.min(1, max / w)

    function draw(fill: string, offset: number) {
      ctx.save()
      ctx.translate(x + offset * 0.35, y + offset)
      ctx.rotate((-angle * Math.PI) / 180)
      ctx.scale(zoom, zoom)
      if (background) {
        ctx.fillStyle = background
        ctx.fillRect(-w / 2, -h / 2, w, h)
      }
      ctx.transform(1, 0, -slant, 1, 0, 0)
      ctx.fillStyle = fill
      ctx.fillText(
        shown,
        (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2,
        (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2,
      )
      ctx.restore()
    }
    if (shadow) draw(navy, shadow)
    draw(color, 0)
  }

  function stripe(text: Label | undefined, position: Position, strip: Strip, scale: number) {
    const [fg, bg, angle, max = 870] = strip

    if (text?.scale || scale >= 0.03) stamp(text, position, [fg, max, angle, 0.07, 0], scale, bg)
  }

  return { words: stamp, stripe }
}

function titleFrame(ctx: CanvasRenderingContext2D, time: number, shot: Shot) {
  const { words, stripe } = lettering(ctx)
  const t = time - shot.inicio
  const timed = Boolean(shot.ritmo)
  const parts = phrases(shot, true).map((g) => ({
    text: g.text,
    shown: timed ? reveal(g, t) : g.text,
    scale: timed ? 0.94 + 0.06 * pop((t - g.at) / 0.15) : undefined,
    at: g.at,
    end: g.end,
  }))
  const [a, b, c] = parts
  const enter = (at: number, length: number) => pop((t - at) / length)
  const caption = (at: number, y: number) =>
    stripe(a, [510, y, 72], [navy, yellow, 3, 866], enter(at - 0.04, 0.18))

  return { words, stripe, parts, a, b, c, t, timed, enter, caption, id: shot.id }
}

type Title = ReturnType<typeof titleFrame>

function opening(title: Title) {
  const { id, a, b, c, t, timed, enter, caption, words, stripe } = title

  switch (id) {
    case 'plano01':
      stripe(a, [564, 1037, 64], [yellow, navy, 4], enter(0.25, 0.2))
      break
    case 'plano02':
      words(a, [518, 737, 563], [yellow, 850, 5, 0.15, 22], enter(-0.085, 0.22))
      stripe(b, [522, 1015, 96], [paper, cobalt, 5], enter(0.54, 0.17))
      if (timed || t >= 1.25)
        words(c, [500, 1289, 214], [paper, 813, 5, 0.125, 14], enter(1.208, 0.17))
      break
    case 'plano03':
      caption(0.045, 1380)
      break
    case 'plano04':
      words(a, [510, 1290, 283], [yellow, 860, 5, 0.14, 12], enter(-0.03, 0.17))
      break
    case 'plano05':
      stripe(a, [511, 1110, 115], [navy, yellow, 5], enter(-0.038, 0.16))
      break
    default:
      caption(0.04, 1380)
  }
}

function production(title: Title) {
  const { id, a, b, c, t, timed, enter, caption, words, stripe, parts } = title

  switch (id) {
    case 'plano07': {
      const exit = parts.length === 1 ? 1 : (1 - unit((t - 0.75) / 0.1)) ** 3

      if (!timed || t < a.end)
        stripe(a, [517, 1430, 102], [navy, yellow, 6], enter(-0.045, 0.2) * exit)
      stripe(b, [510, 1303, 72], [paper, navy, 4], enter(2.08, 0.17))
      words(c, [510, 1472, 133], [yellow, 885, 4, 0.14, 12], enter(2.52, 0.2))
      break
    }
    case 'plano09':
      words(a, [502, 670, 155], [paper, 850, 6, 0.13, 10], enter(-0.064, 0.18))
      words(b, [485, 942, 363], [paper, 932, 6, 0.13, 18], enter(0.25, 0.24))
      break
    case 'plano13':
    case 'plano14': {
      const last = id === 'plano14'
      const beat = Math.max(
        0,
        parts.findLastIndex((p) => t + 1e-7 >= p.at),
      )
      const index = last ? 0 : Math.min(parts.length - 1, beat)
      const dt = t - (last ? 0.005 : parts[index].at)
      const scale = (0.47 + 0.53 * pop(dt / 0.17)) * (0.97 + 0.068 * unit(dt))

      words(parts[index], [492, 830, 680], [last ? paper : yellow, 962, 6, 0.14, 24], scale)
      if (last) stripe(b, [512, 1160, 99], [yellow, navy, 6], pop((dt - 0.08) / 0.18))
      break
    }
    default:
      caption(0.04, 1380)
  }
}

function signature({ parts, t, words, enter }: Title) {
  const intro = parts.length >= 3

  if (intro && t + 1e-7 < parts[0].end)
    return words(parts[0], [510, 1330, 200], [paper, 800, 5, 0.15, 12], enter(0.095, 0.19))
  const [first, second] = intro ? parts.slice(1) : parts

  words(first, [506, 1260, 166], [paper, 837, 5, 0.12, 14], enter(intro ? 0.79 : 0.1, 0.2))
  words(second, [518, 1460, 207], [yellow, 900, 5, 0.12, 14], enter(intro ? 1.68 : 0.4, 0.22))
}

function delivery(title: Title) {
  const { id, a, b, t, enter, caption, words } = title

  switch (id) {
    case 'plano15':
      words(a, [510, 1090, 283], [yellow, 860, 5, 0.14, 12], enter(-0.03, 0.17))
      break
    case 'plano17':
      if (title.timed || t >= 0.06) caption(0.08, 1350)
      break
    case 'plano18':
      if (title.timed || (t >= 0.125 && t < 1.25)) caption(0.155, 1407)
      break
    case 'plano19':
      if (title.timed || t < 1.1) caption(0.04, 1410)
      break
    case 'plano20':
      words(a, [517, 1228, 196], [paper, 721, 5, 0.13, 12], enter(-0.025, 0.2))
      words(b, [501, 1401, 156], [yellow, 890, 5, 0.13, 11], enter(0.285, 0.2))
      break
    case 'plano21':
      signature(title)
      break
    default:
      // Footage-only scenes can also receive a caption in the editor.
      caption(0.04, 1380)
  }
}

export function paintSamba(canvas: HTMLCanvasElement, time: number, shot: Shot): void {
  if (!shot.texto.trim()) return
  const ctx = canvas.getContext('2d')

  if (!ctx) throw new Error('Missing canvas')
  ctx.save()
  ctx.setTransform(canvas.width / 1080, 0, 0, canvas.height / 1920, 0, 0)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.direction = 'ltr'
  clipWave(ctx, time)
  const title = titleFrame(ctx, time, shot)

  if (shot.id < 'plano07') opening(title)
  else if (shot.id < 'plano15') production(title)
  else delivery(title)
  ctx.restore()
}
