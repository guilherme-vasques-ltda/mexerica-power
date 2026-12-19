// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { labelFont, labelOutlineWidth } from './annotationModel.ts'

import type { Mark, Size } from './annotationModel.ts'

/** Mirrors apps/backend/src/config/storage.ts fileTransfer.maxBytes (100 MB). */
export const MAX_UPLOAD_IMAGE_BYTES = 100 * 1024 * 1024

export class AnnotationSizeLimitError extends Error {
  readonly sizeBytes: number
  readonly maxBytes: number

  constructor(sizeBytes: number, maxBytes: number) {
    super(`Annotated image (${sizeBytes} bytes) exceeds limit (${maxBytes} bytes)`)
    this.name = 'AnnotationSizeLimitError'
    this.sizeBytes = sizeBytes
    this.maxBytes = maxBytes
  }
}

export type OutputImageMime = 'image/png' | 'image/jpeg' | 'image/webp'

export function resolveOutputMimeType(mimeType: string): OutputImageMime {
  if (mimeType === 'image/jpeg' || mimeType === 'image/webp') return mimeType

  return 'image/png'
}

function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') return '.jpg'
  if (mimeType === 'image/webp') return '.webp'

  return '.png'
}

export function annotatedFileName(name: string, mimeType: string): string {
  const ext = extensionForMime(mimeType)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name

  return `${stem}${ext}`
}

export function drawMarksOnContext(
  ctx: CanvasRenderingContext2D,
  marks: readonly Mark[],
  scaleX: number,
  scaleY: number,
): void {
  ctx.save()
  ctx.scale(scaleX, scaleY)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const mark of marks) {
    if (mark.kind === 'text') {
      ctx.font = labelFont(mark.size)
      ctx.direction = 'ltr'
      ctx.textAlign = 'left'
      ctx.lineWidth = labelOutlineWidth(mark.size)
      ctx.strokeStyle = mark.outline
      ctx.fillStyle = mark.color
      ctx.strokeText(mark.text, mark.x, mark.y)
      ctx.fillText(mark.text, mark.x, mark.y)
    } else {
      ctx.strokeStyle = mark.color
      ctx.lineWidth = mark.width
      ctx.stroke(new Path2D(mark.path))
    }
  }

  ctx.restore()
}

export type EncodeAttempt = {
  mimeType: OutputImageMime
  quality: number
  scale: number
}

export function encodePlan(preferredMime: OutputImageMime): EncodeAttempt[] {
  return [
    { mimeType: preferredMime, quality: 0.92, scale: 1 },
    { mimeType: 'image/webp', quality: 0.85, scale: 1 },
    { mimeType: 'image/jpeg', quality: 0.82, scale: 1 },
    { mimeType: 'image/jpeg', quality: 0.68, scale: 1 },
    { mimeType: 'image/jpeg', quality: 0.52, scale: 1 },
    { mimeType: 'image/jpeg', quality: 0.72, scale: 0.75 },
    { mimeType: 'image/jpeg', quality: 0.65, scale: 0.5 },
  ]
}

export async function encodeWithinLimit({
  fileName,
  preferredMime,
  maxBytes,
  encode,
}: {
  fileName: string
  preferredMime: OutputImageMime
  maxBytes: number
  encode: (attempt: EncodeAttempt) => Promise<Blob | null>
}): Promise<File> {
  let lastSize = 0

  for (const attempt of encodePlan(preferredMime)) {
    const blob = await encode(attempt)

    if (!blob) continue
    lastSize = blob.size

    if (blob.size <= maxBytes) {
      return new File([blob], annotatedFileName(fileName, attempt.mimeType), {
        type: attempt.mimeType,
        lastModified: Date.now(),
      })
    }
  }

  throw new AnnotationSizeLimitError(lastSize, maxBytes)
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

async function loadImageSource(source: string | Blob): Promise<{
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  width: number
  height: number
  close: () => void
}> {
  if (typeof source !== 'string' && typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })

    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      close: () => bitmap.close(),
    }
  }

  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  const shouldRevoke = typeof source !== 'string'

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()

      el.crossOrigin = 'anonymous'
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to load image for annotation'))
      el.src = url
    })

    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      close: () => {
        if (shouldRevoke) URL.revokeObjectURL(url)
      },
    }
  } catch (error) {
    if (shouldRevoke) URL.revokeObjectURL(url)
    throw error
  }
}

export async function flattenAnnotatedImage({
  source,
  fileName,
  mimeType,
  marks,
  naturalSize,
  maxBytes = MAX_UPLOAD_IMAGE_BYTES,
}: {
  source: string | Blob
  fileName: string
  mimeType: string
  marks: readonly Mark[]
  naturalSize: Size
  maxBytes?: number
}): Promise<File> {
  const image = await loadImageSource(source)

  try {
    const baseCanvas = document.createElement('canvas')

    baseCanvas.width = image.width
    baseCanvas.height = image.height
    const ctx = baseCanvas.getContext('2d')

    if (!ctx) throw new Error('Canvas 2D context is unavailable')
    image.draw(ctx, image.width, image.height)

    const scaleX = naturalSize.width > 0 ? image.width / naturalSize.width : 1
    const scaleY = naturalSize.height > 0 ? image.height / naturalSize.height : 1

    drawMarksOnContext(ctx, marks, scaleX, scaleY)

    return await encodeWithinLimit({
      fileName,
      preferredMime: resolveOutputMimeType(mimeType),
      maxBytes,
      encode: async (attempt) => {
        if (attempt.scale === 1) {
          return canvasToBlob(baseCanvas, attempt.mimeType, attempt.quality)
        }
        const scaled = document.createElement('canvas')

        scaled.width = Math.max(1, Math.round(baseCanvas.width * attempt.scale))
        scaled.height = Math.max(1, Math.round(baseCanvas.height * attempt.scale))
        const scaledCtx = scaled.getContext('2d')

        if (!scaledCtx) return null
        scaledCtx.drawImage(baseCanvas, 0, 0, scaled.width, scaled.height)

        return canvasToBlob(scaled, attempt.mimeType, attempt.quality)
      },
    })
  } finally {
    image.close()
  }
}
