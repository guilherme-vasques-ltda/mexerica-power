import type { Brand } from '../book'
import type { Shot } from '../production'

// Leave the picture unobstructed when the scene only calls for footage.
export function paintShot(
  canvas: HTMLCanvasElement,
  time: number,
  shot: Shot,
  source?: HTMLVideoElement | HTMLImageElement,
  brand?: Brand,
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
  const copy = shot.texto || (source ? '' : shot.objetivo)

  if (copy) {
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
    ctx.globalAlpha = 0.1 + 0.9 * rise
    ctx.letterSpacing = '-1px'
    lines.forEach((line, i) => ctx.fillText(line, 42, y + (i + 1) * lineHeight, 456))
  }
  ctx.restore()
}
