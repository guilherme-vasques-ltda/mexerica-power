// Runs the Vision picker's resize in a real Chromium: synthetic images are encoded and
// decoded by the browser, the bytes it produces go through the main process check and
// a simulated provider. No network, no paid API, no personal files.
//   CHROME=/path/to/chromium node scripts/mexerica/vision-resize-chromium.mjs [report.json]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from 'playwright-core'

import { cleanVisionImage } from '../../electron/main/mexerica/vision/image.ts'
import { createVisionService } from '../../electron/main/mexerica/vision/service.ts'

const MB = 1024 * 1024
const MAX_VISION_BYTES = 5 * MB
const origin = 'http://vision.test'
const vision = new URL('../../src/mexerica/vision/', import.meta.url)
const module = (name) => stripTypeScriptTypes(readFileSync(new URL(name, vision), 'utf8'))

async function simulatedProvider() {
  const root = mkdtempSync(join(tmpdir(), 'vision-resize-'))
  const owner = {
    userId: 'owner',
    api: 'https://app.example.test',
    epoch: 1,
    signal: new AbortController().signal,
  }
  const bodies = []
  const card = {
    name: 'Simulated',
    type: 'openai-chat',
    baseUrl: 'https://vision.example.test/v1',
    models: ['simulated'],
    revision: 'fixture',
    readKey: async () => 'fixture-simulated-credential',
  }
  const service = createVisionService({
    root,
    keys: { get: async () => null, set: async () => {}, delete: async () => false },
    connections: {
      list: (userId, api) => (userId === owner.userId && api === owner.api ? [card] : []),
    },
    session: () => owner,
    send: async (_url, options) => {
      bodies.push(String(options.body))

      return Response.json({ choices: [{ message: { content: 'Simulated description' } }] })
    },
  })
  const [provider] = await service.providers()

  assert.ok(provider, 'the simulated provider is listed')

  return {
    bodies,
    analyze: (image, mime) =>
      service.analyze(1, {
        requestId: crypto.randomUUID(),
        providerId: provider.id,
        model: 'simulated',
        instruction: 'Describe this image.',
        image,
        mime,
        confirmed: true,
      }),
    close: () => rmSync(root, { force: true, recursive: true }),
  }
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME ?? '/usr/local/bin/chromium',
  args: ['--no-sandbox', '--class=vision-resize-proof'],
})

function rendererMiB() {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='])
    .toString()
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/u))
    .map(([pid, ppid, rss, ...args]) => ({ pid, ppid, rss: Number(rss), args: args.join(' ') }))
  const root = rows.find(
    (row) => row.args.includes('--class=vision-resize-proof') && !row.args.includes('--type='),
  )
  const tree = new Set([root?.pid])

  for (let grew = true; grew;) {
    grew = false
    for (const row of rows)
      if (!tree.has(row.pid) && tree.has(row.ppid)) grew = tree.add(row.pid).size > 0
  }

  return rows.filter((row) => tree.has(row.pid)).reduce((sum, row) => sum + row.rss, 0) / 1024
}

async function peak(work) {
  await new Promise((resolve) => setTimeout(resolve, 1000))
  const base = rendererMiB()
  let top = base
  let running = true
  const sampler = (async () => {
    while (running) {
      top = Math.max(top, rendererMiB())
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  })()
  const result = await work()

  running = false
  await sampler

  return { ...result, peakMiB: Math.round(top - base) }
}
const provider = await simulatedProvider()
const report = { browser: browser.version(), cases: {} }

try {
  const page = await browser.newPage()
  const external = []

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())

    if (url.origin !== origin) {
      external.push(url.href)

      return route.abort()
    }
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>vision</title>',
      })

    return route.fulfill({ contentType: 'text/javascript', body: module(url.pathname.slice(1)) })
  })
  await page.goto(origin + '/')
  await page.evaluate(async () => {
    const { prepareVisionImage } = await import('/resize.ts')
    let seed = 7
    const random = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32

    function paint(width, height, noise) {
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      const pixels = context.createImageData(width, height)

      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          const grain = noise ? (random() - 0.5) * noise : 0

          pixels.data[i] = (x / width) * 255 + grain
          pixels.data[i + 1] = (y / height) * 255 + grain
          pixels.data[i + 2] = ((x + y) % 256) + grain
          pixels.data[i + 3] = 255
        }
      context.putImageData(pixels, 0, 0)

      return canvas
    }

    async function encoded(width, height, noise, type, quality, name) {
      const blob = await paint(width, height, noise).convertToBlob({ type, quality })

      if (blob.type !== type) throw new Error('Chromium did not encode ' + type)

      return new File([blob], name, { type })
    }

    function exifOrientation(bytes, orientation) {
      const tiff = [
        0x4d,
        0x4d,
        0,
        0x2a,
        0,
        0,
        0,
        8,
        0,
        1,
        1,
        0x12,
        0,
        3,
        0,
        0,
        0,
        1,
        0,
        orientation,
        0,
        0,
        0,
        0,
        0,
        0,
      ]
      const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
      const size = payload.length + 2
      const segment = [0xff, 0xe1, size >> 8, size & 0xff, ...payload]

      return new Uint8Array([...bytes.slice(0, 2), ...segment, ...bytes.slice(2)])
    }

    async function base64(blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let text = ''

      for (let i = 0; i < bytes.length; i += 0x8000)
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))

      return btoa(text)
    }

    async function size(blob) {
      try {
        const image = await createImageBitmap(blob)
        const result = { width: image.width, height: image.height }

        image.close()

        return result
      } catch (error) {
        return { error: String(error) }
      }
    }

    async function run(file) {
      const input = { name: file.name, type: file.type, bytes: file.size, ...(await size(file)) }
      const started = performance.now()

      try {
        const output = await prepareVisionImage(file)

        return {
          input,
          ms: Math.round(performance.now() - started),
          untouched: output === file,
          output: {
            name: output.name,
            type: output.type,
            bytes: output.size,
            ...(await size(output)),
          },
          data: await base64(output),
        }
      } catch (error) {
        return {
          input,
          ms: Math.round(performance.now() - started),
          error: error.reason ?? String(error),
        }
      }
    }

    const jpegSmall = await encoded(800, 600, 90, 'image/jpeg', 0.9, 'small.jpg')
    const rotatedSmall = new File(
      [
        exifOrientation(
          new Uint8Array(
            await (await encoded(600, 400, 20, 'image/jpeg', 0.9, 'r.jpg')).arrayBuffer(),
          ),
          6,
        ),
      ],
      'rotated-small.jpg',
      { type: 'image/jpeg' },
    )
    const rotatedLarge = new File(
      [
        exifOrientation(
          new Uint8Array(
            await (await encoded(4000, 2000, 20, 'image/jpeg', 0.9, 'r.jpg')).arrayBuffer(),
          ),
          6,
        ),
      ],
      'rotated-large.jpg',
      { type: 'image/jpeg' },
    )
    function crc32(bytes) {
      let crc = ~0

      for (const byte of bytes) {
        crc ^= byte
        for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
      }

      return ~crc >>> 0
    }

    async function giant(type, name) {
      const bytes = new Uint8Array(
        await (await encoded(64, 64, 255, type, 0.9, name)).arrayBuffer(),
      )
      const view = new DataView(bytes.buffer)

      if (type === 'image/png') {
        view.setUint32(16, 60000)
        view.setUint32(20, 60000)
        view.setUint32(29, crc32(bytes.subarray(12, 29)))
      } else {
        const sof = bytes.findIndex((byte, i) => byte === 0xff && bytes[i + 1] === 0xc0)

        view.setUint16(sof + 5, 65000)
        view.setUint16(sof + 7, 65000)
      }

      return new File([bytes], name, { type })
    }

    const giantPng = await giant('image/png', 'giant.png')
    const giantJpeg = await giant('image/jpeg', 'giant.jpg')
    const truncated = new File(
      [(await encoded(2000, 1500, 40, 'image/jpeg', 0.9, 't.jpg')).slice(0, 60_000)],
      'truncated.jpg',
      { type: 'image/jpeg' },
    )

    const disguised = new File(
      [
        Uint8Array.from([
          ...[0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x08, 0x07, 0x84, 0x03, 0x80, 0, 0],
          ...[0, 0xff, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0],
          ...[0x02, 0x02, 0x44, 0x01, 0, 0x3b],
        ]),
      ],
      'green.png',
      { type: 'image/png' },
    )
    const budget = await giant('image/png', 'budget.png')

    const overBudget = await (async () => {
      const bytes = new Uint8Array(await budget.arrayBuffer())
      const view = new DataView(bytes.buffer)

      view.setUint32(16, 20000)
      view.setUint32(20, 20000)
      view.setUint32(29, crc32(bytes.subarray(12, 29)))

      return new File([bytes], 'budget.png', { type: 'image/png' })
    })()

    async function withMetadata(file, bytes) {
      const source = new Uint8Array(await file.arrayBuffer())
      const segment = new Uint8Array(0x10001)

      segment.set([0xff, 0xe1, 0xff, 0xff, ...[...'XMPfill'].map((char) => char.charCodeAt(0))])
      const count = Math.round((bytes - source.length) / segment.length)
      const parts = [
        source.slice(0, 2),
        ...Array.from({ length: count }, () => segment),
        source.slice(2),
      ]

      return new File(parts, file.name, { type: file.type })
    }

    const notes = await withMetadata(
      await encoded(800, 600, 90, 'image/jpeg', 0.9, 'notes.jpg'),
      1.45 * 1024 * 1024,
    )
    const cases = {
      'jpeg-segment-truncated': new File([notes.slice(0, 500_000)], 'cut.jpg', {
        type: 'image/jpeg',
      }),
      'jpeg-metadata-small': await withMetadata(
        await encoded(800, 600, 90, 'image/jpeg', 0.9, 'notes.jpg'),
        1.45 * 1024 * 1024,
      ),
      'jpeg-metadata-large': await withMetadata(
        await encoded(4032, 3024, 255, 'image/jpeg', 0.9, 'heavy.jpg'),
        12.48 * 1024 * 1024,
      ),
      'disguised-gif': disguised,
      'over-pixel-budget': overBudget,
      'phone-jpeg': await encoded(4032, 3024, 255, 'image/jpeg', 0.9, 'phone.jpg'),
      'phone-webp': await encoded(4032, 3024, 255, 'image/webp', 0.9, 'phone.webp'),
      'retina-png': await encoded(3000, 2000, 255, 'image/png', undefined, 'retina.png'),
      'dense-png': await encoded(1560, 1500, 255, 'image/png', undefined, 'dense.capture.png'),
      'retina-png-lossless': await encoded(
        5120,
        2880,
        0,
        'image/png',
        undefined,
        'retina-flat.png',
      ),
      '4k-jpeg': await encoded(3840, 2160, 22, 'image/jpeg', 0.9, '4k.jpg'),
      'small-jpeg': jpegSmall,
      'rotated-small': rotatedSmall,
      'rotated-large': rotatedLarge,
      'random-bytes': new File([new Uint8Array(4096).map(() => random() * 256)], 'random.png', {
        type: 'image/png',
      }),
      truncated,
      'giant-png-header': giantPng,
      'giant-jpeg-header': giantJpeg,
      'over-25-mb': new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'huge.jpg', {
        type: 'image/jpeg',
      }),
      svg: new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'vector.svg', {
        type: 'image/svg+xml',
      }),
    }
    const results = {}

    for (const [name, file] of Object.entries(cases)) results[name] = await run(file)
    window.results = results
    window.decode = async (data, type) =>
      size(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }))
  })
  const results = await page.evaluate(() => window.results)

  for (const [name, result] of Object.entries(results)) {
    const entry = { input: result.input, ms: result.ms }

    report.cases[name] = entry
    if (result.error) {
      entry.error = result.error
      continue
    }
    const bytes = Buffer.from(result.data, 'base64')
    const clean = cleanVisionImage(bytes, result.output.type)

    entry.untouched = result.untouched
    entry.output = result.output
    entry.cleanAccepted = Boolean(clean)
    entry.cleanBytes = clean?.length ?? 0
    entry.cleanDecoded = clean
      ? await page.evaluate(
          ([data, type]) => window.decode(data, type),
          [Buffer.from(clean).toString('base64'), result.output.type],
        )
      : null
    const answer = await provider.analyze(bytes, result.output.type)

    entry.provider = answer
    entry.providerGotCleanImage = Boolean(
      clean && provider.bodies.at(-1)?.includes(Buffer.from(clean).toString('base64')),
    )
  }
  const fixtures = await page.evaluate(async () => {
    let seed = 329
    const random = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32

    async function bytes(canvas, type, quality) {
      const data = new Uint8Array(
        await (await canvas.convertToBlob({ type, quality })).arrayBuffer(),
      )
      let text = ''

      for (let i = 0; i < data.length; i += 0x8000)
        text += String.fromCharCode(...data.subarray(i, i + 0x8000))

      return btoa(text)
    }

    const camera = new OffscreenCanvas(8000, 6000)
    const lens = camera.getContext('2d')
    const tile = new OffscreenCanvas(256, 256)
    const grain = tile.getContext('2d').createImageData(256, 256)

    for (let i = 0; i < grain.data.length; i += 4) {
      grain.data.fill(random() * 255, i, i + 3)
      grain.data[i + 3] = 40
    }
    tile.getContext('2d').putImageData(grain, 0, 0)
    const light = lens.createLinearGradient(0, 0, 8000, 6000)

    light.addColorStop(0, '#c84')
    light.addColorStop(1, '#159')
    lens.fillStyle = light
    lens.fillRect(0, 0, 8000, 6000)
    lens.fillStyle = lens.createPattern(tile, 'repeat')
    lens.fillRect(0, 0, 8000, 6000)
    const camera48 = await bytes(camera, 'image/jpeg', 0.9)

    camera.width = 1
    const sheet = new OffscreenCanvas(12000, 10000)
    const paper = sheet.getContext('2d')
    const patch = paper.createImageData(2400, 1600)

    paper.fillStyle = '#fff'
    paper.fillRect(0, 0, 12000, 10000)
    for (let i = 0; i < patch.data.length; i += 4) {
      patch.data[i] = random() * 256
      patch.data[i + 1] = random() * 256
      patch.data[i + 2] = random() * 256
      patch.data[i + 3] = 255
    }
    paper.putImageData(patch, 100, 100)
    const sheet120 = await bytes(sheet, 'image/png')

    sheet.width = 1

    return { 'camera48.jpg': camera48, 'sheet120.png': sheet120 }
  })
  const memory = await browser.newPage()

  await memory.route('**/*', (route) => {
    const url = new URL(route.request().url())

    if (url.origin !== origin) {
      external.push(url.href)

      return route.abort()
    }
    if (url.pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    if (url.pathname.startsWith('/fx/'))
      return route.fulfill({ body: Buffer.from(fixtures[url.pathname.slice(4)], 'base64') })

    return route.fulfill({ contentType: 'text/javascript', body: module(url.pathname.slice(1)) })
  })
  await page.close()
  await memory.goto(origin + '/')
  await memory.evaluate(async () => {
    const decode = globalThis.createImageBitmap

    window.decoding = { now: 0, most: 0, order: [] }
    globalThis.createImageBitmap = async (file, options) => {
      window.decoding.order.push(file.name)
      window.decoding.most = Math.max(window.decoding.most, ++window.decoding.now)
      try {
        return await decode(file, options)
      } finally {
        window.decoding.now--
      }
    }
    const load = async (name, type) =>
      new File([await (await fetch('/fx/' + name)).blob()], name, { type })

    window.camera = await load('camera48.jpg', 'image/jpeg')
    window.sheet = await load('sheet120.png', 'image/png')
    const vision = await import('/resize.ts')
    const shape = (file) => file && [file.name, file.type, file.size]
    const named = (name) => new File([window.sheet], name, { type: 'image/png' })

    window.scenarios = {
      async camera48() {
        const file = await vision.prepareVisionImage(window.camera)
        const bitmap = await createImageBitmap(file)
        const size = [bitmap.width, bitmap.height]

        bitmap.close()

        return { input: window.camera.size, output: shape(file), size }
      },
      async sheet120Single() {
        return { output: shape(await vision.prepareVisionImage(window.sheet)) }
      },
      async sheet120TwoAtOnce() {
        const both = [
          vision.prepareVisionImage(window.sheet),
          vision.prepareVisionImage(window.sheet),
        ]

        return { output: (await Promise.all(both)).map(shape) }
      },
      async sheet120RapidSwitch() {
        const preparer = vision.createVisionPreparer()
        const first = preparer.choose(named('first.png'))

        while (!window.decoding.order.length) await new Promise((resolve) => setTimeout(resolve, 1))
        const rest = [preparer.choose(named('second.png')), preparer.choose(named('third.png'))]

        return { output: (await Promise.all([first, ...rest])).map(shape) }
      },
    }
  })
  const scenario = (name) =>
    peak(() =>
      memory.evaluate(async (wanted) => {
        window.decoding = { now: 0, most: 0, order: [] }
        const started = performance.now()
        const outcome = await window.scenarios[wanted]()

        return {
          ...outcome,
          ms: Math.round(performance.now() - started),
          decoding: window.decoding,
        }
      }, name),
    )

  report.memory = {}
  for (const name of ['camera48', 'sheet120Single', 'sheet120TwoAtOnce', 'sheet120RapidSwitch'])
    report.memory[name] = await scenario(name)
  report.external = external
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2))

  const c = report.cases
  const resized = [
    'phone-jpeg',
    'phone-webp',
    'retina-png',
    'retina-png-lossless',
    '4k-jpeg',
    'rotated-large',
  ]

  for (const name of ['phone-jpeg', 'phone-webp', 'retina-png'])
    assert.ok(
      c[name].input.bytes > 6 * MB && c[name].input.bytes < 20 * MB,
      name + ' input is 6-20 MB',
    )
  assert.ok(
    c['4k-jpeg'].input.bytes > 1.5 * MB && c['4k-jpeg'].input.bytes <= MAX_VISION_BYTES,
    '4k input is about 2 MB',
  )
  for (const name of resized) {
    const {
      output,
      cleanAccepted,
      cleanDecoded,
      provider: answer,
      providerGotCleanImage,
      untouched,
    } = c[name]

    assert.equal(untouched, false, name)
    assert.ok(Math.max(output.width, output.height) <= 1568, name + ' edge')
    assert.equal(Math.max(output.width, output.height), 1568, name + ' uses the full edge')
    assert.ok(output.bytes <= MAX_VISION_BYTES, name + ' bytes')
    assert.ok(cleanAccepted, name + ' passes cleanVisionImage')
    assert.deepEqual(
      [cleanDecoded.width, cleanDecoded.height],
      [output.width, output.height],
      name + ' still decodes after cleaning',
    )
    assert.deepEqual(
      answer,
      { ok: true, text: 'Simulated description' },
      name + ' simulated provider',
    )
    assert.ok(providerGotCleanImage, name + ' provider received the cleaned bytes')
  }
  assert.equal(c['retina-png'].output.type, 'image/png')
  assert.ok(c['dense-png'].input.bytes > 6 * MB, 'dense PNG input is over 6 MB')
  assert.equal(c['dense-png'].output.type, 'image/jpeg')
  assert.equal(c['dense-png'].output.name, 'dense.capture.jpg')
  assert.deepEqual([c['dense-png'].output.width, c['dense-png'].output.height], [1560, 1500])
  assert.ok(c['dense-png'].output.bytes <= MAX_VISION_BYTES && c['dense-png'].cleanAccepted)
  assert.deepEqual(c['dense-png'].provider, { ok: true, text: 'Simulated description' })
  assert.ok(c['dense-png'].providerGotCleanImage)
  assert.equal(c['retina-png-lossless'].output.type, 'image/png')
  assert.equal(c['phone-webp'].output.type, 'image/webp')
  const notes = c['jpeg-metadata-small']
  const heavy = c['jpeg-metadata-large']

  assert.ok(notes.input.bytes > 1.4 * MB && notes.untouched, 'small JPEG with metadata is intact')
  assert.deepEqual(
    [notes.output.width, notes.output.height, notes.output.bytes],
    [800, 600, notes.input.bytes],
  )
  assert.ok(notes.cleanAccepted && notes.provider.ok && notes.providerGotCleanImage)
  assert.ok(heavy.input.bytes > 12 * MB && !heavy.untouched, 'large JPEG with metadata is reduced')
  assert.deepEqual([heavy.output.width, heavy.output.height], [1568, 1176])
  assert.ok(heavy.output.bytes <= MAX_VISION_BYTES)
  assert.ok(heavy.cleanAccepted && heavy.provider.ok && heavy.providerGotCleanImage)
  assert.equal(c['jpeg-segment-truncated'].error, 'unreadable')
  assert.equal(c['small-jpeg'].untouched, true)
  assert.deepEqual([c['small-jpeg'].output.width, c['small-jpeg'].output.height], [800, 600])
  assert.equal(c['small-jpeg'].output.bytes, c['small-jpeg'].input.bytes)
  assert.equal(c['small-jpeg'].provider.ok, true)
  assert.deepEqual([c['rotated-large'].output.width, c['rotated-large'].output.height], [784, 1568])
  assert.equal(c['random-bytes'].error, 'unsupported')
  assert.equal(c.truncated.error, 'unreadable')
  for (const name of ['giant-png-header', 'giant-jpeg-header'])
    assert.equal(c[name].error, 'too-large', name)
  assert.equal(c['over-25-mb'].error, 'unsupported')
  assert.equal(c.svg.error, 'unsupported')
  const m = report.memory

  assert.ok(m.camera48.input > 6 * MB, '48 MP input size')
  assert.deepEqual(m.camera48.size, [1568, 1176], '48 MP photo accepted and reduced')
  assert.ok(m.camera48.output[2] <= MAX_VISION_BYTES)
  assert.deepEqual(m.sheet120Single.output.slice(1), ['image/png', m.sheet120Single.output[2]])
  assert.equal(m.sheet120RapidSwitch.decoding.most, 1, 'one decode at a time')
  assert.deepEqual(m.sheet120RapidSwitch.decoding.order, ['first.png', 'third.png'])
  assert.deepEqual(
    m.sheet120RapidSwitch.output.map((entry) => entry?.[0] ?? null),
    [null, null, 'third.png'],
  )
  assert.ok(
    m.sheet120RapidSwitch.peakMiB < m.sheet120TwoAtOnce.peakMiB,
    'the preparer keeps the peak below two parallel decodes',
  )
  assert.deepEqual(
    [c['disguised-gif'].input.width, c['disguised-gif'].input.height],
    [1800, 900],
    'Chromium itself decodes the disguised GIF',
  )
  assert.equal(c['disguised-gif'].error, 'unsupported')
  assert.equal(c['over-pixel-budget'].error, 'too-large')
  assert.deepEqual(external, [])
} finally {
  provider.close()
  await browser.close()
}

for (const [name, entry] of Object.entries(report.cases))
  console.log(
    name.padEnd(20),
    JSON.stringify({
      in: entry.input,
      ms: entry.ms,
      out: entry.output,
      error: entry.error,
      clean: entry.cleanAccepted && entry.cleanDecoded,
      provider: entry.provider?.ok,
    }),
  )
for (const [name, entry] of Object.entries(report.memory))
  console.log(
    name.padEnd(20),
    JSON.stringify({
      peakMiB: entry.peakMiB,
      ms: entry.ms,
      decodes: entry.decoding.order,
      most: entry.decoding.most,
      out: entry.output,
    }),
  )
console.log('Chromium', report.browser, '- all checks passed')
