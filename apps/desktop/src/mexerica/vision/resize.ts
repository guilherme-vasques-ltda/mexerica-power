import { MAX_VISION_BYTES } from './types.ts'

import type { VisionFile, VisionRequest } from './types.ts'

export const MAX_VISION_EDGE_PX = 1568
export const MAX_RAW_PICK_BYTES = 25 * 1024 * 1024
export const MAX_VISION_PIXELS = 16384 * 16384
export const VISION_FORMATS: readonly VisionRequest['mime'][] = [
  'image/png',
  'image/jpeg',
  'image/webp',
]

const QUALITIES = [0.88, 0.78, 0.68]
const MAX_JPEG_SEGMENTS = 1024

export type VisionImageProblem = 'unsupported' | 'unreadable' | 'too-large' | 'too-large-original'

export class VisionImageError extends Error {
  readonly reason: VisionImageProblem

  constructor(reason: VisionImageProblem) {
    super(reason)
    this.name = 'VisionImageError'
    this.reason = reason
  }
}

export type ImageHeader = { type: VisionRequest['mime']; width: number; height: number }

class Superseded extends Error {}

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

const startsWith = (bytes: Uint8Array, signature: number[], at = 0) =>
  signature.every((byte, index) => bytes[at + index] === byte)
const text = (value: string) => Array.from({ length: value.length }, (_, i) => value.charCodeAt(i))
const jpegFrames = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
])

async function bytesAt(source: Blob, start: number, length: number) {
  return new Uint8Array(await source.slice(start, start + length).arrayBuffer())
}

async function jpegSize(source: Blob) {
  let offset = 2

  for (let hop = 0; hop < MAX_JPEG_SEGMENTS && offset + 4 <= source.size; hop++) {
    const head = await bytesAt(source, offset, 9)
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
    const marker = head[1]

    if (head[0] !== 0xff) return null
    if (marker === 0xff) {
      offset++
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    if (marker === 0xda || marker === 0xd9) return null
    const length = view.getUint16(2)

    if (length < 2 || offset + 2 + length > source.size) return null
    if (jpegFrames.has(marker))
      return length >= 8 && head.length >= 9
        ? { height: view.getUint16(5), width: view.getUint16(7) }
        : null
    offset += 2 + length
  }

  return null
}

function webpSize(bytes: Uint8Array, view: DataView) {
  if (bytes.length >= 25 && startsWith(bytes, text('VP8L'), 12) && bytes[20] === 0x2f) {
    const bits = view.getUint32(21, true)

    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
  }
  if (bytes.length < 30) return null
  if (startsWith(bytes, text('VP8X'), 12))
    return {
      width: 1 + (view.getUint32(24, true) & 0xffffff),
      height: 1 + (view.getUint32(26, true) >>> 8),
    }
  if (startsWith(bytes, text('VP8 '), 12) && startsWith(bytes, [0x9d, 0x01, 0x2a], 23))
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }

  return null
}

export async function readImageHeader(source: Blob): Promise<ImageHeader | null> {
  const bytes = await bytesAt(source, 0, 32)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sized = (type: ImageHeader['type'], size: { width: number; height: number } | null) => ({
    type,
    width: size?.width ?? 0,
    height: size?.height ?? 0,
  })

  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return sized(
      'image/png',
      bytes.length >= 24 && startsWith(bytes, text('IHDR'), 12)
        ? { width: view.getUint32(16), height: view.getUint32(20) }
        : null,
    )
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return sized('image/jpeg', await jpegSize(source))
  if (startsWith(bytes, text('RIFF')) && startsWith(bytes, text('WEBP'), 8))
    return sized('image/webp', webpSize(bytes, view))

  return null
}

async function inspect(file: File) {
  const found = await readImageHeader(file)

  if (!found || found.type !== file.type) throw new VisionImageError('unsupported')
  if (!(found.width > 0 && found.height > 0)) throw new VisionImageError('unreadable')
  if (found.width * found.height > MAX_VISION_PIXELS) throw new VisionImageError('too-large')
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

async function smallest(canvas: Surface, type: VisionRequest['mime'], stale: () => boolean) {
  for (const quality of type === 'image/png' ? [undefined] : QUALITIES) {
    if (stale()) throw new Superseded()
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

async function decode(file: File) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new VisionImageError('unreadable')
  }
}

function draw(image: ImageBitmap) {
  const { width, height } = computeScaledDimensions(image.width, image.height)
  const canvas = surface(width, height)
  const context: Context | null = canvas.getContext('2d')

  if (!context) throw new VisionImageError('unreadable')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)

  return { canvas, context, width, height }
}

export async function prepareVisionImage(
  file: File,
  stale: () => boolean = () => false,
  { reduce = true }: { reduce?: boolean } = {},
): Promise<VisionFile | null> {
  if (!isVisionFormat(file.type) || file.size <= 0 || file.size > MAX_RAW_PICK_BYTES)
    throw new VisionImageError('unsupported')
  const type = file.type

  try {
    await inspect(file)
    if (stale()) return null
    if (!reduce) {
      if (file.size > MAX_VISION_BYTES) throw new VisionImageError('too-large-original')
      const original = await decode(file)

      try {
        if (stale()) return null
      } finally {
        original.close()
      }

      return file as VisionFile
    }
    const image = await decode(file)
    let drawn: ReturnType<typeof draw>

    try {
      if (stale()) return null
      if (
        Math.max(image.width, image.height) <= MAX_VISION_EDGE_PX &&
        file.size <= MAX_VISION_BYTES
      )
        return file as VisionFile
      drawn = draw(image)
    } finally {
      image.close()
    }
    const { canvas, context, width, height } = drawn
    let output: VisionRequest['mime'] = type
    let blob = await smallest(canvas, output, stale)

    if (!blob && type === 'image/png') {
      output = 'image/jpeg'
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      blob = await smallest(canvas, output, stale)
    }
    if (!blob) throw new VisionImageError('too-large')

    return new File([blob], rename(file.name, output, type), {
      type: output,
      lastModified: file.lastModified,
    }) as VisionFile
  } catch (error) {
    if (error instanceof Superseded) return null
    throw error instanceof VisionImageError ? error : new VisionImageError('unreadable')
  }
}

export function createVisionPreparer(prepare = prepareVisionImage) {
  let latest = 0
  let turn: Promise<unknown> = Promise.resolve()

  return {
    choose(file: File, options?: { reduce?: boolean }): Promise<VisionFile | null> {
      const attempt = ++latest
      const stale = () => attempt !== latest
      const result = turn.then(() => (stale() ? null : prepare(file, stale, options)))

      turn = result.catch(() => null)

      return result.then(
        (ready) => (stale() ? null : ready),
        (error: unknown) => {
          if (stale()) return null
          throw error
        },
      )
    },
    cancel() {
      latest++
    },
  }
}
