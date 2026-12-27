import { frameAt, wordsOf } from '../phrasing.ts'

import type { Production, Shot } from '../productionTypes.ts'

function words(line: string) {
  return wordsOf(line).map((word) => {
    const token = word.normalize().replace(/^[\p{Ps}\p{Pi}"']+/u, '')
    let end = token.length

    while (end && /[\p{Pe}\p{Pf}"'.,:;!?…。，！？؟]/u.test(token[end - 1])) end--

    return token.slice(0, end)
  })
}

// A repeated preposition makes a distracting title on its own.
const connectors = new Set(
  'a as o os de da das do dos e em no na nos nas pra para por que um uma com the and in to of for'.split(
    ' ',
  ),
)

// Keep the outgoing spelling. Prefer an exact figure, then the longest shared
// word. Never turn 100 into 10 or show an unspoken part of a timed line.
function match(from: string, to: string) {
  const next = new Set(words(to).map((w) => w.toLowerCase()))
  let selected = { word: '', index: -1, score: 0 }

  words(from).forEach((word, index) => {
    const key = word.toLowerCase()

    if (!/[\p{L}\p{N}]/u.test(word) || connectors.has(key) || !next.has(key)) return
    const score = word.length + (/\p{N}/u.test(word) ? 200 : 0)

    if (score > selected.score) selected = { word, index, score }
  })

  return selected
}

export function sharedWord(from: string, to: string) {
  return match(from, to).word
}

// Expand a dot into a ring around the picture, then draw it back into a dot.
// The leading and trailing edges follow the same curve on both sides of the cut.
function orbit(
  ctx: CanvasRenderingContext2D,
  phase: number,
  color: string,
  ink: string,
  focus?: [number, number, number],
) {
  const open = (1 - phase * phase) ** 3
  const cx = focus ? focus[0] * 540 : 270
  const cy = focus ? focus[1] * 960 : 145
  const x = focus ? cx + phase * (phase < 0 ? cx + 65 : 605 - cx) : cx + 335 * phase
  const y = cy - 35 * Math.sin(phase * Math.PI)
  const r = 9 + open * ((focus ? focus[2] * 270 : 57) - 9)
  const inner = focus ? open * r * 0.7 : open * 40

  ctx.beginPath()
  ctx.arc(x, y, r, 0, 2 * Math.PI)
  ctx.moveTo(x + inner, y)
  ctx.arc(x, y, inner, 0, 2 * Math.PI)
  ctx.strokeStyle = ink
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.fillStyle = color
  ctx.fill('evenodd')
}

// Print the word as a window through the brand ribbon. Only the original
// picture under the glyphs survives inside the clip, even when seeking backward.
type Anchor = { x: number; y: number; width: number }
function windowWord(
  ctx: CanvasRenderingContext2D,
  word: string,
  phase: number,
  color: string,
  anchor?: Anchor,
) {
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const box = ctx.measureText(word)
  const width = box.actualBoundingBoxRight + box.actualBoundingBoxLeft
  const height = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent
  const scale = Math.min(1, 374 / width, 72 / height)
  const half = Math.max(80, (width * scale) / 2 + 32)
  // Scale the complete glyph run so 100 never reads as 10 on the way in.
  const travel = Math.sign(phase) * phase ** 4

  if (anchor) {
    const p = phase ** 2 * (3 - 2 * Math.abs(phase))
    const zoom = 1 + (Math.min(1, anchor.width / Math.max(1, width * scale)) - 1) * p

    ctx.translate(270 + (anchor.x - 270) * p, 400 + (anchor.y - 400) * p)
    ctx.rotate(-0.055 * (1 - p))
    ctx.scale(zoom, zoom)
  } else {
    ctx.translate(270 + 268 * travel, 145)
    ctx.rotate(-0.055)
    ctx.scale(1 - Math.abs(travel), 1 - Math.abs(travel))
  }
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(-half + 10, -52)
  ctx.lineTo(half + 10, -52)
  ctx.lineTo(half - 10, 52)
  ctx.lineTo(-half - 10, 52)
  ctx.closePath()
  ctx.clip()

  // Tint the moving picture for contrast, including pale footage on yellow.
  const brightness = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))

  ctx.fillStyle =
    brightness[0] * 0.3 + brightness[1] * 0.59 + brightness[2] * 0.11 > 140
      ? 'rgba(0,0,0,.68)'
      : 'rgba(255,255,255,.72)'
  ctx.fillRect(-270, -70, 540, 140)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.scale(scale, scale)
  ctx.fillStyle = 'black'
  ctx.fillText(
    word,
    (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2,
    (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2,
  )
  ctx.restore()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = color
  ctx.fillRect(-270, -70, 540, 140)
}

function join(from: Shot, to: Shot, time: number) {
  // No carried word may escape an incoming wipe before the mask reveals it.
  const carry =
    from.ponte === 'palavra' && !to.ficha?.mascara ? match(from.texto, to.texto) : undefined
  const word = carry?.word
  const start = carry && word ? (from.ritmo?.[carry.index] ?? 0) : 0
  // Two consecutive handoffs cannot overlap, even on short scenes.
  const half = Math.min(
    word ? 0.38 : 0.28,
    (to.fim - to.inicio) * 0.45,
    (from.fim - from.inicio) * 0.45,
    from.fim - from.inicio - start,
    from.ficha?.mascara
      ? from.fim - (frameAt(from.inicio) + from.ficha.mascara.fim) / 30
      : Infinity,
  )

  if (half > 0 && Math.abs(time - from.fim) < half)
    return {
      focus: from.ficha?.foco,
      phase: (time - from.fim) / half,
      word,
      index: word ? (time < from.fim ? carry.index : match(to.texto, word).index) : undefined,
    }
}

export function currentJoin(plan: Production, index: number, time: number) {
  for (const i of [index - 1, index]) {
    if (i < 0 || i + 1 >= plan.cenas.length) continue
    const from = plan.cenas[i]

    if (!from.ponte || Math.abs(time - from.fim) >= 0.38) continue
    const link = join(from, plan.cenas[i + 1], time)

    if (link) return link
  }
}

export function paintContinuity(
  canvas: HTMLCanvasElement,
  plan: Production,
  link: ReturnType<typeof currentJoin>,
  anchor?: Anchor,
) {
  const samba = plan.estilo === 'samba'

  if (!link || (plan.estilo && !samba)) return
  const ctx = canvas.getContext('2d')

  if (!ctx) throw new Error('Missing canvas')
  const color = samba ? '#ffcb09' : (plan.marca?.destaque ?? '#f4e8be')
  const ink = samba ? '#06104c' : (plan.marca?.tinta ?? '#181612')

  ctx.save()
  ctx.setTransform(canvas.width / 540, 0, 0, canvas.height / 960, 0, 0)
  if (link.word) {
    const family = plan.marca?.fonte === 'serifa' ? 'Fraunces' : 'Nunito Variable'

    ctx.font = samba ? '92px "Samba Anton", sans-serif' : `900 92px "${family}", sans-serif`
    windowWord(ctx, link.word, link.phase, color, anchor)
  } else orbit(ctx, link.phase, color, ink, link.focus)
  ctx.restore()
}
