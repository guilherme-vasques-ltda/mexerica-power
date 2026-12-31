// Reads the frames Chromium's screencast writes and counts the pixels that lean to magenta.
import { inflateSync } from 'node:zlib'

/** The pixels of an 8-bit RGB or RGBA PNG. */
function pixels(png) {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const channels = png[25] === 6 ? 4 : 3
  const chunks = []

  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12)
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT')
      chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
  const raw = inflateSync(Buffer.concat(chunks))
  const stride = width * channels
  const out = Buffer.alloc(stride * height)

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]

    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? out[y * stride + x - channels] : 0
      const b = y > 0 ? out[(y - 1) * stride + x] : 0
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter]

      out[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predicted) & 255
    }
  }

  return { width, channels, data: out }
}

/**
 * Magenta at opacity a lifts red and blue about 255a above green: at 2% that is 5 levels on white
 * and 2 on the dark sheet, which leans blue-green. Text and icon edges also leave coloured specks,
 * some far stronger, so only a solid SOLID by SOLID block counts.
 */
export const LIMIT = 1
export const SOLID = 6
/** How far apart red and blue may be: the dark sheet alone sets them 6 apart. */
const ALIKE = 8

/** Each value becomes the lowest of the SOLID values starting there, \`step\` apart. */
function lowest(values, step, length) {
  for (let i = 0; i < length; i += 1)
    for (let n = 1; n < SOLID; n += 1) {
      const next = i + n * step < length ? values[i + n * step] : -255

      if (next < values[i]) values[i] = next
    }
}

export function read(png) {
  const { width, channels, data } = pixels(png)
  const lean = new Int16Array(data.length / channels)
  let specks = 0

  for (let p = 0; p < lean.length; p += 1) {
    const i = p * channels
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]

    lean[p] = Math.abs(r - b) > ALIKE ? -255 : Math.min(r - g, b - g)
    if (lean[p] > LIMIT) specks += 1
  }
  lowest(lean, 1, lean.length)
  lowest(lean, width, lean.length)
  let magenta = 0
  let noise = 0

  for (const block of lean)
    if (block > LIMIT) magenta += 1
    else if (block > noise) noise = block
  const corner = (10 * width + 10) * channels
  const marked = data[corner] < 40 && data[corner + 1] > 215 && data[corner + 2] < 40

  return { magenta, noise, specks, marked }
}
