// Non-fragmented ISO BMFF for the editor's short, constant-rate cuts.
// AVC Baseline has no frame reordering. Both clocks use 48 kHz so frame and
// AAC access unit boundaries are exact, including cuts at 30 fps.
import { check, checkCut, colorTags, concat } from './packets.ts'

import type { Packet } from './packets.ts'

const RATE = 48000
const AAC = 1024
const ascii = (s: string) => new TextEncoder().encode(s)
const zero = (n: number) => new Uint8Array(n)
const short = (n: number) => Uint8Array.of(n >>> 8, n)

function words(...values: number[]) {
  const bytes = zero(values.length * 4)
  const view = new DataView(bytes.buffer)

  for (const [i, n] of values.entries()) view.setUint32(i * 4, n)

  return bytes
}
function box(id: string, ...parts: Uint8Array[]) {
  const size = 8 + parts.reduce((total, p) => total + p.byteLength, 0)

  return concat(words(size), ascii(id), ...parts)
}
const full = (id: string, ...parts: Uint8Array[]) => box(id, words(0), ...parts)
const matrix = words(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000)
const reference = words(0, 1)
const dataInfo = box('dinf', full('dref', words(1), box('url ', words(1))))

type Config = {
  width: number
  height: number
  seconds: number
  avc: Uint8Array
  aac?: Uint8Array
  space?: VideoColorSpaceInit
}

function videoEntry({ width, height, avc, space }: Config) {
  check(avc.length >= 7 && avc[0] === 1)
  const color = space && colorTags(space)
  const colr = color
    ? box(
        'colr',
        ascii('nclx'),
        short(color.primaries),
        short(color.transfer),
        short(color.matrix),
        Uint8Array.of(Number(Boolean(color.full)) << 7),
      )
    : zero(0)

  return box(
    'avc1',
    reference,
    zero(16),
    short(width),
    short(height),
    words(72 << 16, 72 << 16, 0),
    short(1),
    zero(32),
    short(24),
    short(65535),
    box('avcC', avc),
    colr,
  )
}

// MPEG-4 descriptors in this subset fit a single size byte.
function descriptor(tag: number, ...parts: Uint8Array[]) {
  const data = concat(...parts)

  check(data.length < 128)

  return concat(Uint8Array.of(tag, data.length), data)
}
function audioEntry(config: Uint8Array = Uint8Array.of(0x11, 0x90)) {
  // AAC-LC, 48 kHz stereo, raw access units (no ADTS headers).
  check(config.length >= 2 && config[0] === 0x11 && (config[1] & 0xf8) === 0x90)
  const decoder = descriptor(
    4,
    Uint8Array.of(0x40, 0x15, 0, 0, 0),
    words(192000, 192000),
    descriptor(5, config),
  )
  const es = descriptor(3, short(2), Uint8Array.of(0), decoder, descriptor(6, Uint8Array.of(2)))

  return box(
    'mp4a',
    reference,
    zero(8),
    short(2),
    short(16),
    words(0, RATE * 65536),
    full('esds', es),
  )
}

type Track = { samples: Packet[]; offsets: number[]; sound: boolean }
function sampleTable({ samples, offsets, sound }: Track, config: Config, start: number) {
  const sizes = samples.map((s) => s.data.length)
  const sync = samples.flatMap((s, i) => (s.key ? [i + 1] : []))
  const duration = sound ? AAC : RATE / 30

  return box(
    'stbl',
    full('stsd', words(1), sound ? audioEntry(config.aac) : videoEntry(config)),
    full('stts', words(1, samples.length, duration)),
    full('stsc', words(1, 1, 1, 1)),
    full('stsz', words(0, samples.length, ...sizes)),
    full('stco', words(offsets.length, ...offsets.map((n) => start + n))),
    sound ? zero(0) : full('stss', words(sync.length, ...sync)),
  )
}
function audioStart(samples: Packet[], length: number) {
  const extra = samples.length * AAC - length
  const offset = Math.round((-samples[0].time * RATE) / 1e6)

  check(extra >= 0 && extra <= 8192 && offset >= -48 && offset <= extra)
  for (const [i, s] of samples.entries()) {
    check(Math.abs(((s.time - samples[0].time) * RATE) / 1e6 - i * AAC) < 2)
  }

  // Some encoders expose negative start timestamps. Others start from zero
  // and flush extra frames. Leave only the sub-frame tail as final padding.
  return offset > 0 ? offset : Math.floor(extra / AAC) * AAC
}
function track(t: Track, config: Config, start: number) {
  const { sound, samples } = t
  const length = Math.round(config.seconds * RATE)
  const header = box(
    'tkhd',
    words(3, 0, 0, sound ? 2 : 1, 0, length),
    zero(12),
    short(sound ? 256 : 0),
    short(0),
    matrix,
    words(sound ? 0 : config.width << 16, sound ? 0 : config.height << 16),
  )
  const edit = sound
    ? box('edts', full('elst', words(1, length, audioStart(samples, length), 65536)))
    : zero(0)
  const media = full(
    'mdhd',
    words(0, 0, RATE, sound ? samples.length * AAC : length),
    short(0x55c4),
    short(0),
  )
  const handler = full('hdlr', zero(4), ascii(sound ? 'soun' : 'vide'), zero(13))
  const info = box(
    'minf',
    sound ? full('smhd', zero(4)) : box('vmhd', words(1, 0, 0)),
    dataInfo,
    sampleTable(t, config, start),
  )

  return box('trak', header, edit, box('mdia', media, handler, info))
}

export function muxMP4(config: Config, video: Packet[], audio: Packet[]) {
  const { width, height, seconds } = config

  checkCut(width, height, seconds, video, audio)
  const file = box('ftyp', ascii('isom'), words(512), ascii('isomiso2avc1mp41'))
  const header = full(
    'mvhd',
    words(0, 0, RATE, Math.round(seconds * RATE), 65536),
    short(256),
    zero(10),
    matrix,
    zero(24),
    words(3),
  )
  const tracks: Track[] = [{ samples: video, offsets: [], sound: false }]

  if (audio.length) tracks.push({ samples: audio, offsets: [], sound: true })
  const packets = tracks.flatMap((t) => t.samples.map((sample) => ({ t, sample })))
  let size = 8

  packets.sort((a, b) => a.sample.time - b.sample.time)
  for (const { t, sample } of packets) {
    t.offsets.push(size)
    size += sample.data.length
  }

  // Fixed-width offsets let us put the index first without copying payloads.
  const movie = (start: number) =>
    box('moov', header, ...tracks.map((t) => track(t, config, start)))
  const moov = movie(file.length + movie(0).length)

  return new Blob([file, moov, words(size), ascii('mdat'), ...packets.map((p) => p.sample.data)], {
    type: 'video/mp4',
  })
}
