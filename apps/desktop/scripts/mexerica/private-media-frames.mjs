// Records every frame Chromium draws while broadcast mode should hide magenta pictures, and counts
// the frames that show any. The control run, without the protection, must find magenta or the
// check proves nothing. Run from apps/desktop: node scripts/mexerica/private-media-frames.mjs
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const desktop = fileURLToPath(new URL('../..', import.meta.url))

/** The pixels of an 8-bit RGB or RGBA PNG, as Chromium's screencast writes them. */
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

/** Magenta at any opacity, over light or dark: red and blue alike and both well above green. */
function read(png) {
  const { width, channels, data } = pixels(png)
  let magenta = 0

  for (let i = 0; i < data.length; i += channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]

    if (r - g > 30 && b - g > 30 && Math.abs(r - b) < 12) magenta += 1
  }
  const corner = (10 * width + 10) * channels
  const marked = data[corner] < 40 && data[corner + 1] > 215 && data[corner + 2] < 40

  return { magenta, marked }
}

/** A green square painted in the same frame as the change the step makes. */
const MARK = `document.body.append(Object.assign(document.createElement('div'), {
  style: 'position:fixed;left:0;top:0;width:30px;height:30px;background:#00ff00;z-index:2147483647',
}))`

const settle = (page, ms = 700) => page.waitForTimeout(ms)
/** How many Web Animations the viewer started since the last call, to prove it really moved. */
const animations = (page) => page.evaluate(() => window.flights.splice(0).length)
const revealFirst = (page) => page.locator('button[aria-label="Show image"]').first()

// `after` scenarios judge only the frames carrying the mark; the others judge every frame.
const SCENARIOS = [
  { name: 'opens with the mode already on', mode: true, steps: async () => {} },
  {
    name: 'mode turned on over pictures on screen',
    mode: false,
    after: true,
    steps: async (page) => {
      await page.evaluate(`window.harness.setMode(true); ${MARK}`)
    },
  },
  {
    name: 'a new message arrives',
    mode: true,
    steps: async (page) => {
      await page.evaluate(() => window.harness.addMessage())
    },
  },
  {
    name: 'viewer opens and closes, animated',
    mode: true,
    steps: async (page, notes) => {
      await animations(page)
      await page.evaluate(() => window.harness.open(0))
      await settle(page)
      notes.animationsOpening = await animations(page)
      await page.keyboard.press('Escape')
      await settle(page)
      notes.animationsClosing = await animations(page)
    },
  },
  {
    name: 'stepping between pictures, zoomed and back',
    mode: true,
    steps: async (page) => {
      await page.evaluate(() => window.harness.open(0))
      await settle(page)
      for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight', '+', '0']) {
        await page.keyboard.press(key)
        await page.waitForTimeout(250)
      }
    },
  },
  {
    name: 'mode turned on while the viewer shrinks away',
    mode: false,
    after: true,
    steps: async (page, notes) => {
      await page.evaluate(() => window.harness.open(0))
      await settle(page)
      await animations(page)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(50)
      notes.animationsBeforeTurnedOn = await animations(page)
      await page.evaluate(`window.harness.setMode(true); ${MARK}`)
    },
  },
  {
    name: 'account changes with a picture shown',
    mode: true,
    after: true,
    // Without protection there is no cover to press.
    steps: async (page, notes, unprotected) => {
      if (!unprotected) await revealFirst(page).click()
      await settle(page)
      await page.evaluate(`window.harness.switchAccount(); ${MARK}`)
    },
  },
]

async function record(browser, url, scenario, unprotected) {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } })

  await context.addInitScript((on) => {
    if (window !== window.top || sessionStorage.getItem('ready')) return
    sessionStorage.setItem('ready', '1')
    localStorage.setItem('nuphos.locale', 'en')
    if (on) localStorage.setItem('mexerica.broadcast-mode.v1', '1')
  }, scenario.mode)
  await context.addInitScript(() => {
    const animate = Element.prototype.animate

    window.flights = []
    Element.prototype.animate = function (...args) {
      window.flights.push(this.tagName)

      return animate.apply(this, args)
    }
  })
  const page = await context.newPage()
  const errors = []
  const frames = []

  page.on('pageerror', (error) => errors.push(error.message))
  const cdp = await context.newCDPSession(page)

  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    frames.push(Buffer.from(data, 'base64'))
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
  await page.goto(`${url}${unprotected ? '?unprotected' : ''}`)
  await page.locator('main canvas').waitFor({ state: 'attached' })
  await settle(page, 1200)
  const notes = {}

  await scenario.steps(page, notes, unprotected)
  await settle(page)
  await cdp.send('Page.stopScreencast')
  await context.close()
  if (errors.length) throw new Error(`${scenario.name}: ${errors.join('; ')}`)

  const seen = frames.map(read)
  const judged = scenario.after ? seen.filter((frame) => frame.marked) : seen

  return {
    frames: seen.length,
    judged: judged.length,
    withMagenta: judged.filter((frame) => frame.magenta > 0).length,
    mostPixels: Math.max(0, ...judged.map((frame) => frame.magenta)),
    ...notes,
  }
}

const server = await createServer({
  configFile: false,
  root: `${desktop}/test-fixtures/private-media`,
  plugins: [react()],
  css: { postcss: desktop },
  publicDir: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, fs: { allow: [`${desktop}/../..`] } },
})

process.chdir(desktop)
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
let failed = false

try {
  // One load ahead, so the dev server's first compile is not part of a recording.
  const warm = await browser.newPage()

  await warm.goto(url)
  await warm.locator('main canvas').waitFor({ state: 'attached', timeout: 180_000 })
  await warm.close()
  for (const unprotected of [true, false]) {
    console.log(unprotected ? 'CONTROL, without protection' : 'PROTECTED')
    for (const scenario of SCENARIOS) {
      const result = await record(browser, url, scenario, unprotected)
      const ok = result.judged > 0 && (unprotected ? result.withMagenta > 0 : !result.withMagenta)

      failed ||= !ok
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${scenario.name}: ${JSON.stringify(result)}`)
    }
  }
} finally {
  await browser.close()
  await server.close()
}
process.exitCode = failed ? 1 : 0
