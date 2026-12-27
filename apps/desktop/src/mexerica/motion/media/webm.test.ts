import assert from 'node:assert/strict'
import { test } from 'node:test'

import { muxWebM } from './webm.ts'

function packets() {
  const video = Array.from({ length: 60 }, (_, i) => ({
    time: Math.round((i * 1e6) / 30),
    key: i % 30 === 0,
    data: new Uint8Array(i === 0 ? 123 : 5).fill(i),
  }))
  const audio = Array.from({ length: 101 }, (_, i) => ({
    time: i * 20000 - 6500,
    key: true,
    data: Uint8Array.of(248, 255, 254),
  }))

  return { video, audio }
}

function children(bytes: Buffer) {
  const entries: { id: number; offset: number; value: Buffer }[] = []

  for (let i = 0; i < bytes.length;) {
    const start = i
    const idLength = Math.clz32(bytes[i]) - 23
    const id = bytes.readUIntBE(i, idLength)

    i += idLength
    const sizeLength = Math.clz32(bytes[i]) - 23
    const size = bytes.readUIntBE(i, sizeLength) - 2 ** (sizeLength * 7)

    i += sizeLength
    assert.ok(i + size <= bytes.length)
    entries.push({ id, offset: start, value: bytes.subarray(i, i + size) })
    i += size
  }

  return entries
}

function read(bytes: Buffer, tag: number) {
  const child = children(bytes).find((entry) => entry.id === tag)

  assert.ok(child)

  return child.value
}

function uint(bytes: Buffer, tag: number) {
  const field = read(bytes, tag)

  return field.readUIntBE(0, field.length)
}

test('deterministic WebM has real segment offsets and seekable keyframe clusters', async () => {
  const { video, audio } = packets()
  const make = () => muxWebM(540, 960, 2, video, audio)
  const blob = make()
  const data = Buffer.from(await blob.arrayBuffer())

  assert.equal(blob.type, 'video/webm')
  assert.deepEqual(data, Buffer.from(await make().arrayBuffer()))
  assert.equal(read(read(data, 0x1a45dfa3), 0x4282).toString(), 'webm')
  const segment = read(data, 0x18538067)
  const elements = children(segment)
  const index = children(read(segment, 0x114d9b74))

  assert.deepEqual(
    index.map((e) => uint(e.value, 0x53ab)),
    [0x1549a966, 0x1654ae6b, 0x1c53bb6b],
  )
  for (const e of index)
    assert.equal(segment.readUInt32BE(uint(e.value, 0x53ac)), uint(e.value, 0x53ab))
  assert.equal(read(read(segment, 0x1549a966), 0x4489).readDoubleBE(), 2000)
  const clusters = elements.filter((c) => c.id === 0x1f43b675)
  const cues = children(read(segment, 0x1c53bb6b))

  assert.equal(cues.length, 2)
  assert.equal(clusters.length, 2)
  let last = -1
  let count = 0

  for (const [i, c] of clusters.entries()) {
    const base = uint(c.value, 0xe7)

    assert.equal(base, i * 1000)
    assert.equal(uint(cues[i].value, 0xb3), base)
    assert.equal(uint(read(cues[i].value, 0xb7), 0xf1), c.offset)
    const blocks = children(c.value).slice(1)

    assert.deepEqual([...blocks[0].value.subarray(0, 4)], [0x81, 0, 0, 128])
    for (const { id, value } of blocks) {
      const block = id === 0xa0 ? read(value, 0xa1) : value
      const time = base + block.readInt16BE(1)

      assert.ok(time >= last)
      last = time
      count++
    }
  }
  assert.equal(count, 161)
  assert.equal(uint(read(clusters[1].value, 0xa0), 0x75a2), 13_500_000)
  const tracks = children(read(segment, 0x1654ae6b))

  assert.equal(read(tracks[0].value, 0x86).toString(), 'V_VP8')
  assert.equal(read(tracks[1].value, 0x86).toString(), 'A_OPUS')
  assert.equal(uint(tracks[1].value, 0x56aa), 6_500_000)
  assert.equal(read(tracks[1].value, 0x63a2).readUInt16LE(10), 312)
})

test('silent motion has no audio track', async () => {
  const data = Buffer.from(await muxWebM(540, 960, 2, packets().video, []).arrayBuffer())
  const tracks = read(read(data, 0x18538067), 0x1654ae6b)

  assert.equal(children(tracks).length, 1)
  assert.equal(data.includes('OpusHead'), false)
})

test('invalid timing, missing frames and invalid codec data reject the export', () => {
  const { video, audio } = packets()

  assert.throws(() => muxWebM(0, 960, 2, video, audio), RangeError)
  assert.throws(() => muxWebM(540, 960, 2, video.slice(1), audio), RangeError)
  assert.throws(() => muxWebM(540, 960, 2, video, audio.slice(0, 10)), RangeError)
  assert.throws(() => muxWebM(540, 960, 2, video, audio, new Uint8Array()), RangeError)
  video[0].key = false
  assert.throws(() => muxWebM(540, 960, 2, video, audio), RangeError)
  video[0].key = true
  audio[2].time = audio[1].time
  assert.throws(() => muxWebM(540, 960, 2, video, audio), RangeError)
  video[2].data = new Uint8Array()
  assert.throws(() => muxWebM(540, 960, 2, video, []), RangeError)
})
