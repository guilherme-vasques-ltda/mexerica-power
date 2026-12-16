// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEXERICA_BRAND } from '../shared/brand'

import type { PageAnnotation, PageViewport } from '../shared/protocol'

/** Draws Mexerica tangerine bounding boxes & numbered badges (#1..#N) onto a captured JPEG. */
export async function compositeAnnotatedScreenshot(args: {
  screenshotDataUrl: string
  annotations: PageAnnotation[]
  viewport: PageViewport
}): Promise<string> {
  const img = await loadImage(args.screenshotDataUrl)
  const canvas = document.createElement('canvas')

  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')

  if (!ctx) return args.screenshotDataUrl
  ctx.drawImage(img, 0, 0)

  const scaleX = img.naturalWidth / Math.max(1, args.viewport.width)
  const scaleY = img.naturalHeight / Math.max(1, args.viewport.height)
  const scale = (scaleX + scaleY) / 2

  for (const pin of args.annotations) {
    const x = pin.rect.x * scaleX
    const y = pin.rect.y * scaleY
    const w = pin.rect.width * scaleX
    const h = pin.rect.height * scaleY

    ctx.save()
    ctx.strokeStyle = MEXERICA_BRAND.orange
    ctx.lineWidth = Math.max(2, Math.round(2.5 * scale))
    ctx.fillStyle = 'rgba(245, 138, 31, 0.12)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 6 * scale)
    ctx.fill()
    ctx.stroke()

    const radius = Math.max(11, Math.round(12 * scale))
    const bx = Math.max(radius + 2, x)
    const by = Math.max(radius + 2, y)

    ctx.beginPath()
    ctx.arc(bx, by, radius, 0, Math.PI * 2)
    ctx.fillStyle = MEXERICA_BRAND.orange
    ctx.fill()
    ctx.lineWidth = Math.max(1.5, Math.round(2 * scale))
    ctx.strokeStyle = MEXERICA_BRAND.cream
    ctx.stroke()

    ctx.fillStyle = MEXERICA_BRAND.night
    ctx.font = `800 ${Math.round(12 * scale)}px system-ui, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(pin.index), bx, by + 0.5)
    ctx.restore()
  }

  return canvas.toDataURL('image/jpeg', 0.85)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()

    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load captured screenshot'))
    img.src = src
  })
}
