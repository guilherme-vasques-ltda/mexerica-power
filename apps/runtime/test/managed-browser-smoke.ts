// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Bundle with Bun, then run with Node as the final image's regular user.
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createCliBrowser } from '../../desktop/electron/main/local-runtime/cli-browser.ts'
import {
  Cdp,
  findBrowser,
  launchChromium,
} from '../../desktop/electron/main/local-runtime/cli-chromium.ts'
import { browserEgress } from '../../desktop/electron/main/mexerica/managed-browser-egress.ts'
import { probeManagedBrowser } from '../../desktop/electron/main/mexerica/managed-browser-probe.ts'

assert.equal(process.env.DISPLAY, undefined)
assert.equal(process.env.WAYLAND_DISPLAY, undefined)
assert.notEqual(process.getuid?.(), 0)
const executable = findBrowser()

assert.ok(executable, 'Chromium is present in the image')
const egress = await browserEgress()
const home = mkdtempSync(join(tmpdir(), 'mexerica-browser-smoke-'))
const browser = launchChromium(executable, home, egress.flags, { sandboxRequired: true })
const cdp = new Cdp(browser)
void browser.exited.then(() => cdp.end())

async function fixture() {
  const { browserContextId } = await cdp.send<{ browserContextId: string }>(
    'Target.createBrowserContext',
  )
  const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  })
  const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
    targetId,
    flatten: true,
  })
  const url = 'http://fixture.invalid/'
  const html = Buffer.from(
    '<!doctype html><title>Synthetic fixture</title><p>Agent browser ready</p>',
  ).toString('base64')

  await cdp.send('Page.enable', {}, sessionId)
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: url }] }, sessionId)
  const page = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('The synthetic page did not load')), 5_000)

    cdp.listeners.add((method, params, id) => {
      if (id !== sessionId) return
      if (method === 'Fetch.requestPaused')
        void cdp
          .send(
            'Fetch.fulfillRequest',
            {
              requestId: params.requestId,
              responseCode: 200,
              responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
              body: html,
            },
            sessionId,
          )
          .catch(reject)
      if (method === 'Page.loadEventFired') {
        clearTimeout(timeout)
        resolve()
      }
    })
  })

  await cdp.send('Page.navigate', { url }, sessionId)
  await page

  return async (expression: string) => {
    const { result } = await cdp.send<{ result: { value: string | null } }>(
      'Runtime.evaluate',
      {
        expression,
        returnByValue: true,
      },
      sessionId,
    )

    return result.value
  }
}

try {
  assert.equal(
    await probeManagedBrowser(executable, egress.flags),
    true,
    'Chromium reports PID namespaces and seccomp',
  )
  const firstPage = await fixture()
  const secondPage = await fixture()

  assert.equal(await firstPage('document.body.innerText'), 'Agent browser ready')
  await firstPage('localStorage.setItem("fixture", "one")')
  assert.equal(await firstPage('localStorage.getItem("fixture")'), 'one')
  assert.equal(await secondPage('localStorage.getItem("fixture")'), null)

  const run = createCliBrowser(() => browser, '', null, true)
  const open = (session: string) =>
    run({ action: 'open', url: 'http://127.0.0.1', team: 'team', session })
  const tabs = await Promise.all([open('first'), open('second')])

  assert.ok(tabs.every((result) => !result.isError))
  const ownedTab = (result: (typeof tabs)[number]) => {
    const item = result.content[0]

    assert.equal(item?.type, 'text')
    return (JSON.parse(item.text) as { tab: number }).tab
  }
  const first = ownedTab(tabs[0]!)
  const second = ownedTab(tabs[1]!)
  const read = (session: string, tab: number, script: string) =>
    run({ action: 'eval', team: 'team', session, tab, script })

  assert.equal((await read('second', first, '1')).isError, true)
  assert.equal((await read('first', second, '1')).isError, true)
  const proxyAddress = egress.flags.find((flag) => flag.startsWith('--proxy-server='))

  assert.ok(proxyAddress)
  const proxy = new URL(proxyAddress.slice('--proxy-server='.length))
  const status = await new Promise<number | undefined>((resolve, reject) => {
    get({ hostname: proxy.hostname, port: proxy.port, path: 'http://127.0.0.1/' }, (response) => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })

  assert.equal(status, 403)
  const { targetInfos } = await cdp.send<{ targetInfos: { url: string }[] }>('Target.getTargets')

  assert.ok(targetInfos.length >= 2)
  assert.equal(
    (await run({ action: 'show', team: 'team', session: 'first', tab: first })).isError,
    true,
  )
  console.log(
    'PASS: sandboxed Chromium, synthetic page, isolated storage and tabs, local destination denied, no screen.',
  )
} finally {
  browser.stop?.()
  await browser.exited
  egress.close()
  rmSync(home, { force: true, recursive: true })
}
