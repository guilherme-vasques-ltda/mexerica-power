import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { chromePageServer } from '../../electron/main/mexerica/skyberga/chrome-page-server.ts'
import { PAGE_DISCOVERY, pageKeyPair } from '../../shared/mexerica/skyberga-chrome-wire.ts'

const extension = resolve('build/chrome-extension')
const out = process.env.SKYBERGA_POPUP_SHOTS
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'))
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[a-f\d]/gu, (digit) => 'abcdefghijklmnop'[Number.parseInt(digit, 16)])
const home = await mkdtemp(join(tmpdir(), 'skyberga-chrome-page-'))
const writes = process.env.MEXERICA_SKYBERGA_CHROME_WRITE === '1'
const site = createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end(`<!doctype html><title>Example fixture</title><button>Choose this</button>
    <script>document.addEventListener('click', e => {
      if (e.target.localName === 'button')
        document.documentElement.dataset.effects = Number(document.documentElement.dataset.effects || 0) + 1
    })</script>`)
})
await new Promise((onListen) => site.listen(0, '127.0.0.1', onListen))
const origin = `http://127.0.0.1:${site.address().port}`
const transport = await chromePageServer(await pageKeyPair())
let browser

try {
  browser = await chromium.launchPersistentContext(home, {
    channel: 'chromium',
    executablePath: process.env.CHROME,
    locale: 'pt-BR',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  })
  const page = browser.pages()[0] ?? (await browser.newPage())
  const popup = await browser.newPage()

  await page.goto(origin)
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  await popup
    .locator('#status')
    .filter({ hasText: /^Disconnected$/u })
    .waitFor()
  await popup.locator('#skyberga-page-status').waitFor({ state: 'hidden' })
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
  const linked = (tab) =>
    tab.evaluate(
      async () => (await chrome.runtime.sendMessage({ type: 'page-permission' })).connected,
    )

  assert.equal(await linked(popup), true)
  await page.bringToFront()
  const permission = await popup.evaluate(async () =>
    chrome.runtime.sendMessage({
      type: 'page-permission',
      change: { addOpenSite: true },
    }),
  )

  assert.deepEqual(permission.sites, [origin])
  assert.equal(permission.enabled, true)
  await popup.setViewportSize({ width: 376, height: 600 })
  await popup.reload()
  const status = popup.locator('#skyberga-page-status')

  await status.filter({ hasText: /^Skyberga conectada$/u }).waitFor()
  await popup.locator('#status').waitFor({ state: 'hidden' })
  if (out) {
    await mkdir(out, { recursive: true })
    for (const colorScheme of ['light', 'dark']) {
      await popup.emulateMedia({ colorScheme })
      await popup.locator('main').screenshot({
        path: join(out, `popup-${colorScheme}.png`),
        animations: 'disabled',
      })
    }
  }
  const agent = popup.getByText('Agente', { exact: true })

  await agent.click()
  await popup
    .locator('#status')
    .filter({ hasText: /^Disconnected$/u })
    .waitFor()
  await agent.click()
  await page.bringToFront()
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
  const ref = reading.data?.controls?.[0]?.ref

  if (writes) {
    assert.match(ref ?? '', /^[a-f\d]{32}$/u)
  } else {
    assert.equal(ref, undefined)
  }

  assert.deepEqual(reading, {
    state: 'answered',
    data: {
      ok: true,
      cut: false,
      controls: [{ role: 'button', name: 'Choose this', enabled: true, ...(writes && { ref }) }],
    },
  })
  if (writes) {
    const picked = await exchange.call({ phase: 'target', ref }, signal)

    assert.match(picked.data?.tag ?? '', /^[a-f\d]{64}$/u)
    await page.locator('button').evaluate((button) => button.replaceWith(button.cloneNode(true)))
    assert.deepEqual(await exchange.call({ phase: 'click', ref }, signal), {
      state: 'answered',
      data: { status: 'stale' },
    })
    assert.equal(await page.locator('html').getAttribute('data-effects'), null)
    const newMark = randomBytes(24).toString('base64url')

    assert.equal((await exchange.call({ phase: 'mark', marker: newMark }, signal)).data.ok, true)
    assert.equal((await exchange.call({ phase: 'confirm', marker: newMark }, signal)).data.ok, true)
    const again = await exchange.call({ phase: 'controls' }, signal)
    const fresh = again.data.controls[0].ref
    const target = await exchange.call({ phase: 'target', ref: fresh }, signal)

    assert.match(target.data?.tag ?? '', /^[a-f\d]{64}$/u)
    assert.notEqual(target.data.tag, picked.data.tag)
    assert.deepEqual(await exchange.call({ phase: 'click', ref: fresh }, signal), {
      state: 'answered',
      data: { status: 'unconfirmed' },
    })
    await exchange.call({ phase: 'click', ref: fresh }, signal)
    assert.equal(await page.locator('html').getAttribute('data-effects'), '1')
  }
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
  if (writes) {
    const revoke = transport.begin({ ...PAGE_DISCOVERY, request: randomUUID() }, () => true)

    assert.deepEqual(await revoke.call({ phase: 'revoke', work: request }, signal), {
      state: 'answered',
      data: { ok: true },
    })
    const denied = transport.begin({ ...PAGE_DISCOVERY, request }, () => true)

    assert.deepEqual(await denied.call({ phase: 'discover', scope: 'selected' }, signal), {
      state: 'answered',
      data: null,
    })
    assert.equal(await page.locator('html').getAttribute('data-effects'), '1')
    console.log(
      'Detached target refused, current target clicked exactly once, and revocation acknowledged',
    )
  }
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
  await popup.waitForFunction(
    async ({ tabId, frameUrl }) => {
      const [tab, frames] = await Promise.all([
        chrome.tabs.get(tabId),
        chrome.webNavigation.getAllFrames({ tabId }),
      ])

      return tab.status === 'complete' && frames?.some((frame) => frame.url === frameUrl)
    },
    { tabId: discovered.data.tabId, frameUrl: otherSite.href },
  )
  const framedRequest = randomUUID()
  const framed = transport.begin({ ...PAGE_DISCOVERY, request: framedRequest }, () => true)
  const framedScope = await framed.call({ phase: 'discover', scope: 'selected' }, signal)

  assert.deepEqual(framedScope, { state: 'answered', data: discovered.data })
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
  await popup.getByRole('button', { name: 'Desconectar', exact: true }).click()
  await status.filter({ hasText: /^Skyberga desconectada$/u }).waitFor()
  assert.equal(await popup.getByRole('switch').isChecked(), false)
  assert.equal(await linked(popup), false)
  await popup.reload()
  await status.filter({ hasText: /^Skyberga desconectada$/u }).waitFor()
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
