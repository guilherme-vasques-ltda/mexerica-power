import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import {
  computeScaledDimensions,
  MAX_RAW_PICK_BYTES,
  MAX_VISION_EDGE_PX,
  prepareVisionImage,
  VisionImageError,
} from './resize.ts'
import { MAX_VISION_BYTES } from './types.ts'

type Encode = (type: string, quality: number | undefined, width: number, height: number) => number

const MB = 1024 * 1024
const decoded = new Map<File, { width: number; height: number } | Error>()
const log = {
  decodes: [] as unknown[],
  closed: [] as File[],
  canvases: [] as { width: number; height: number }[],
  draws: [] as unknown[][],
  fills: [] as { style: string; composite: string; rect: number[] }[],
  encodes: [] as { type: string; quality?: number }[],
}
const encoder: { size: Encode } = { size: () => MB }

class FakeCanvas {
  width: number
  height: number

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    log.canvases.push({ width, height })
  }

  getContext() {
    return {
      fillStyle: '',
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage: (...args: unknown[]) => log.draws.push(args),
      fillRect(...rect: number[]) {
        log.fills.push({ style: this.fillStyle, composite: this.globalCompositeOperation, rect })
      },
    }
  }

  async convertToBlob({ type, quality }: { type: string; quality?: number }) {
    log.encodes.push({ type, quality })

    return new Blob([new Uint8Array(encoder.size(type, quality, this.width, this.height))], {
      type,
    })
  }
}

Object.assign(globalThis, {
  OffscreenCanvas: FakeCanvas,
  createImageBitmap: async (file: File, options: unknown) => {
    log.decodes.push(options)
    const size = decoded.get(file)

    if (!size) throw new Error('Not an image')
    if (size instanceof Error) throw size

    return { ...size, close: () => log.closed.push(file) }
  },
})

afterEach(() => {
  decoded.clear()
  for (const list of Object.values(log)) list.length = 0
  encoder.size = () => MB
})

function photo(name: string, type: string, bytes: number, width: number, height: number) {
  const file = new File([new Uint8Array(bytes)], name, { type })

  decoded.set(file, { width, height })

  return file
}

async function rejection(file: File) {
  const error = await prepareVisionImage(file).then(
    () => assert.fail('The image should have been rejected'),
    (problem: unknown) => problem,
  )

  assert.ok(error instanceof VisionImageError)

  return error.reason
}

test('limits match the request', () => {
  assert.equal(MAX_VISION_EDGE_PX, 1568)
  assert.equal(MAX_RAW_PICK_BYTES, 25 * MB)
})

test('scaled dimensions keep the aspect ratio and never enlarge', () => {
  assert.deepEqual(computeScaledDimensions(4032, 3024), { width: 1568, height: 1176 })
  assert.deepEqual(computeScaledDimensions(3024, 4032), { width: 1176, height: 1568 })
  assert.deepEqual(computeScaledDimensions(4000, 4000), { width: 1568, height: 1568 })
  assert.deepEqual(computeScaledDimensions(3840, 2160), { width: 1568, height: 882 })
  assert.deepEqual(computeScaledDimensions(800, 600), { width: 800, height: 600 })
  assert.deepEqual(computeScaledDimensions(1568, 1000), { width: 1568, height: 1000 })
  assert.deepEqual(computeScaledDimensions(1569, 1), { width: 1568, height: 1 })
  assert.deepEqual(computeScaledDimensions(1, 20000), { width: 1, height: 1568 })
  assert.deepEqual(computeScaledDimensions(1000, 500, 100), { width: 100, height: 50 })
  for (const [width, height] of [
    [0, 10],
    [10, -1],
    [Number.NaN, 10],
    [10, Number.POSITIVE_INFINITY],
  ])
    assert.throws(() => computeScaledDimensions(width, height), RangeError)
})

test('a small image is returned untouched without re-encoding', async () => {
  const file = photo('small.jpg', 'image/jpeg', 200 * 1024, 800, 600)

  assert.equal(await prepareVisionImage(file), file)
  assert.deepEqual(log.decodes, [{ imageOrientation: 'from-image' }])
  assert.deepEqual(log.canvases, [])
  assert.deepEqual(log.encodes, [])
  assert.deepEqual(log.closed, [file])
})

test('a 4K image under 5 MB is reduced to the edge limit in its own format', async () => {
  const file = photo('wide.jpg', 'image/jpeg', 2 * MB, 3840, 2160)
  const result = await prepareVisionImage(file)

  assert.notEqual(result, file)
  assert.equal(result.type, 'image/jpeg')
  assert.equal(result.name, 'wide.jpg')
  assert.equal(result.size, MB)
  assert.deepEqual(log.canvases, [{ width: 1568, height: 882 }])
  assert.deepEqual(log.draws.at(0)?.slice(1), [0, 0, 1568, 882])
  assert.deepEqual(log.encodes, [{ type: 'image/jpeg', quality: 0.88 }])
  assert.deepEqual(log.fills, [])
  assert.deepEqual(log.closed, [file])
})

test('a phone photo over 5 MB steps down the quality until it fits', async () => {
  const file = photo('phone.webp', 'image/webp', 12 * MB, 3024, 4032)

  encoder.size = (_, quality = 1) => (quality < 0.7 ? 4 * MB : 6 * MB)
  const result = await prepareVisionImage(file)

  assert.equal(result.type, 'image/webp')
  assert.equal(result.size, 4 * MB)
  assert.deepEqual(log.canvases, [{ width: 1176, height: 1568 }])
  assert.deepEqual(
    log.encodes.map(({ quality }) => quality),
    [0.88, 0.78, 0.68],
  )
  assert.deepEqual(log.closed, [file])
})

test('a heavy image already inside the edge limit is re-encoded at its own size', async () => {
  const file = photo('dense.jpg', 'image/jpeg', 6 * MB, 1500, 1000)
  const result = await prepareVisionImage(file)

  assert.equal(result.size, MB)
  assert.deepEqual(log.canvases, [{ width: 1500, height: 1000 }])
})

test('a resized PNG stays lossless when it fits', async () => {
  const file = photo('screen.png', 'image/png', 9 * MB, 5120, 2880)
  const result = await prepareVisionImage(file)

  assert.equal(result.type, 'image/png')
  assert.equal(result.name, 'screen.png')
  assert.deepEqual(log.encodes, [{ type: 'image/png', quality: undefined }])
  assert.deepEqual(log.fills, [])
})

test('a PNG still over 5 MB becomes a JPEG on a white background', async () => {
  const file = photo('retina.capture.png', 'image/png', 20 * MB, 5120, 2880)

  encoder.size = (type, quality = 1) => (type === 'image/png' || quality > 0.8 ? 6 * MB : 3 * MB)
  const result = await prepareVisionImage(file)

  assert.equal(result.type, 'image/jpeg')
  assert.equal(result.name, 'retina.capture.jpg')
  assert.equal(result.size, 3 * MB)
  assert.deepEqual(log.encodes, [
    { type: 'image/png', quality: undefined },
    { type: 'image/jpeg', quality: 0.88 },
    { type: 'image/jpeg', quality: 0.78 },
  ])
  assert.deepEqual(log.fills, [
    { style: '#ffffff', composite: 'destination-over', rect: [0, 0, 1568, 882] },
  ])
})

test('an image that cannot fit in 5 MB is refused and still released', async () => {
  const file = photo('noise.jpg', 'image/jpeg', 20 * MB, 6000, 4000)

  encoder.size = () => MAX_VISION_BYTES + 1
  assert.equal(await rejection(file), 'too-large')
  assert.equal(log.encodes.length, 3)
  assert.deepEqual(log.closed, [file])
})

test('unsupported, empty and oversized files are refused before decoding', async () => {
  for (const file of [
    new File(['<svg/>'], 'vector.svg', { type: 'image/svg+xml' }),
    new File(['GIF89a'], 'moving.gif', { type: 'image/gif' }),
    new File(['x'], 'photo.heic', { type: 'image/heic' }),
    new File([], 'empty.png', { type: 'image/png' }),
    new File([new Uint8Array(MAX_RAW_PICK_BYTES + 1)], 'huge.jpg', { type: 'image/jpeg' }),
  ])
    assert.equal(await rejection(file), 'unsupported')
  assert.deepEqual(log.decodes, [])
})

test('the raw limit itself is still accepted', async () => {
  const file = photo('limit.jpg', 'image/jpeg', MAX_RAW_PICK_BYTES, 4000, 3000)

  assert.equal((await prepareVisionImage(file)).size, MB)
})

test('a corrupted file is refused as unreadable', async () => {
  const file = new File([Uint8Array.of(1, 2, 3)], 'broken.png', { type: 'image/png' })

  decoded.set(file, new Error('The source image could not be decoded.'))
  assert.equal(await rejection(file), 'unreadable')
  assert.deepEqual(log.closed, [])
})

test('a failing or format-changing encoder is refused and the bitmap released', async () => {
  const file = photo('wide.webp', 'image/webp', 7 * MB, 4000, 3000)

  encoder.size = () => {
    throw new Error('Encoding failed')
  }
  assert.equal(await rejection(file), 'unreadable')
  assert.deepEqual(log.closed, [file])

  log.closed.length = 0
  const other = photo('other.webp', 'image/webp', 7 * MB, 4000, 3000)
  const convert = FakeCanvas.prototype.convertToBlob

  FakeCanvas.prototype.convertToBlob = async () =>
    new Blob([new Uint8Array(10)], { type: 'image/png' })
  try {
    assert.equal(await rejection(other), 'unreadable')
  } finally {
    FakeCanvas.prototype.convertToBlob = convert
  }
  assert.deepEqual(log.closed, [other])
})
