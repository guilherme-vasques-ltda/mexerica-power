// Runs the Vision picker's resize in a real Chromium: synthetic images are encoded and
// decoded by the browser, the bytes it produces go through the main process check and
// a simulated provider. No network, no paid API, no personal files.
//   CHROME=/path/to/chromium node scripts/mexerica/vision-resize-chromium.mjs [report.json]
import assert from 'node:assert/strict'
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
  args: ['--no-sandbox'],
})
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
      const started = performance.now()
      const input = { name: file.name, type: file.type, bytes: file.size, ...(await size(file)) }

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

    const cases = {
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
  assert.equal(c['small-jpeg'].untouched, true)
  assert.deepEqual([c['small-jpeg'].output.width, c['small-jpeg'].output.height], [800, 600])
  assert.equal(c['small-jpeg'].output.bytes, c['small-jpeg'].input.bytes)
  assert.equal(c['small-jpeg'].provider.ok, true)
  assert.deepEqual([c['rotated-large'].output.width, c['rotated-large'].output.height], [784, 1568])
  for (const name of ['random-bytes', 'giant-png-header', 'giant-jpeg-header'])
    assert.equal(c[name].error, 'unreadable', name)
  assert.equal(c['over-25-mb'].error, 'unsupported')
  assert.equal(c.svg.error, 'unsupported')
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
console.log('Chromium', report.browser, '- all checks passed')
