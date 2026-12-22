import { extname } from 'node:path'

import { VIDEO_LIMITS } from '../../../shared/mexerica/video-attachments.ts'

import type { VideoMime } from '../../../shared/mexerica/video-attachments.ts'

const mimeByExtension = new Map<string, VideoMime>([
  ['.mp4', 'video/mp4'],
  ['.mov', 'video/quicktime'],
  ['.webm', 'video/webm'],
])

export const VIDEO_HEADER_BYTES = 4096

function isoMedia(bytes: Buffer): VideoMime | null {
  if (bytes.length < 16 || bytes.toString('latin1', 4, 8) !== 'ftyp') return null
  const end = bytes.readUInt32BE(0)

  if (end < 16 || end > bytes.length || end % 4 !== 0) return null
  const major = bytes.toString('latin1', 8, 12)

  if (major === 'qt  ') return 'video/quicktime'
  const mp4 = /^(?:isom|iso[2-9]|mp4[12]|avc1|dash|M4V |F4V )$/u

  if (mp4.test(major)) return 'video/mp4'
  for (let offset = 16; offset < end; offset += 4)
    if (mp4.test(bytes.toString('latin1', offset, offset + 4))) return 'video/mp4'

  return null
}

function ebmlField(bytes: Buffer, offset: number, end: number, size: boolean) {
  const first = bytes[offset] ?? 0
  let flag = 0x80
  let width = 1

  while (flag && !(first & flag)) {
    flag >>= 1
    width++
  }
  if (!flag || (!size && width > 4) || offset + width > end) return null
  let value = size ? first & (flag - 1) : first

  for (let i = 1; i < width; i++) {
    value = value * 256 + bytes[offset + i]
    if (size && value > end) return null
  }
  if (size && value === 2 ** (width * 7) - 1) return null

  return { value, next: offset + width }
}

function isWebm(bytes: Buffer) {
  if (bytes.length < 5 || bytes.readUInt32BE(0) !== 0x1a45dfa3) return false
  const header = ebmlField(bytes, 4, bytes.length, true)

  if (!header || header.next + header.value > bytes.length) return false
  const end = header.next + header.value
  let offset = header.next

  while (offset < end) {
    const id = ebmlField(bytes, offset, end, false)
    const body = id && ebmlField(bytes, id.next, end, true)

    if (!id || !body || body.next + body.value > end) return false
    if (id.value === 0x4282)
      return body.value === 4 && bytes.toString('latin1', body.next, body.next + 4) === 'webm'
    offset = body.next + body.value
  }

  return false
}

export function videoHeader(name: string, bytes: Buffer, size = bytes.length): VideoMime | null {
  if (!Number.isSafeInteger(size) || size < bytes.length || size > VIDEO_LIMITS.bytes) return null
  const mime = mimeByExtension.get(extname(name).toLowerCase())
  const header = bytes.subarray(0, VIDEO_HEADER_BYTES)

  if (mime === 'video/webm') return isWebm(header) ? mime : null
  if (mime && isoMedia(header) === mime) return mime

  return null
}
