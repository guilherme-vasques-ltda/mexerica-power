export type Packet = { time: number; key: boolean; data: Uint8Array<ArrayBuffer> }

const MAX_BYTES = 128 * 1024 * 1024

export function check(ok: boolean) {
  if (!ok) throw new RangeError('Invalid encoded cut')
}

export function concat(...parts: Uint8Array[]) {
  const data = new Uint8Array(parts.reduce((total, p) => total + p.byteLength, 0))
  let pos = 0

  for (const part of parts) {
    data.set(part, pos)
    pos += part.byteLength
  }

  return data
}

function validate(packets: Packet[], video: boolean) {
  let total = 0
  let last = -Infinity

  for (const [i, p] of packets.entries()) {
    check(Number.isSafeInteger(p.time) && p.time > last && typeof p.key === 'boolean')
    check(p.data instanceof Uint8Array && p.data.length > 0)
    if (video) check(Math.abs(p.time - (i * 1e6) / 30) <= 1000)
    else if (i) check(p.time - last <= 120001)
    total += p.data.byteLength
    last = p.time
  }

  return total
}

export function checkCut(
  width: number,
  height: number,
  seconds: number,
  video: Packet[],
  audio: Packet[],
) {
  check(
    Number.isInteger(width) &&
      Number.isInteger(height) &&
      width > 0 &&
      height > 0 &&
      width * height <= 16777216,
  )
  check(
    Number.isFinite(seconds) &&
      seconds > 0 &&
      seconds <= 30 &&
      video.length > 0 &&
      Math.abs(seconds * 30 - video.length) < 1e-6,
  )
  check(video[0].key && video[0].time === 0 && audio.length <= 12001)
  check(validate(video, true) + validate(audio, false) <= MAX_BYTES)
}

// Canvas video can be either full or limited range. Use the encoder output,
// not the canvas RGB settings, for the YUV matrix and quantization range.
const cicp = {
  bt709: 1,
  bt470bg: 5,
  smpte170m: 6,
  'iec61966-2-1': 13,
  bt2020: 9,
  'bt2020-ncl': 9,
  smpte2084: 16,
  'arib-std-b67': 18,
  smpte432: 12,
}

function code(value?: string | null) {
  return value && Object.hasOwn(cicp, value) ? cicp[value as keyof typeof cicp] : 2
}

export function colorTags(color: VideoColorSpaceInit) {
  return {
    matrix: code(color.matrix),
    primaries: code(color.primaries),
    transfer: code(color.transfer),
    full: color.fullRange,
  }
}
