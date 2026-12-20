// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Usage: node test-fixtures/stream-pacing/measure.mjs <label>=<built dir> [...]
// Builds come from: STREAM_PACING_OUT=<dir> npx vite build -c vite.stream-pacing.config.mjs
// Prints one JSON line per build and scenario. Needs a display (headed Chromium) and
// CHROMIUM_PATH when Chromium is not on the default path.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

import { chromium } from 'playwright-core'

const HISTORY = (process.env.PACING_HISTORY ?? '30,200,1000').split(',').map(Number)
const SAMPLES = Number(process.env.PACING_SAMPLES ?? '100')
const WARMUP = 5
const BLOCKS = 4
const DELTAS_PER_TURN = 12
const DELTA_GAP_MS = 30
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

function serve(dir) {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
    let file = join(dir, path)

    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory())
      file = join(dir, 'index.html')
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    createReadStream(file).pipe(res)
  })

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b)

  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]
}

function summary(values) {
  const sorted = [...values].sort((a, b) => a - b)

  return {
    n: sorted.length,
    p50: Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10,
    p95: Math.round(p95(sorted) * 10) / 10,
    max: Math.round(sorted.at(-1) * 10) / 10,
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function openPage(browser, origin, history) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()

  await page.addInitScript(() => {
    window.__longTasks = 0
    window.__frameGaps = 0
    new PerformanceObserver((list) => {
      window.__longTasks += list.getEntries().filter((e) => e.duration >= 50).length
    }).observe({ type: 'longtask', buffered: false })
    let last = 0
    const frame = (now) => {
      if (last && now - last > 50) window.__frameGaps += 1
      last = now
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  await page.goto(`${origin}/?history=${String(history)}`)
  await page.waitForFunction(() => 'pacing' in window, null, { timeout: 120_000 })
  await page.focus('#composer')

  return page
}

async function turn(page, index, typed) {
  await page.evaluate(() => window.pacing.newTurn())
  await sleep(20)
  for (let k = 0; k < DELTAS_PER_TURN; k += 1) {
    const marker = `m${String(index)}x${String(k)}`
    const probe = k === DELTAS_PER_TURN / 2

    await page.evaluate(
      ([text, mark]) => window.pacing.delta(text, mark),
      [`Trecho ${marker} da resposta, com texto comum. `, probe ? marker : undefined],
    )
    if (k % 4 === 0) {
      await page.keyboard.type('a')
      typed.count += 1
    }
    await sleep(DELTA_GAP_MS)
  }
  await page.evaluate(() => window.pacing.end())
  await page.waitForFunction(
    (n) => document.querySelector('[data-ended]')?.getAttribute('data-ended') === String(n),
    index + 1,
    { timeout: 60_000 },
  )
  await sleep(40)
}

async function block(page, from, count, typed) {
  const delta = []
  const end = []

  for (let i = 0; i < count; i += 1) {
    await turn(page, from + i, typed)
    for (const r of await page.evaluate(() => window.pacing.results()))
      (r.kind === 'end' ? end : delta).push(r.ms)
  }

  return { delta, end }
}

const builds = process.argv.slice(2).map((arg) => {
  const [label, dir] = arg.split('=')

  return { label, dir }
})
const browser = await chromium.launch({
  headless: false,
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/local/bin/chromium',
})
const servers = []

for (const build of builds) {
  const server = await serve(build.dir)

  servers.push(server)
  build.origin = `http://127.0.0.1:${String(server.address().port)}`
}

for (const history of HISTORY) {
  const state = new Map()

  for (const build of builds) {
    const page = await openPage(browser, build.origin, history)
    const typed = { count: 0 }

    await block(page, 0, WARMUP, typed)
    await page.evaluate(() => {
      window.__longTasks = 0
      window.__frameGaps = 0
    })
    state.set(build.label, { page, typed, next: WARMUP, delta: [], end: [] })
  }
  const perBlock = Math.ceil(SAMPLES / BLOCKS)

  for (let b = 0; b < BLOCKS; b += 1) {
    const order = b % 2 === 0 ? builds : [...builds].reverse()

    for (const build of order) {
      const s = state.get(build.label)
      const got = await block(s.page, s.next, perBlock, s.typed)

      s.next += perBlock
      s.delta.push(...got.delta)
      s.end.push(...got.end)
    }
  }
  for (const build of builds) {
    const s = state.get(build.label)
    const page = s.page
    const extra = await page.evaluate(() => ({
      longTasks: window.__longTasks,
      frameGapsOver50ms: window.__frameGaps,
      composer: document.querySelector('#composer').value.length,
      composerFocused: document.activeElement?.id === 'composer',
      pendingBuffers: window.pacing.pendingTimers(),
    }))

    console.log(
      JSON.stringify({
        build: build.label,
        history,
        deltaToPaint: summary(s.delta.slice(0, SAMPLES)),
        endToFinalPaint: summary(s.end.slice(0, SAMPLES)),
        ...extra,
        typed: s.typed.count,
      }),
    )
    await page.close()
  }
}

await browser.close()
for (const server of servers) server.close()
