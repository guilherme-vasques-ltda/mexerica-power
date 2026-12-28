import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cleanVisionImage } from './image.ts'

const segment = (marker: number, body: Buffer) => {
  const head = Buffer.from([0xff, marker, 0, 0])

  head.writeUInt16BE(body.length + 2, 2)

  return Buffer.concat([head, body])
}
const start = Buffer.from('ffd8', 'hex')
const picture = Buffer.concat([
  segment(0xc0, Buffer.from('080001000101011100', 'hex')),
  segment(0xda, Buffer.from('010100003f00', 'hex')),
  Buffer.from('55ffd9', 'hex'),
])
// Little-endian Exif with the maker's name before the orientation, as cameras write it.
const exif = (orientation: number) =>
  segment(
    0xe1,
    Buffer.concat([
      Buffer.from('Exif\0\0II', 'latin1'),
      Buffer.from('2a0008000000', 'hex'),
      Buffer.from('02000f010200050000002600000012010300', 'hex'),
      Buffer.from([1, 0, 0, 0, orientation, 0, 0, 0]),
      Buffer.from('00000000', 'hex'),
      Buffer.from('Acme\0', 'latin1'),
    ]),
  )
const clean = (...parts: Buffer[]) =>
  Buffer.from(cleanVisionImage(Buffer.concat([start, ...parts, picture]), 'image/jpeg') ?? [])

test('a rotated JPEG keeps only its orientation', () => {
  const rotated = clean(exif(6), segment(0xfe, Buffer.from('a comment')))
  const only = Buffer.from(
    'ffe100224578696600004d4d002a00000008000101120003000000010006000000000000',
    'hex',
  )

  assert.deepEqual(rotated, Buffer.concat([start, only, picture]))
  assert.deepEqual(Buffer.from(cleanVisionImage(rotated, 'image/jpeg') ?? []), rotated)
})

test('an upright or malformed orientation adds nothing', () => {
  const plain = Buffer.concat([start, picture])

  assert.deepEqual(clean(exif(1)), plain)
  assert.deepEqual(clean(exif(9)), plain)
  assert.deepEqual(clean(segment(0xe1, exif(6).subarray(4, 30))), plain)
})
