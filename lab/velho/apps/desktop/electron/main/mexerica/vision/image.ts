import { crc32 } from 'node:zlib'

import { exifOrientation, orientationSegment } from './orientation.ts'

import type { VisionRequest } from '../../../../src/mexerica/vision/types.ts'

function output(source: Buffer) {
  const data = Buffer.allocUnsafe(source.length)
  let length = 0

  return {
    append(start: number, end: number) {
      length += source.copy(data, length, start, end)
    },
    bytes: () => data.subarray(0, length),
  }
}

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')
const pngImageChunks = new Set(['IHDR', 'PLTE', 'IDAT'])
const pngColorChunks = new Map([
  ['gAMA', 4],
  ['cHRM', 32],
  ['sRGB', 1],
  ['cICP', 4],
])

function readPngChunk(source: Buffer, offset: number) {
  const size = source.readUInt32BE(offset)
  const end = offset + 12 + size
  const type = source.toString('latin1', offset + 4, offset + 8)

  if (end > source.length || !/^[A-Za-z]{2}[A-Z][A-Za-z]$/u.test(type)) return null
  if (crc32(source.subarray(offset + 4, end - 4)) !== source.readUInt32BE(end - 4)) return null

  return { type, size, end }
}

function cleanPng(source: Buffer) {
  if (!source.subarray(0, 8).equals(pngSignature)) return null
  const image = output(source)
  let hasData = false
  let hasHeader = false

  image.append(0, 8)
  for (let offset = 8; offset + 12 <= source.length;) {
    const chunk = readPngChunk(source, offset)

    if (!chunk) return null
    const { type, size, end } = chunk

    if (type === 'IHDR') {
      if (hasHeader || size !== 13) return null
      if (!source.readUInt32BE(offset + 8) || !source.readUInt32BE(offset + 12)) return null
      hasHeader = true
    } else if (!hasHeader) return null
    if (type === 'PLTE' && (size === 0 || size > 768 || size % 3 !== 0)) return null
    if (type === 'IEND') {
      if (!hasData || size !== 0) return null
      image.append(offset, end)

      return image.bytes()
    }
    if (type === 'IDAT' && size) hasData = true
    if (pngImageChunks.has(type) || validPngRenderingChunk(type, size)) image.append(offset, end)
    else if (/^[A-Z]/u.test(type)) return null
    offset = end
  }

  return null
}

function validPngRenderingChunk(type: string, size: number) {
  switch (type) {
    case 'tRNS':
      return size > 0 && size <= 256
    case 'acTL':
      return size === 8
    case 'fcTL':
      return size === 26
    case 'fdAT':
      return size > 4
    default:
      return pngColorChunks.get(type) === size
  }
}

const jpegFrames = new Set([0xc0, 0xc1, 0xc2])
const jpegTables = new Set([0xc4, 0xdb])
const jpegMetadata = (marker: number) => (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe

function scanEnd(source: Buffer, start: number) {
  for (let offset = start; offset < source.length;) {
    const marker = source.indexOf(0xff, offset)

    if (marker < 0) return -1
    offset = marker + 1
    while (source[offset] === 0xff) offset++
    const type = source[offset]

    if (type !== 0 && !(type >= 0xd0 && type <= 0xd7)) return marker
    offset++
  }

  return -1
}

function cleanJpeg(source: Buffer) {
  if (source[0] !== 0xff || source[1] !== 0xd8) return null
  const image = output(source)
  let hasFrame = false
  let hasScan = false
  let orientation = 0

  image.append(0, 2)
  for (let offset = 2; offset + 2 <= source.length;) {
    if (source[offset++] !== 0xff) return null
    while (source[offset] === 0xff) offset++
    const marker = source[offset++]
    const start = offset - 2

    if (marker === 0xd9) {
      if (!hasScan) return null
      image.append(start, offset)
      const clean = image.bytes()

      if (orientation < 2) return clean

      return Buffer.concat([
        clean.subarray(0, 2),
        orientationSegment(orientation),
        clean.subarray(2),
      ])
    }
    if (!marker || offset + 2 > source.length) return null
    const size = source.readUInt16BE(offset)
    const end = offset + size
    const payload = offset + 2

    if (size < 2 || end > source.length) return null
    offset = end
    if (marker === 0xe1) orientation ||= exifOrientation(source.subarray(payload, end))
    if (jpegMetadata(marker)) continue
    if (jpegFrames.has(marker)) {
      if (hasFrame || size < 11 || size !== 8 + 3 * source[payload + 5]) return null
      if (!source.readUInt16BE(payload + 1) || !source.readUInt16BE(payload + 3)) return null
      hasFrame = true
    } else if (marker === 0xda) {
      if (!hasFrame || size < 8 || size !== 6 + 2 * source[payload]) return null
      offset = scanEnd(source, end)
      if (offset <= end) return null
      hasScan = true
    } else if (!jpegTables.has(marker) && !(marker === 0xdd && size === 4)) return null
    image.append(start, offset)
  }

  return null
}

function webpChunk(source: Buffer, start: number, limit: number) {
  if (start + 8 > limit) return null
  const type = source.toString('latin1', start, start + 4)
  const size = source.readUInt32LE(start + 4)
  const end = start + 8 + size
  const next = end + (size % 2)

  if (next > limit || (next !== end && source[end] !== 0)) return null

  return { type, size, end, next }
}

function webpPixels(source: Buffer, start: number, type: string, size: number) {
  if (type === 'VP8L') return size >= 5 && source[start] === 0x2f && !(source[start + 4] & 0xe0)

  return (
    type === 'VP8 ' &&
    size >= 10 &&
    !(source[start] & 1) &&
    source.readUIntBE(start + 3, 3) === 0x9d012a &&
    Boolean(source.readUInt16LE(start + 6) & 0x3fff) &&
    Boolean(source.readUInt16LE(start + 8) & 0x3fff)
  )
}

function validWebpFrame(source: Buffer, start: number, end: number) {
  const first = webpChunk(source, start + 16, end)

  if (!first || source[start + 15] & 0xfc) return false
  if (first.type !== 'ALPH')
    return first.next === end && webpPixels(source, start + 24, first.type, first.size)
  const pixels = webpChunk(source, first.next, end)

  return (
    first.size > 0 &&
    pixels?.type === 'VP8 ' &&
    pixels.next === end &&
    webpPixels(source, first.next + 8, pixels.type, pixels.size)
  )
}

function cleanWebp(source: Buffer) {
  if (source.length < 12 || source.toString('latin1', 0, 4) !== 'RIFF') return null
  if (source.readUInt32LE(4) !== source.length - 8 || source.toString('latin1', 8, 12) !== 'WEBP')
    return null
  const image = output(source)
  let extended = false
  let pixels = false
  let animated = false
  let frame = false
  let alpha = false

  image.append(0, 12)
  for (let offset = 12; offset < source.length;) {
    const chunk = webpChunk(source, offset, source.length)

    if (!chunk) return null
    const { type, size, end, next } = chunk

    switch (type) {
      case 'VP8X':
        if (offset !== 12 || size !== 10) return null
        if (source[offset + 8] & 0xc1 || source.readUIntBE(offset + 9, 3)) return null
        extended = true
        break
      case 'ALPH':
        if (!extended || pixels || animated || alpha || size === 0) return null
        alpha = true
        break
      case 'VP8 ':
      case 'VP8L':
        if (
          pixels ||
          animated ||
          (alpha && type === 'VP8L') ||
          !webpPixels(source, offset + 8, type, size)
        )
          return null
        pixels = true
        break
      case 'ANIM':
        if (!extended || animated || pixels || alpha || size !== 6) return null
        animated = true
        break
      case 'ANMF':
        if (!animated || !validWebpFrame(source, offset + 8, end)) return null
        frame = true
        break
      default:
        offset = next
        continue
    }
    image.append(offset, next)
    offset = next
  }
  if (!pixels && !frame) return null
  const clean = image.bytes()

  if (extended && Boolean(clean[20] & 0x02) !== animated) return null
  clean.writeUInt32LE(clean.length - 8, 4)
  if (extended) clean[20] &= ~(0x20 | 0x08 | 0x04)

  return clean
}

export function cleanVisionImage(image: Uint8Array, mime: VisionRequest['mime']) {
  const source = Buffer.from(image)

  switch (mime) {
    case 'image/jpeg':
      return cleanJpeg(source)
    case 'image/png':
      return cleanPng(source)
    case 'image/webp':
      return cleanWebp(source)
  }
}
