import { inflateSync } from 'node:zlib'

import { parseSseEvent } from '../../../agent/stream-errors.ts'
import { cleanVisionImage } from '../vision/image.ts'

import { MAX_CHAT_IMAGE_BYTES, MAX_STORED_CHAT_IMAGE_BYTES } from './provider-contract.ts'

import type { ChatImageSize } from '../../../../shared/mexerica/chat-image-advanced.ts'
import type { ReadableStream } from 'node:stream/web'

const encodedLimit = (bytes: number) => Math.ceil(bytes / 3) * 4

export const MAX_ADVANCED_IMAGE_REPLY = encodedLimit(MAX_STORED_CHAT_IMAGE_BYTES) + 16_384
const MAX_PREVIEW_REPLY = encodedLimit(MAX_CHAT_IMAGE_BYTES) + 16_384
const depthByColor: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
}
const channelsByColor: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
const adam7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
]

function pngScanlines(png: Buffer, width: number, height: number) {
  const [depth, color, compression, filter, interlace] = png.subarray(24, 29)

  if (!depthByColor[color]?.includes(depth) || compression || filter || interlace > 1) return false
  const channels = channelsByColor[color]
  const passes = (interlace ? adam7 : [[0, 0, 1, 1]]).flatMap(([x, y, dx, dy]) => {
    if (width <= x || height <= y) return []
    const stride = Math.ceil((Math.ceil((width - x) / dx) * depth * channels) / 8) + 1

    return [{ stride, rows: Math.ceil((height - y) / dy) }]
  })
  const expected = passes.reduce((bytes, { stride, rows }) => bytes + stride * rows, 0)
  const compressed = []
  let ended = false

  for (let pos = 8; pos + 12 <= png.length;) {
    const length = png.readUInt32BE(pos)
    const kind = png.toString('ascii', pos + 4, pos + 8)

    if (kind === 'acTL' || kind === 'fcTL' || kind === 'fdAT') return false
    if (kind === 'IDAT') {
      if (ended || compressed.length >= 8192) return false
      compressed.push(png.subarray(pos + 8, pos + 8 + length))
    } else if (compressed.length) ended = true
    pos += 12 + length
  }
  try {
    const decoded = inflateSync(Buffer.concat(compressed), { maxOutputLength: expected })

    if (decoded.length !== expected) return false
    let cursor = 0

    for (const { stride, rows } of passes)
      for (let n = 0; n < rows; n++, cursor += stride) if (decoded[cursor] > 4) return false

    return true
  } catch {
    return false
  }
}

export function advancedImagePng(value: unknown, size?: Pick<ChatImageSize, 'width' | 'height'>) {
  const limit = size ? MAX_STORED_CHAT_IMAGE_BYTES : MAX_CHAT_IMAGE_BYTES

  if (typeof value !== 'string' || value.length > encodedLimit(limit)) return null
  const bytes = Buffer.from(value, 'base64')

  if (bytes.length < 33 || bytes.length > limit || bytes.toString('base64') !== value) return null
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)

  if (
    !width ||
    !height ||
    width > 3840 ||
    height > 3840 ||
    width * height > 8_294_400 ||
    (size && (width !== size.width || height !== size.height))
  )
    return null
  const clean = cleanVisionImage(bytes, 'image/png')

  return clean && pngScanlines(clean, width, height) ? clean : null
}

export async function readAdvancedImageStream(
  response: Response,
  operation: 'edit' | 'create',
  size: ChatImageSize,
  signal: AbortSignal,
  preview?: (bytes: Buffer) => Promise<void>,
) {
  if (
    !response.body ||
    !/^text\/event-stream(?:\s*;|$)/iu.test(response.headers.get('content-type') ?? '')
  ) {
    void response.body?.cancel().catch(() => {})

    return null
  }
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const cancel = () => void reader.cancel().catch(() => {})
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const delimiter = /\r?\n\r?\n/gu
  const type = operation === 'edit' ? 'image_edit' : 'image_generation'
  let buffer = ''
  let total = 0
  let count = 0
  let partial = false

  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()

      signal.throwIfAborted()
      if (done) return null
      total += value.byteLength
      if (total > MAX_ADVANCED_IMAGE_REPLY + (preview ? MAX_PREVIEW_REPLY : 0)) return null
      delimiter.lastIndex = Math.max(0, buffer.length - 3)
      buffer += decoder.decode(value, { stream: true })
      let consumed = 0

      for (let boundary = delimiter.exec(buffer); boundary; boundary = delimiter.exec(buffer)) {
        if (++count > 128 || boundary.index - consumed > MAX_ADVANCED_IMAGE_REPLY) return null
        const event: unknown = parseSseEvent(buffer.slice(consumed, boundary.index))

        consumed = delimiter.lastIndex
        if (!event || typeof event !== 'object' || !('type' in event)) continue
        if (event.type === 'error') return null
        if (!('b64_json' in event)) continue
        if (event.type === `${type}.completed`) return advancedImagePng(event.b64_json, size)
        if (event.type === `${type}.partial_image` && preview && !partial) {
          partial = true
          const bytes = advancedImagePng(event.b64_json)

          if (bytes) await preview(bytes)
          signal.throwIfAborted()
        }
      }
      if (consumed) buffer = buffer.slice(consumed)
      if (buffer.length > MAX_ADVANCED_IMAGE_REPLY) return null
    }
  } catch {
    return null
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}
