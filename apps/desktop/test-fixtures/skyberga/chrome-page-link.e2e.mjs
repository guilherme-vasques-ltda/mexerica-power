import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { chromePageServer } from '../../electron/main/mexerica/skyberga/chrome-page-server.ts'
import { PAGE_DISCOVERY, pageKeyPair } from '../../shared/mexerica/skyberga-chrome-wire.ts'

const extension = resolve('build/chrome-extension')
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'))
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[a-f\d]/gu, (digit) => 'abcdefghijklmnop'[Number.parseInt(digit, 16)])
const home = await mkdtemp(join(tmpdir(), 'skyberga-chrome-page-'))
const site = createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><title>Example fixture</title><button>Choose this</button>')
})
await new Promise((onListen) => site.listen(0, '127.0.0.1', onListen))
const origin = `http://127.0.0.1:${site.address().port}`
const transport = await chromePageServer(await pageKeyPair())
let browser

try {
  browser = await chromium.launchPersistentContext(home, {
    channel: 'chromium',
    executablePath: process.env.CHROME,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  })
  const page = browser.pages()[0] ?? (await browser.newPage())
  const popup = await browser.newPage()

  await page.goto(origin)
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  const invitation = transport.invite(async () => true)
  const paired = await popup.evaluate(
    async (invite) =>
      chrome.runtime.sendMessage({
        type: 'page-pair',
        invite,
      }),
    `${invitation.port}.${invitation.secret}`,
  )

  assert.deepEqual(paired, { ok: true })
  await page.bringToFront()
  const permission = await popup.evaluate(async () =>
    chrome.runtime.sendMessage({
      type: 'page-permission',
      change: { addOpenSite: true },
    }),
  )

  assert.deepEqual(permission.sites, [origin])
  assert.equal(permission.enabled, true)
  const request = randomUUID()
  const { signal } = new AbortController()
  const discovery = transport.begin({ ...PAGE_DISCOVERY, request }, () => true)
  const discovered = await discovery.call({ phase: 'discover', scope: 'selected' }, signal)

  assert.equal(discovered.state, 'answered')
  assert.equal(discovered.data.origin, origin)
  const exchange = transport.begin({ request, ...discovered.data }, () => true)
  const marker = randomBytes(24).toString('base64url')

  assert.deepEqual(await exchange.call({ phase: 'mark', marker }, signal), {
    state: 'answered',
    data: { ok: true },
  })
  assert.equal(
    await page
      .locator('html')
      .innerText()
      .then((text) => text.includes(marker)),
    false,
  )
  const client = await browser.newCDPSession(page)
  const tree = await client.send('Accessibility.getFullAXTree')

  assert.equal(tree.nodes.filter((node) => node.name?.value === marker).length, 1)
  assert.deepEqual(await exchange.call({ phase: 'confirm', marker }, signal), {
    state: 'answered',
    data: { ok: true },
  })
  const reading = await exchange.call({ phase: 'controls' }, signal)

  assert.deepEqual(reading, {
    state: 'answered',
    data: {
      ok: true,
      cut: false,
      controls: [{ role: 'button', name: 'Choose this', enabled: true }],
    },
  })
  const timings = []

  for (let i = 0; i < 30; i++) {
    const begin = performance.now()
    const next = transport.begin({ ...PAGE_DISCOVERY, request }, () => true)
    const still = await next.call({ phase: 'discover', scope: 'selected' }, signal)

    timings.push(performance.now() - begin)
    assert.equal(still.state, 'answered')
    assert.deepEqual(still.data, discovered.data)
  }
  timings.sort((a, b) => a - b)
  console.log(
    `Extension pairing and signed read: passed. 30 document rechecks: median ${((timings[14] + timings[15]) / 2).toFixed(1)} ms, max ${timings[29].toFixed(1)} ms`,
  )
  const otherSite = new URL(origin)

  otherSite.hostname = 'localhost'
  await page.evaluate(
    (url) =>
      new Promise((ready) => {
        const frame = document.createElement('iframe')

        frame.addEventListener('load', ready, { once: true })
        frame.src = url
        document.body.append(frame)
      }),
    otherSite.href,
  )
  const framedRequest = randomUUID()
  const framed = transport.begin({ ...PAGE_DISCOVERY, request: framedRequest }, () => true)
  const framedScope = await framed.call({ phase: 'discover', scope: 'selected' }, signal)

  assert.equal(framedScope.state, 'answered')
  const withFrame = transport.begin({ request: framedRequest, ...framedScope.data }, () => true)
  const framedMarker = randomBytes(24).toString('base64url')

  assert.deepEqual(await withFrame.call({ phase: 'mark', marker: framedMarker }, signal), {
    state: 'answered',
    data: { ok: true },
  })
  assert.deepEqual(await withFrame.call({ phase: 'confirm', marker: framedMarker }, signal), {
    state: 'answered',
    data: { ok: true },
  })
  assert.deepEqual(await withFrame.call({ phase: 'controls' }, signal), {
    state: 'answered',
    data: { ok: false, otherSite: true },
  })
  const disabled = await popup.evaluate(async () =>
    chrome.runtime.sendMessage({
      type: 'page-permission',
      change: { enabled: false, scope: 'selected' },
    }),
  )

  assert.equal(disabled.enabled, false)
  assert.equal(
    transport.begin({ ...PAGE_DISCOVERY, request }, () => true),
    null,
  )
} finally {
  transport.close()
  await browser?.close()
  site.closeAllConnections()
  site.close()
  await rm(home, { recursive: true, force: true })
}
