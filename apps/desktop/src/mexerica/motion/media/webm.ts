import { check, checkCut, colorTags, concat } from './packets.ts'

import type { Packet } from './packets.ts'

// WebM subset for short, constant-rate cuts. All offsets in SeekHead and Cues
// are relative to the first byte of the Segment payload.
const INFO = 0x1549a966
const TRACKS = 0x1654ae6b
const CUES = 0x1c53bb6b

function uint(value: number, size = 0) {
  const data = new Uint8Array(4)

  new DataView(data.buffer).setUint32(0, value)

  return data.subarray(4 - (size || Math.max(1, Math.ceil((32 - Math.clz32(value)) / 8))))
}

function float(value: number) {
  const data = new Uint8Array(8)

  new DataView(data.buffer).setFloat64(0, value)

  return data
}

// A size whose payload bits are all one denotes unknown length. Skip that code.
function header(id: number, n: number) {
  let marker = 128

  while (n >= marker - 1) marker *= 128

  return concat(uint(id), uint(marker + n))
}

function element(id: number, ...parts: Uint8Array[]) {
  const size = parts.reduce((total, part) => total + part.byteLength, 0)

  return concat(header(id, size), ...parts)
}
const numberTag = (id: number, n: number) => element(id, uint(n))
const stringTag = (id: number, s: string) => element(id, new TextEncoder().encode(s))

function seekHead(info: number, tracks: number, cues: number) {
  const pointer = (id: number, position: number) =>
    element(0x4dbb, numberTag(0x53ab, id), element(0x53ac, uint(position, 4)))

  return element(0x114d9b74, pointer(INFO, info), pointer(TRACKS, tracks), pointer(CUES, cues))
}

function opus(description?: Uint8Array) {
  const head =
    description ??
    new Uint8Array([...new TextEncoder().encode('OpusHead'), 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0])

  check(
    head.length === 19 &&
      new TextDecoder().decode(head.subarray(0, 8)) === 'OpusHead' &&
      head[8] === 1 &&
      head[9] === 2 &&
      head[18] === 0,
  )
  const delay = Math.round(((head[10] + head[11] * 256) * 1e9) / 48000)
  const track = element(
    0xae,
    numberTag(0xd7, 2),
    numberTag(0x73c5, 2),
    numberTag(0x83, 2),
    numberTag(0x9c, 0),
    stringTag(0x86, 'A_OPUS'),
    element(0x63a2, head),
    numberTag(0x56aa, delay),
    numberTag(0x56bb, 80_000_000),
    element(0xe1, element(0xb5, float(48000)), numberTag(0x9f, 2)),
  )

  return { track, delay }
}

type VideoSettings = { codec: string; space?: VideoColorSpaceInit }

function colour(space?: VideoColorSpaceInit) {
  if (!space) return new Uint8Array()
  const { matrix, primaries, transfer, full } = colorTags(space)
  const range = full == null ? 0 : Number(full) + 1

  return element(
    0x55b0,
    numberTag(0x55b1, matrix),
    numberTag(0x55b9, range),
    numberTag(0x55ba, transfer),
    numberTag(0x55bb, primaries),
  )
}

function videoTrack(width: number, height: number, config?: VideoSettings) {
  return element(
    0xae,
    numberTag(0xd7, 1),
    numberTag(0x73c5, 1),
    numberTag(0x83, 1),
    numberTag(0x9c, 0),
    stringTag(0x86, config?.codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8'),
    numberTag(0x23e383, 33_333_333),
    element(0xe0, numberTag(0xb0, width), numberTag(0xba, height), colour(config?.space)),
  )
}

type Frame = { ms: number; packet: Packet; sound: boolean }
function interleave(video: Packet[], audio: Packet[], seconds: number) {
  const frames: Frame[] = video.map((packet) => ({
    packet,
    ms: Math.round(packet.time / 1000),
    sound: false,
  }))

  if (audio.length) {
    const start = audio[0].time

    check(start >= -120000 && start <= 1000)
    for (const packet of audio)
      frames.push({ packet, ms: Math.round((packet.time - start) / 1000), sound: true })
    const end = frames[frames.length - 1].ms

    check(end <= seconds * 1000 + 1 && end >= seconds * 1000 - 121)
  }

  // Stable ordering puts the video keyframe before any audio at the same time.
  return frames.sort((a, b) => a.ms - b.ms)
}

function cluster(frames: Frame[], start: number, end: number, padding: number) {
  const base = frames[start].ms
  const parts: Uint8Array[] = [numberTag(0xe7, base)]

  for (let i = start; i < end; i++) {
    const { packet, sound, ms } = frames[i]
    const offset = ms - base
    const block = new Uint8Array([sound ? 0x82 : 0x81, offset >> 8, offset & 255, 0])

    if (sound && i === frames.length - 1 && padding > 0) {
      // Encoder lookahead can add one final partial Opus packet.
      parts.push(
        element(0xa0, element(0xa1, block, packet.data), element(0x75a2, uint(padding, 4))),
      )
    } else {
      if (sound || packet.key) block[3] = 0x80
      parts.push(header(0xa3, 4 + packet.data.length), block, packet.data)
    }
  }
  const payload = concat(...parts)

  return [header(0x1f43b675, payload.length), payload]
}

export function muxWebM(
  width: number,
  height: number,
  seconds: number,
  ...sources: [video: Packet[], audio: Packet[], description?: Uint8Array, settings?: VideoSettings]
): Blob {
  const [video, audio, description, settings] = sources

  checkCut(width, height, seconds, video, audio)
  const ebml = element(
    0x1a45dfa3,
    numberTag(0x4286, 1),
    numberTag(0x42f7, 1),
    numberTag(0x42f2, 4),
    numberTag(0x42f3, 8),
    stringTag(0x4282, 'webm'),
    numberTag(0x4287, 4),
    numberTag(0x4285, 2),
  )
  const info = element(
    INFO,
    numberTag(0x2ad7b1, 1_000_000),
    element(0x4489, float(seconds * 1000)),
    stringTag(0x4d80, 'Mexerica'),
    stringTag(0x5741, 'Mexerica Motion'),
  )
  const sound = audio.length ? opus(description) : undefined
  const tracks = element(
    TRACKS,
    videoTrack(width, height, settings),
    sound?.track ?? new Uint8Array(),
  )
  const infoAt = seekHead(0, 0, 0).length
  const tracksAt = infoAt + info.length
  let pos = tracksAt + tracks.length
  const frames = interleave(video, audio, seconds)
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const points: Uint8Array[] = []
  const last = audio.length - 1
  const padding =
    last > 0
      ? Math.round(
          (audio[last].time * 2 - audio[last - 1].time - audio[0].time - seconds * 1e6) * 1000,
        ) - (sound?.delay ?? 0)
      : 0

  for (let start = 0; start < frames.length;) {
    let end = start + 1

    while (end < frames.length && (frames[end].sound || !frames[end].packet.key)) end++
    const parts = cluster(frames, start, end, padding)

    points.push(
      element(
        0xbb,
        numberTag(0xb3, frames[start].ms),
        element(0xb7, numberTag(0xf7, 1), numberTag(0xf1, pos)),
      ),
    )
    for (const part of parts) {
      chunks.push(part)
      pos += part.length
    }
    start = end
  }
  const cues = element(CUES, ...points)
  const segment = header(0x18538067, pos + cues.length)

  return new Blob([ebml, segment, seekHead(infoAt, tracksAt, pos), info, tracks, ...chunks, cues], {
    type: 'video/webm',
  })
}
