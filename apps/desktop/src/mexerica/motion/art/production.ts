import { revealFraction } from '../shotBoard.ts'
import { wordsOf } from '../phrasing.ts'
import type { Brand } from '../book'
import type { Shot } from '../production'

// Leave the picture unobstructed when the scene only calls for footage.
export function paintShot(
  canvas: HTMLCanvasElement,
  time: number,
  shot: Shot,
  source?: HTMLVideoElement | HTMLImageElement,
  brand?: Brand,
  carried?: number,
) {
  const ctx = canvas.getContext('2d')

  if (!ctx) throw new Error('Missing canvas')
  const progress = Math.max(0, Math.min(1, (time - shot.inicio) / (shot.fim - shot.inicio)))
  const rise = 1 - (1 - Math.min(1, progress * 6)) ** 4

  ctx.save()
  ctx.setTransform(canvas.width / 540, 0, 0, canvas.height / 960, 0, 0)
  ctx.fillStyle = brand?.tinta ?? '#181612'
  ctx.fillRect(0, 0, 540, 960)
  if (source) {
    const w = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth
    const h = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight
    const scale = Math.max(540 / w, 960 / h)

    ctx.drawImage(source, (540 - w * scale) / 2, (960 - h * scale) / 2, w * scale, h * scale)
    if (shot.texto) {
      const shade = ctx.createLinearGradient(0, 240, 0, 960)

      shade.addColorStop(0, 'rgba(0,0,0,0)')
      shade.addColorStop(0.7, 'rgba(0,0,0,.74)')
      shade.addColorStop(1, 'rgba(0,0,0,.87)')
      ctx.fillStyle = shade
      ctx.fillRect(0, 0, 540, 960)
    }
  }
  const copy =
    (shot.ritmo ? wordsOf(shot.texto).join(' ') : shot.texto) || (source ? '' : shot.objetivo)

  let anchor: { x: number; y: number; width: number } | undefined

  if (copy) {
    const visibleWidth = 540 * revealFraction(shot, time)

    if (visibleWidth < 540) {
      ctx.beginPath()
      ctx.rect(
        shot.ficha?.mascara?.lado === 'direita' ? 540 - visibleWidth : 0,
        0,
        visibleWidth,
        960,
      )
      ctx.clip()
    }
    const size = copy.length <= 24 ? 68 : copy.length <= 64 ? 52 : 36

    ctx.font = `900 ${size}px "${brand?.fonte === 'serifa' ? 'Fraunces' : 'Nunito Variable'}", sans-serif`
    const lines: string[] = []

    for (const word of copy.split(/\s+/u)) {
      const last = lines.at(-1)

      if (!last || ctx.measureText(`${last} ${word}`).width > 456) lines.push(word)
      else lines[lines.length - 1] = `${last} ${word}`
    }
    const lineHeight = Math.min(size * 1.03, 470 / lines.length)
    const y = 806 - lines.length * lineHeight + (1 - rise) * 32

    ctx.fillStyle = brand?.destaque ?? '#f4e8be'
    ctx.fillRect(42, y - 18, 108 * rise, 5)
    ctx.fillStyle = source ? '#fff5db' : (brand?.papel ?? '#fff5db')
    ctx.globalAlpha = shot.ritmo ? 1 : 0.1 + 0.9 * rise
    ctx.letterSpacing = '-1px'
    let offset = 0
    // Keep the original line breaks and horizontal scale as words appear.
    const pending = shot.ritmo?.findIndex((at) => time - shot.inicio + 1e-7 < at) ?? -1

    lines.forEach((line, i) => {
      const words = line.split(/\s+/u)
      const visible = pending < 0 ? line : words.slice(0, Math.max(0, pending - offset)).join(' ')

      const index = carried === undefined ? -1 : carried - offset

      offset += words.length
      if (!visible) return
      const scale = Math.min(1, 456 / Math.max(1, ctx.measureText(line).width))

      const baseline = y + (i + 1) * lineHeight
      const shown = visible.split(/\s+/u)

      if (index < 0 || index >= shown.length) {
        ctx.fillText(
          visible,
          42,
          baseline,
          visible === line ? 456 : ctx.measureText(visible).width * scale,
        )

        return
      }
      // The mask carries this word across the cut. Reserve its full space
      // in the title so it never appears twice or reflows its neighbors.
      const prefix = index ? shown.slice(0, index).join(' ') + ' ' : ''
      const suffix = shown.slice(index + 1).join(' ')
      const left = ctx.measureText(prefix).width
      const box = ctx.measureText(shown[index])

      anchor = {
        x: 42 + (left + box.width / 2) * scale,
        y: baseline - (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2,
        width: box.width * scale,
      }
      ctx.save()
      ctx.translate(42, baseline)
      ctx.scale(scale, 1)
      if (prefix) ctx.fillText(prefix, 0, 0)
      if (suffix) ctx.fillText(suffix, ctx.measureText(prefix + shown[index] + ' ').width, 0)
      ctx.restore()
    })
  }
  ctx.restore()

  return anchor
}
