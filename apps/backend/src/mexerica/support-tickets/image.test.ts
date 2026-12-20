import { describe, expect, test } from 'bun:test'

import { cleanJpeg, reportImage } from './image'

const segment = (marker: number, payload: number[]) => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
]
const EXIF = segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2, 3])
const JFIF = segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0])
const COMMENT = segment(0xfe, [0x68, 0x69])
const TABLE = segment(0xdb, [0, 1, 2])
const SCAN = [...segment(0xda, [1, 2]), 9, 8, 7, 0xff, 0xd9]
const jpeg = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat()])

describe('report screenshots', () => {
  test('keeps the picture and drops what is written beside it', () => {
    const cleaned = cleanJpeg(jpeg(JFIF, EXIF, COMMENT, TABLE, SCAN))

    expect(cleaned && [...cleaned]).toEqual([0xff, 0xd8, ...JFIF, ...TABLE, ...SCAN])
  })

  test('a clean JPEG stays as it was', () => {
    const bytes = jpeg(JFIF, TABLE, SCAN)

    expect(cleanJpeg(bytes)?.equals(Buffer.from(bytes))).toBe(true)
  })

  test('anything that is not a whole JPEG is refused', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xd9])

    expect(cleanJpeg(png)).toBeNull()
    expect(cleanJpeg(jpeg(JFIF, TABLE))).toBeNull()
    expect(cleanJpeg(jpeg(JFIF, SCAN).subarray(0, 12))).toBeNull()
    expect(cleanJpeg(jpeg([0xff, 0xdb, 0x00, 0x40, 1], SCAN))).toBeNull()
    expect(cleanJpeg(jpeg([0x12, 0x34], SCAN))).toBeNull()
  })

  test('one scan only: anything after it but the end is refused', () => {
    const data = [1, 0xff, 0x00, 2, 0xff, 0xd3, 3]
    const scan = (...tail: number[]) => [...segment(0xda, [1, 2]), ...data, ...tail, 0xff, 0xd9]

    expect(cleanJpeg(jpeg(JFIF, scan()))).not.toBeNull()
    expect(cleanJpeg(jpeg(JFIF, scan(...EXIF)))).toBeNull()
    expect(cleanJpeg(jpeg(JFIF, scan(...COMMENT)))).toBeNull()
    expect(cleanJpeg(jpeg(JFIF, scan(...segment(0xc4, [0]), ...segment(0xda, [1]), 4)))).toBeNull()
    expect(cleanJpeg(jpeg(JFIF, scan(0xff, 0xd9, 5)))).toBeNull()
  })

  test('reads base64 only', () => {
    const bytes = jpeg(JFIF, SCAN)

    expect(reportImage(Buffer.from(bytes).toString('base64'))).not.toBeNull()
    expect(reportImage('')).toBeNull()
    expect(reportImage('not base64!')).toBeNull()
    expect(reportImage(Buffer.from('<script>alert(1)</script>').toString('base64'))).toBeNull()
  })
})
