import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import {
  computeScaledDimensions,
  createVisionPreparer,
  MAX_RAW_PICK_BYTES,
  MAX_VISION_EDGE_PX,
  MAX_VISION_PIXELS,
  prepareVisionImage,
  readImageHeader,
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
  events: [] as string[],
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
    log.events.push('encode')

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

    return {
      ...size,
      close: () => {
        log.closed.push(file)
        log.events.push('close')
      },
    }
  },
})

afterEach(() => {
  decoded.clear()
  for (const list of Object.values(log)) list.length = 0
  encoder.size = () => MB
})

function u32be(value: number) {
  return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
}

function u16be(value: number) {
  return [value >>> 8, value & 255]
}

function u24le(value: number) {
  return [value & 255, (value >>> 8) & 255, value >>> 16]
}

function ascii(text: string) {
  return [...text].map((char) => char.charCodeAt(0))
}

function riff(chunk: string, payload: number[]) {
  const size = payload.length

  return [
    ...ascii('RIFF'),
    ...u24le(size + 12),
    0,
    ...ascii('WEBP'),
    ...ascii(chunk),
    ...u24le(size),
    0,
    ...payload,
  ]
}

function header(type: string, width: number, height: number, variant = '') {
  if (type === 'image/png')
    return [
      ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      ...u32be(13),
      ...ascii('IHDR'),
      ...u32be(width),
      ...u32be(height),
      ...[8, 6, 0, 0, 0, 0, 0, 0, 0],
    ]
  if (type === 'image/jpeg')
    return [
      ...[0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
      ...[0xff, 0xc0, 0, 17, 8, ...u16be(height), ...u16be(width), 3, 1, 0x22, 0, 2, 0x11, 1],
      ...[3, 0x11, 1],
    ]
  if (variant === 'VP8 ')
    return riff('VP8 ', [
      0x10,
      0,
      0,
      0x9d,
      0x01,
      0x2a,
      width & 255,
      width >>> 8,
      height & 255,
      height >>> 8,
    ])
  if (variant === 'VP8L') {
    const bits = (width - 1) | ((height - 1) << 14)

    return riff('VP8L', [0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, bits >>> 24])
  }

  return riff('VP8X', [0, 0, 0, 0, ...u24le(width - 1), ...u24le(height - 1)])
}

function photo(name: string, type: string, bytes: number, width: number, height: number) {
  const top = header(type, width, height)
  const file = new File([Uint8Array.from(top), new Uint8Array(bytes - top.length)], name, { type })

  decoded.set(file, { width, height })

  return file
}

async function rejection(file: File, options?: { reduce?: boolean }) {
  const error = await prepareVisionImage(file, () => false, options).then(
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
  const file = photo('broken.png', 'image/png', 4096, 640, 480)

  decoded.set(file, new Error('The source image could not be decoded.'))
  assert.equal(await rejection(file), 'unreadable')
  assert.deepEqual(log.closed, [])
})

test('the real format and dimensions come from the file header', async () => {
  const read = (bytes: number[]) => readImageHeader(new Blob([Uint8Array.from(bytes)]))

  assert.deepEqual(await read(header('image/png', 12000, 10000)), {
    type: 'image/png',
    width: 12000,
    height: 10000,
  })
  assert.deepEqual(await read(header('image/jpeg', 8000, 6000)), {
    type: 'image/jpeg',
    width: 8000,
    height: 6000,
  })
  for (const variant of ['VP8X', 'VP8 ', 'VP8L'])
    assert.deepEqual(await read(header('image/webp', 4032, 3024, variant)), {
      type: 'image/webp',
      width: 4032,
      height: 3024,
    })
  const exif = [0xff, 0xe1, 0xff, 0xff, ...new Array<number>(0xfffd).fill(0)]
  const jpeg = header('image/jpeg', 16320, 12240)

  assert.deepEqual(await read([...jpeg.slice(0, 2), ...exif, ...exif, ...jpeg.slice(2)]), {
    type: 'image/jpeg',
    width: 16320,
    height: 12240,
  })
  assert.equal(await read([...ascii('GIF89a'), 8, 7, 132, 3, 0, 0, 0]), null)
  assert.equal(await read([...ascii('BM'), 0, 0, 0, 0]), null)
  assert.equal(await read([1, 2, 3]), null)
  assert.deepEqual(await read(header('image/png', 100, 100).slice(0, 20)), {
    type: 'image/png',
    width: 0,
    height: 0,
  })
  assert.deepEqual(await read([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0]), {
    type: 'image/jpeg',
    width: 0,
    height: 0,
  })
})

function metadata(count: number) {
  const segment = new Uint8Array(0x10001)

  segment.set([0xff, 0xe1, 0xff, 0xff])

  return Array.from({ length: count }, () => segment)
}

function heavyJpeg(name: string, width: number, height: number, segments: number, bytes: number) {
  const top = header('image/jpeg', width, height)
  const parts = [
    Uint8Array.from(top.slice(0, 2)),
    ...metadata(segments),
    Uint8Array.from(top.slice(2)),
  ]
  const used = parts.reduce((sum, part) => sum + part.length, 0)
  const file = new File([...parts, new Uint8Array(Math.max(0, bytes - used))], name, {
    type: 'image/jpeg',
  })

  decoded.set(file, { width, height })

  return file
}

function counted(file: File) {
  const reads: number[] = []
  const slice = file.slice.bind(file)

  file.slice = (start?: number, end?: number) => {
    const part = slice(start, end)

    reads.push(part.size)

    return part
  }

  return reads
}

test('JPEG metadata past the first megabyte is skipped segment by segment', async () => {
  const small = heavyJpeg('notes.jpg', 800, 600, 22, Math.round(1.45 * MB))
  const reads = counted(small)

  assert.deepEqual(await readImageHeader(small), { type: 'image/jpeg', width: 800, height: 600 })
  assert.ok(small.size > 1.4 * MB)
  assert.ok(
    reads.reduce((sum, size) => sum + size, 0) < 1024,
    'only marker heads are read, never the metadata itself',
  )
})

test('a small JPEG with heavy metadata stays untouched and a large one is still reduced', async () => {
  const small = heavyJpeg('notes.jpg', 800, 600, 22, Math.round(1.45 * MB))
  const large = heavyJpeg('phone.jpg', 4032, 3024, 40, Math.round(12.48 * MB))

  assert.equal(await prepareVisionImage(small), small)
  assert.deepEqual(log.encodes, [])
  const reduced = await prepareVisionImage(large)

  assert.equal(reduced?.type, 'image/jpeg')
  assert.deepEqual(log.canvases, [{ width: 1568, height: 1176 }])
})

test('broken JPEG segments are refused without decoding', async () => {
  const top = header('image/jpeg', 4032, 3024)
  const cases = [
    [0xff, 0xd8, 0xff, 0xe1, 0x40, 0x00, 1, 2, 3],
    [0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, ...top.slice(2)],
    [0xff, 0xd8, 0xff, 0xe1, 0x00, 0x00, ...top.slice(2)],
    [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x05, 8, 0x0b],
    [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0x12, 0x34, ...top.slice(2)],
  ]

  for (const bytes of cases) {
    const file = new File([Uint8Array.from(bytes)], 'broken.jpg', { type: 'image/jpeg' })

    decoded.set(file, { width: 4032, height: 3024 })
    assert.deepEqual(await readImageHeader(file), { type: 'image/jpeg', width: 0, height: 0 })
    assert.equal(await rejection(file), 'unreadable')
  }
  const endless = new File(
    [
      Uint8Array.from([0xff, 0xd8]),
      ...Array.from({ length: 2000 }, () => Uint8Array.of(0xff, 0xfe, 0, 2)),
      Uint8Array.from(top.slice(2)),
    ],
    'endless.jpg',
    { type: 'image/jpeg' },
  )

  assert.equal((await readImageHeader(endless))?.width, 0)
  assert.deepEqual(log.decodes, [])
})

test('a file whose content is not its declared format is refused before decoding', async () => {
  const gif = new File(
    [Uint8Array.from([...ascii('GIF89a'), 8, 7, 132, 3, 0x80, 0, 0])],
    'green.png',
    {
      type: 'image/png',
    },
  )
  const jpeg = new File([Uint8Array.from(header('image/jpeg', 1800, 900))], 'photo.png', {
    type: 'image/png',
  })

  decoded.set(gif, { width: 1800, height: 900 })
  decoded.set(jpeg, { width: 1800, height: 900 })
  assert.equal(await rejection(gif), 'unsupported')
  assert.equal(await rejection(jpeg), 'unsupported')
  assert.deepEqual(log.decodes, [])
})

test('a header without dimensions is refused before decoding', async () => {
  const file = new File([Uint8Array.from(header('image/png', 0, 900))], 'zero.png', {
    type: 'image/png',
  })

  decoded.set(file, { width: 1, height: 1 })
  assert.equal(await rejection(file), 'unreadable')
  assert.deepEqual(log.decodes, [])
})

test('an image above the pixel budget is refused before decoding', async () => {
  const side = Math.ceil(Math.sqrt(MAX_VISION_PIXELS)) + 1
  const file = photo('giant.png', 'image/png', 5 * MB, side, side)

  assert.equal(await rejection(file), 'too-large')
  assert.deepEqual(log.decodes, [])
})

test('48 and 200 megapixel camera photos are still accepted', async () => {
  for (const [width, height] of [
    [8000, 6000],
    [16320, 12240],
  ]) {
    const file = photo(`${String(width)}.jpg`, 'image/jpeg', 20 * MB, width, height)

    assert.equal((await prepareVisionImage(file))?.type, 'image/jpeg')
  }
  assert.deepEqual(log.canvases, [
    { width: 1568, height: 1176 },
    { width: 1568, height: 1176 },
  ])
})

test('the decoded bitmap is released before encoding starts', async () => {
  await prepareVisionImage(photo('wide.jpg', 'image/jpeg', 2 * MB, 3840, 2160))
  assert.deepEqual(log.events, ['close', 'encode'])
})

test('a choice that went stale during decoding is dropped without drawing', async () => {
  const file = photo('old.jpg', 'image/jpeg', 12 * MB, 4032, 3024)

  assert.equal(await prepareVisionImage(file, () => log.decodes.length > 0), null)
  assert.deepEqual(log.canvases, [])
  assert.deepEqual(log.encodes, [])
  assert.deepEqual(log.closed, [file])
})

test('a stale choice is not decoded at all', async () => {
  const file = photo('older.jpg', 'image/jpeg', 12 * MB, 4032, 3024)

  assert.equal(await prepareVisionImage(file, () => true), null)
  assert.deepEqual(log.decodes, [])
})

test('a choice that went stale while encoding stops before the next attempt', async () => {
  const file = photo('slow.webp', 'image/webp', 12 * MB, 4032, 3024)

  encoder.size = () => 6 * MB
  assert.equal(await prepareVisionImage(file, () => log.encodes.length > 0), null)
  assert.equal(log.encodes.length, 1)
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

test('a tall screenshot keeps its original bytes and dimensions when reduction is off', async () => {
  const file = photo('long.png', 'image/png', 2 * MB, 1080, 8000)
  const reduced = await prepareVisionImage(file)

  assert.notEqual(reduced, file)
  assert.deepEqual(log.canvases, [{ width: 212, height: 1568 }])
  log.canvases.length = 0
  log.encodes.length = 0
  log.closed.length = 0
  const original = await prepareVisionImage(file, () => false, { reduce: false })

  assert.ok(original)
  assert.equal(original, file)
  assert.equal(original.type, 'image/png')
  assert.deepEqual(await readImageHeader(original), {
    type: 'image/png',
    width: 1080,
    height: 8000,
  })
  assert.deepEqual(
    new Uint8Array(await original.arrayBuffer()),
    new Uint8Array(await file.arrayBuffer()),
  )
  assert.deepEqual(log.canvases, [])
  assert.deepEqual(log.encodes, [])
  assert.deepEqual(log.closed, [file])
})

test('an original over 5 MB is refused without reduction instead of being shrunk', async () => {
  const file = photo('huge.png', 'image/png', MAX_VISION_BYTES + 1, 1080, 8000)

  assert.equal(await rejection(file, { reduce: false }), 'too-large-original')
  assert.deepEqual(log.canvases, [])
  assert.deepEqual(log.encodes, [])
  assert.deepEqual(log.decodes, [])
})

test('invalid and unsupported images are refused with reduction on and off', async () => {
  const unsupported = new File(['<svg/>'], 'vector.svg', { type: 'image/svg+xml' })
  const disguised = new File(
    [Uint8Array.from([...ascii('GIF89a'), 8, 7, 132, 3, 0x80, 0, 0])],
    'green.png',
    { type: 'image/png' },
  )
  const corrupted = photo('broken.png', 'image/png', 4096, 640, 480)
  const zero = new File([Uint8Array.from(header('image/png', 0, 900))], 'zero.png', {
    type: 'image/png',
  })
  const side = Math.ceil(Math.sqrt(MAX_VISION_PIXELS)) + 1
  const giant = photo('giant.png', 'image/png', 5 * MB, side, side)

  decoded.set(corrupted, new Error('The source image could not be decoded.'))
  for (const reduce of [true, false]) {
    assert.equal(await rejection(unsupported, { reduce }), 'unsupported')
    assert.equal(await rejection(disguised, { reduce }), 'unsupported')
    assert.equal(await rejection(corrupted, { reduce }), 'unreadable')
    assert.equal(await rejection(zero, { reduce }), 'unreadable')
    assert.equal(await rejection(giant, { reduce }), 'too-large')
  }
})

test('the preparer passes the reduction option through', async () => {
  const calls: { name: string; options?: { reduce?: boolean } }[] = []
  const preparer = createVisionPreparer(async (file, _stale, options) => {
    calls.push({ name: file.name, options })

    return file as never
  })
  const file = new File(['x'], 'long.png', { type: 'image/png' })

  await preparer.choose(file, { reduce: false })
  await preparer.choose(file)
  assert.deepEqual(calls, [
    { name: 'long.png', options: { reduce: false } },
    { name: 'long.png', options: undefined },
  ])
})

test('the preparer runs one image at a time and skips superseded choices', async () => {
  const calls: string[] = []
  const finish: (() => void)[] = []
  let running = 0
  let most = 0
  const preparer = createVisionPreparer(async (file, stale) => {
    calls.push(file.name)
    most = Math.max(most, ++running)
    await new Promise<void>((resolve) => finish.push(resolve))
    running--

    return stale() ? null : (file as never)
  })
  const [a, b, c] = ['a.jpg', 'b.jpg', 'c.jpg'].map(
    (name) => new File(['x'], name, { type: 'image/jpeg' }),
  )
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  const first = preparer.choose(a)

  await tick()
  const results = [first, preparer.choose(b), preparer.choose(c)]

  await tick()
  assert.deepEqual(calls, ['a.jpg'])
  finish.shift()?.()
  await tick()
  assert.deepEqual(calls, ['a.jpg', 'c.jpg'])
  finish.shift()?.()
  assert.deepEqual(await Promise.all(results), [null, null, c])
  assert.equal(most, 1)
})

test('the preparer reports only the latest failure and can be cancelled', async () => {
  const preparer = createVisionPreparer(async (file) => {
    throw new VisionImageError(file.name === 'bad.png' ? 'unreadable' : 'too-large')
  })
  const old = preparer.choose(new File(['x'], 'old.png', { type: 'image/png' }))
  const bad = preparer.choose(new File(['x'], 'bad.png', { type: 'image/png' }))

  assert.equal(await old, null)
  await assert.rejects(bad, (error: unknown) => (error as VisionImageError).reason === 'unreadable')
  const late = preparer.choose(new File(['x'], 'late.png', { type: 'image/png' }))

  preparer.cancel()
  assert.equal(await late, null)
})
