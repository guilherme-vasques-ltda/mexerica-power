// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The packaged app on the disposable Mac, opened as a person opens it and driven from here.
/* global window -- inside page.evaluate */
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium } from 'playwright-core'

import { openPanel } from '../packaged-mac-app.ts'
import { until } from '../processes.ts'

/** The app on the Mac, on a profile of its own, dialling this computer through the tunnel. */
export async function openRemote({ mac, path, stack, cdpPort }) {
  const root = mac.run('cd "$(mktemp -d /tmp/mexerica-smoke-XXXXXX)" && pwd -P').trim()
  const env = {
    NUPHOS_E2E: '1',
    ...(process.env.MEXERICA_SKYBERGA_TIMING === '1' && { MEXERICA_SKYBERGA_TIMING: '1' }),
    MEXERICA_SMOKE_HOME: root,
    NUPHOS_API_URL: stack.apiUrl,
    NUPHOS_CLI_CONFIG: `${root}/cli.yaml`,
    ELECTRON_ENABLE_LOGGING: '1',
  }

  mac.run(
    [
      `mkdir -p ${root}/home ${root}/app-data/Mexerica ${root}/session-data`,
      [
        `open -n -a '${path}' --stdout /tmp/app.log --stderr /tmp/app-errors.log`,
        ...Object.entries(env).map(([name, value]) => `--env '${name}=${value}'`),
        `--args --remote-debugging-address=127.0.0.1 --remote-debugging-port=${String(cdpPort)}`,
        `--user-data-dir=${root}/app-data/Mexerica`,
      ].join(' '),
    ].join(' && '),
  )
  const cdp = `http://127.0.0.1:${String(cdpPort)}`

  await until('the app', async () => (await fetch(`${cdp}/json/version`)).ok, 90_000)
  const browser = await chromium.connectOverCDP(cdp)
  let page

  await until('the app window', async () => {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app://./index.html'))

    return page
  })
  page.setDefaultTimeout(45_000)

  return { page, cdp, browser }
}

export async function appDevice(stack) {
  let device

  await until('the server to see the Mac', async () => {
    const response = await fetch(`${stack.apiUrl}/agent/devices`, {
      headers: { authorization: `Bearer ${stack.token}` },
    })
    const { devices } = await response.json()

    device = devices.find(
      ({ deviceId, online }) => online && !stack.agentDeviceIds().includes(deviceId),
    )?.deviceId

    return device
  })

  return device
}

export const stateOf = (page) =>
  page.evaluate(async () => {
    const snapshot = await window.mexericaSkyberga.session.getSnapshot()

    return snapshot?.state ?? 'missing'
  })
export const isOpen = async (page) => !['missing', 'stopped'].includes(await stateOf(page))

export async function openBar({ page, cdp }) {
  await page.evaluate(() => window.mexericaSkyberga.settings.update({ enabled: true }))
  await until(
    'Skyberga to open',
    async () => {
      if (await isOpen(page)) return true
      await page.locator('[data-skyberga-entry]').click({ timeout: 10_000 })
      await sleep(1200)

      return isOpen(page)
    },
    90_000,
  )
  const panel = await openPanel(cdp)

  await until('Act mode', async () => {
    await expand(panel)
    await panel.evaluate(`(() => {
      const button = document.querySelector('[data-mode=act]')
      if (button && button.getAttribute('aria-checked') !== 'true') button.click()
    })()`)
    await sleep(400)

    return page.evaluate(
      async () => (await window.mexericaSkyberga.session.getSnapshot())?.mode === 'act',
    )
  })

  return panel
}

/** The bar folds and shrinks by itself: the pointer wakes it and Show more opens it. */
async function expand(panel) {
  await panel.evaluate(`(() => {
    const bar = document.querySelector('[data-skyberga-bar]')
    bar?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
    bar?.querySelector('button[aria-expanded=false]')?.click()
  })()`)
  await sleep(300)
}

export async function type(panel, text) {
  await until('the bar to take a request', async () => {
    await expand(panel)

    return panel.evaluate(`Boolean(document.querySelector('input[type=text]'))`)
  })
  await panel.evaluate(`(() => {
    const input = document.querySelector('input[type=text]')
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await sleep(100)
  await panel.evaluate(
    `document.querySelector('input[type=text]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`,
  )
}
