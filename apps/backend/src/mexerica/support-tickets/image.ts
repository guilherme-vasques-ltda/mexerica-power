// Screenshots a person marks in the report card (MEP-991, stage 2). Only a JPEG of one scan, as the
// app draws it, recognized by its bytes, never by a name or a declared type. What a camera or an
// editor writes beside the picture (place, device, comments: the APP1 to APP15 and COM segments)
// is dropped before it is kept, and a file with anything after its scan but the end is refused.

/** At most this many screenshots go with one report. */
export const MAX_REPORT_IMAGES = 3

const SOI = 0xd8
const EOI = 0xd9
const SOS = 0xda
const COM = 0xfe
const APP1 = 0xe1
const APP15 = 0xef
/** Markers with no length after them. */
const STANDALONE = new Set([0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7])
const RST0 = 0xd0
const RST7 = 0xd7

/** Whether the scan from `at` holds only picture data, restart markers and the final EOI. */
function singleScan(bytes: Uint8Array, at: number): boolean {
  const end = bytes.length - 2

  for (let index = at; index < end; index += 1) {
    if (bytes[index] !== 0xff) continue
    const next = bytes[index + 1]!

    if (next === 0x00 || next === 0xff || (next >= RST0 && next <= RST7)) {
      if (next !== 0xff) index += 1
      continue
    }

    return false
  }

  return true
}
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/u

/** The picture alone, or null when the bytes are not a whole JPEG. */
export function cleanJpeg(bytes: Uint8Array): Buffer | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== SOI) return null
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== EOI) return null
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]
  let at = 2

  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1]!

    if (marker === 0xff) {
      at += 1
      continue
    }
    if (STANDALONE.has(marker)) {
      kept.push(bytes.subarray(at, at + 2))
      at += 2
      continue
    }
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!

    if (length < 2 || at + 2 + length > bytes.length) return null
    if (marker === SOS) {
      if (!singleScan(bytes, at + 2 + length)) return null
      kept.push(bytes.subarray(at))

      return Buffer.concat(kept)
    }
    if (marker !== COM && (marker < APP1 || marker > APP15))
      kept.push(bytes.subarray(at, at + 2 + length))
    at += 2 + length
  }

  return null
}

/** A screenshot as the app sends it, in base64, cleaned; null when it is anything else. */
export function reportImage(base64: string): Buffer | null {
  if (base64.length === 0 || base64.length % 4 !== 0 || !BASE64.test(base64)) return null

  return cleanJpeg(Buffer.from(base64, 'base64'))
}
