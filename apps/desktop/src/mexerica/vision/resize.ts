import { MAX_VISION_BYTES } from './types.ts'

import type { VisionFile, VisionRequest } from './types.ts'

export const MAX_VISION_EDGE_PX = 1568
export const MAX_RAW_PICK_BYTES = 25 * 1024 * 1024
export const VISION_FORMATS: readonly VisionRequest['mime'][] = [
  'image/png',
  'image/jpeg',
  'image/webp',
]

const QUALITIES = [0.88, 0.78, 0.68]

export type VisionImageProblem = 'unsupported' | 'unreadable' | 'too-large'

export class VisionImageError extends Error {
  readonly reason: VisionImageProblem

  constructor(reason: VisionImageProblem) {
    super(reason)
    this.name = 'VisionImageError'
    this.reason = reason
  }
}

type Surface = OffscreenCanvas | HTMLCanvasElement
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdge = MAX_VISION_EDGE_PX,
) {
  if (![width, height, maxEdge].every((value) => Number.isFinite(value) && value > 0))
    throw new RangeError('Image dimensions must be positive')
  const scale = Math.min(1, maxEdge / Math.max(width, height))

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function isVisionFormat(type: string): type is VisionRequest['mime'] {
  return (VISION_FORMATS as readonly string[]).includes(type)
}

function surface(width: number, height: number): Surface {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')

  canvas.width = width
  canvas.height = height

  return canvas
}

function encode(canvas: Surface, type: VisionRequest['mime'], quality?: number) {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality })

  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
}

async function smallest(canvas: Surface, type: VisionRequest['mime']) {
  for (const quality of type === 'image/png' ? [undefined] : QUALITIES) {
    const blob = await encode(canvas, type, quality)

    if (!blob?.size || blob.type !== type) throw new VisionImageError('unreadable')
    if (blob.size <= MAX_VISION_BYTES) return blob
  }

  return null
}

function rename(name: string, type: VisionRequest['mime'], original: string) {
  if (type === original) return name
  const base = name.replace(/\.[^./\\]*$/u, '') || 'image'

  return `${base}.jpg`
}

export async function prepareVisionImage(file: File): Promise<VisionFile> {
  if (!isVisionFormat(file.type) || file.size <= 0 || file.size > MAX_RAW_PICK_BYTES)
    throw new VisionImageError('unsupported')
  const type = file.type
  let image: ImageBitmap

  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new VisionImageError('unreadable')
  }
  try {
    if (Math.max(image.width, image.height) <= MAX_VISION_EDGE_PX && file.size <= MAX_VISION_BYTES)
      return file as VisionFile
    const { width, height } = computeScaledDimensions(image.width, image.height)
    const canvas = surface(width, height)
    const context: Context | null = canvas.getContext('2d')

    if (!context) throw new VisionImageError('unreadable')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    let output: VisionRequest['mime'] = type
    let blob = await smallest(canvas, output)

    if (!blob && type === 'image/png') {
      output = 'image/jpeg'
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      blob = await smallest(canvas, output)
    }
    if (!blob) throw new VisionImageError('too-large')

    return new File([blob], rename(file.name, output, type), {
      type: output,
      lastModified: file.lastModified,
    }) as VisionFile
  } catch (error) {
    throw error instanceof VisionImageError ? error : new VisionImageError('unreadable')
  } finally {
    image.close()
  }
}
