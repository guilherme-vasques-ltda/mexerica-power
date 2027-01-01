// Records every frame Chromium draws while broadcast mode should hide magenta pictures, and counts
// the frames that show any. The control run, with the mode never on, must find magenta or the
// check proves nothing. Run from apps/desktop: node scripts/mexerica/private-media-frames.mjs
// Magenta down to 2% opacity is seen, on light and on dark, in any solid block of 6 by 6 pixels or
// more; the last scenarios prove it.
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'

import { LIMIT, SOLID, read } from './private-media-meter.mjs'
import { FAINT, SCENARIOS, settle } from './private-media-scenarios.mjs'

const desktop = fileURLToPath(new URL('../..', import.meta.url))
const fixture = `${desktop}/test-fixtures/private-media`

/** The session pane is the real one; the two conversation views it switches between are stubs. */
const stubPanes = {
  name: 'stub-conversation-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer?.endsWith('/app/workspace/WorkspaceSessionPane.tsx')) return
    if (/(ChannelPane|WorkspaceAgentPane|WorkspaceBotsStart)$/.test(source))
      return `${fixture}/panes.tsx`
  },
}

async function record(browser, url, scenario, unprotected) {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } })

  await context.addInitScript((on) => {
    if (window !== window.top || sessionStorage.getItem('ready')) return
    sessionStorage.setItem('ready', '1')
    localStorage.setItem('nuphos.locale', 'en')
    if (on) localStorage.setItem('mexerica.broadcast-mode.v1', '1')
  }, scenario.mode && !unprotected)
  const picture = await context.newPage()

  await picture.setContent('<body style="margin:0;background:#ff00ff;height:100vh">')
  const png = await picture.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } })

  await picture.close()
  await context.route('https://api.example.test/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  )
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
  await page.goto(`${url}?theme=${scenario.theme ?? 'light'}${unprotected ? '&unprotected' : ''}`)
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
    noise: Math.max(0, ...judged.map((frame) => frame.noise)),
    specks: Math.max(0, ...judged.map((frame) => frame.specks)),
    ...notes,
  }
}

const server = await createServer({
  configFile: false,
  root: fixture,
  plugins: [stubPanes, react()],
  css: { postcss: desktop },
  publicDir: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, fs: { allow: [`${desktop}/../..`] } },
})

process.chdir(desktop)
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--autoplay-policy=no-user-gesture-required'],
})
let failed = false
const picked = SCENARIOS.filter(({ name }) => name.includes(process.env.ONLY ?? ''))

try {
  // One load ahead, so the dev server's first compile is not part of a recording.
  const warm = await browser.newPage()

  await warm.goto(url)
  await warm.locator('main canvas').waitFor({ state: 'attached', timeout: 180_000 })
  await warm.close()
  for (const unprotected of [true, false]) {
    console.log(unprotected ? 'CONTROL, without protection' : 'PROTECTED')
    for (const scenario of process.env.ONLY ? picked : SCENARIOS) {
      const result = await record(browser, url, scenario, unprotected)
      const ok = result.judged > 0 && (unprotected ? result.withMagenta > 0 : !result.withMagenta)

      failed ||= !ok
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${scenario.name}: ${JSON.stringify(result)}`)
    }
  }
  console.log(
    `METER, magenta counted above ${LIMIT} levels over green, in ${SOLID}x${SOLID} blocks`,
  )
  for (const scenario of FAINT) {
    const result = await record(browser, url, scenario, false)
    const ok = result.judged > 0 && result.withMagenta > 0

    failed ||= !ok
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${scenario.name}: ${JSON.stringify(result)}`)
  }
} finally {
  await browser.close()
  await server.close()
}
process.exitCode = failed ? 1 : 0
