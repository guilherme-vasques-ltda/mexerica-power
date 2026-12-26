import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formats, targetFormat } from './formats.ts'
import { muxMP4 } from './mp4.ts'
import { muxWebM } from './webm.ts'

const space = {
  fullRange: true,
  primaries: 'bt709',
  transfer: 'iec61966-2-1',
  matrix: 'bt709',
} as const
const config = {
  width: 540,
  height: 960,
  seconds: 2,
  avc: Uint8Array.of(1, 66, 0, 31, 255, 225, 0),
  space,
}

function packets() {
  const video = Array.from({ length: 60 }, (_, i) => ({
    time: Math.round((i * 1e6) / 30),
    key: i % 30 === 0,
    data: Uint8Array.of(0, 0, 0, 2, 0x65, i),
  }))
  const audio = Array.from({ length: 95 }, (_, i) => ({
    time: Math.round(((i - 1) * 1024 * 1e6) / 48000),
    key: true,
    data: Uint8Array.of(0x21, i),
  }))

  return { video, audio }
}

function box(buf: Buffer, id: string, skip = 0) {
  let start = 0
  let match = 0

  while (start + 8 <= buf.length) {
    const end = start + buf.readUInt32BE(start)

    assert.ok(end > start && end <= buf.length)
    if (buf.toString('ascii', start + 4, start + 8) === id && match++ === skip)
      return buf.subarray(start + 8, end)
    start = end
  }

  assert.fail(`Missing box ${id}`)
}

test('MP4 stores the index first, one sync sample per second, and exact track offsets', async () => {
  const { video, audio } = packets()
  const blob = muxMP4(config, video, audio)

  assert.equal(blob.type, 'video/mp4')
  const bytes = Buffer.from(await blob.arrayBuffer())
  const index = box(bytes, 'moov')

  assert.ok(bytes.indexOf('moov') < bytes.indexOf('mdat'))
  assert.equal(box(index, 'mvhd').readUInt32BE(16), 96000)
  assert.ok(bytes.includes(Buffer.from([0x6e, 0x63, 0x6c, 0x78, 0, 1, 0, 13, 0, 1, 128])))

  for (const [id, samples] of [video, audio].entries()) {
    const track = box(index, 'trak', id)
    const media = box(track, 'mdia')
    const table = box(box(media, 'minf'), 'stbl')
    const offsets = box(table, 'stco')
    const sizes = box(table, 'stsz')

    assert.equal(offsets.readUInt32BE(4), samples.length)
    assert.equal(sizes.readUInt32BE(8), samples.length)
    for (const [i, s] of samples.entries()) {
      const offset = offsets.readUInt32BE(8 + i * 4)
      const length = sizes.readUInt32BE(12 + i * 4)

      assert.deepEqual(bytes.subarray(offset, offset + length), Buffer.from(s.data))
    }
    assert.equal(box(table, 'stts').readUInt32BE(12), id === 0 ? 1600 : 1024)
    if (id === 0) {
      assert.ok(table.includes('avcC'))
      const sync = box(table, 'stss')

      assert.equal(sync.readUInt32BE(4), 2)
      assert.equal(sync.readUInt32BE(8), 1)
      assert.equal(sync.readUInt32BE(12), 31)
    } else {
      assert.ok(table.includes('mp4a'))
      const edit = box(box(track, 'edts'), 'elst')

      assert.equal(edit.readUInt32BE(8), 96000)
      assert.equal(edit.readUInt32BE(12), 1024)
    }
  }
})

test('MP4 silent cuts contain no AAC track and invalid or truncated packets fail', async () => {
  const { video, audio } = packets()
  const mp4 = Buffer.from(await muxMP4(config, video, []).arrayBuffer())

  assert.equal(mp4.includes('mp4a'), false)
  assert.throws(() => muxMP4(config, video.slice(1), audio), RangeError)
  assert.throws(() => muxMP4(config, video, audio.slice(0, 75)), RangeError)
  assert.throws(() => muxMP4({ ...config, avc: new Uint8Array() }, video, audio), RangeError)
  assert.throws(() => muxMP4({ ...config, aac: Uint8Array.of(9, 9) }, video, audio), RangeError)
  audio[2].time += 6000
  assert.throws(() => muxMP4(config, video, audio), RangeError)
})

test('WebM declares VP9, encoder range, YUV matrix, transfer and primaries', async () => {
  for (const fullRange of [true, false]) {
    const settings = { codec: 'vp09.00.40.08', space: { ...space, fullRange } }
    const bytes = Buffer.from(
      await muxWebM(540, 960, 2, packets().video, [], undefined, settings).arrayBuffer(),
    )

    assert.ok(bytes.includes('V_VP9'))
    assert.ok(
      bytes.includes(
        Buffer.from([
          0x55,
          0xb1,
          0x81,
          1,
          0x55,
          0xb9,
          0x81,
          fullRange ? 2 : 1,
          0x55,
          0xba,
          0x81,
          13,
          0x55,
          0xbb,
          0x81,
          1,
        ]),
      ),
    )
  }
})

test('MP4 must support the whole cut, including AAC when audio is present', async (t) => {
  const oldVideo = Object.getOwnPropertyDescriptor(globalThis, 'VideoEncoder')
  const oldAudio = Object.getOwnPropertyDescriptor(globalThis, 'AudioEncoder')

  t.after(() => {
    for (const [name, descriptor] of [
      ['VideoEncoder', oldVideo],
      ['AudioEncoder', oldAudio],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  })
  let aac = false,
    vp9 = true

  Object.defineProperty(globalThis, 'VideoEncoder', {
    configurable: true,
    value: {
      isConfigSupported: ({ codec }: VideoEncoderConfig) =>
        Promise.resolve({ supported: vp9 || !codec.startsWith('vp09') }),
    },
  })
  Object.defineProperty(globalThis, 'AudioEncoder', {
    configurable: true,
    value: {
      isConfigSupported: ({ codec }: AudioEncoderConfig) =>
        Promise.resolve({ supported: codec === 'opus' || aac }),
    },
  })
  const cut = await targetFormat(2, false, true)

  assert.equal(cut?.format, 'WebM')
  assert.equal(cut?.video.codec, 'vp09.00.40.08')
  assert.equal(cut?.audio.codec, 'opus')
  assert.equal((await formats(true, true)).label, 'WebM')
  assert.equal((await targetFormat(1, true, false))?.format, 'MP4')
  aac = true
  const mp4 = await targetFormat(2, true, true)

  assert.equal(mp4?.video.width, 1920)
  assert.equal(mp4?.video.height, 1080)
  assert.equal(mp4?.video.avc?.format, 'avc')
  assert.equal(mp4?.audio.codec, 'mp4a.40.2')
  assert.deepEqual(await formats(true, true), { label: 'MP4', webm: true })
  assert.equal((await targetFormat('webm', true, true))?.format, 'WebM')
  vp9 = false
  assert.equal((await targetFormat('webm', true, true))?.video.codec, 'vp8')
})
