import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright-core'
import { createServer } from 'vite'

import { LOCALES } from '../../src/i18n/languages.ts'

const server = await createServer({ configFile: 'vite.skyberga-preview.config.mjs' })
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/local/bin/chromium',
})
const page = await browser.newPage({
  viewport: { width: 560, height: 650 },
  reducedMotion: 'reduce',
})
const base = server.resolvedUrls.local[0]
const out = process.argv[2]

if (out) mkdirSync(out, { recursive: true })
try {
  for (const { code } of LOCALES) {
    await page.goto(`${base}chrome.html?view=popup&lang=${code}`)
    const popup = page.locator('#skyberga-page-permission')

    await popup.waitFor({ state: 'visible' })
    assert.equal(await popup.getAttribute('dir'), code === 'ur' ? 'rtl' : 'ltr')
    assert.equal(await popup.getByRole('radio').count(), 2)
    await page.goto(`${base}chrome.html?lang=${code}`)
    const setup = page.getByRole('dialog')

    await setup.waitFor({ state: 'visible' })
    assert.equal(await setup.getByRole('radio').count(), 2)
    const directions = await setup
      .locator('[dir]')
      .evaluateAll((parts) => parts.map((part) => part.getAttribute('dir')))

    assert.ok(
      directions.length && directions.every((dir) => dir === (code === 'ur' ? 'rtl' : 'ltr')),
    )
  }

  await page.goto(`${base}chrome.html?view=popup&lang=pt-BR`)
  const toggle = page.getByRole('switch')

  await toggle.waitFor({ state: 'visible' })
  if (out) await page.screenshot({ path: join(out, 'popup-implementado.png') })
  assert.equal(await toggle.isChecked(), true)
  await toggle.click()
  assert.equal(await page.getByRole('switch').isChecked(), false)

  for (const theme of ['light', 'dark']) {
    await page.goto(`${base}chrome.html?lang=pt-BR&theme=${theme}&notice`)
    const setup = page.getByRole('dialog')
    const notice = page.locator('[data-toast-kind="approval-default"]')
    const proceed = setup.getByRole('button', { name: 'Continuar no Chrome' })

    await page.getByRole('button', { name: 'Mostrar aviso' }).click()
    await notice.waitFor({ state: 'visible' })
    await page.getByRole('button', { name: 'Abrir consentimento' }).click()
    await setup.waitFor({ state: 'visible' })
    await notice.waitFor({ state: 'attached' })
    assert.equal(await notice.isVisible(), false)
    await page.evaluate(() => document.fonts.ready)
    if (out)
      await setup.screenshot({
        path: join(out, `primeira-vez-${theme}.png`),
        animations: 'disabled',
      })
    await setup.getByRole('radio', { name: 'Todos os sites' }).click()
    await proceed.click({ trial: true })
    await proceed.click()
    assert.equal(await page.locator('body').getAttribute('data-scope'), 'all')
    await notice.waitFor({ state: 'visible' })
  }
  await page.goto(`${base}chrome.html?view=frame&lang=pt-BR`)
  const frame = page.getByRole('status')

  await frame.waitFor({ state: 'visible' })
  assert.match(await frame.innerText(), /parou sem clicar.*outro site/)
  if (out) await page.screenshot({ path: join(out, 'parou-quadro-outro-site.png') })
  await page.goto(`${base}chrome.html?view=keys`)
  await page.getByText('New', { exact: true }).waitFor()
  await page.reload()
  await page.getByText('Reused', { exact: true }).waitFor()
  const bannerPath = fileURLToPath(
    new URL('../../chrome-extension/control-banner.ts', import.meta.url),
  )
  const proofs = await page.evaluate(async (path) => {
    const { ControlBanner } = await import(`/@fs${path}`)
    const marker = '0123456789abcdefghij0123456789ab'
    const banner = new ControlBanner()
    let stopped = 0

    banner.mount(() => stopped++)
    const root = document.documentElement
    const host = root.lastElementChild
    const started = banner.prove(marker)

    document.body.append(document.createElement('p'))
    const unchanged = banner.proved(marker)
    const reused = banner.proved(marker)
    const retry = banner.prove(marker)

    host.remove()
    root.append(host)
    const reattached = banner.proved(marker)
    const afterStop = banner.prove(marker)

    banner.mount(() => stopped++)
    const restarted = banner.prove(marker)

    root.remove()
    document.append(root)
    const replacedRoot = banner.proved(marker)

    banner.release()
    return {
      started,
      unchanged,
      reused,
      retry,
      reattached,
      afterStop,
      restarted,
      replacedRoot,
      stopped,
    }
  }, bannerPath)
  assert.deepEqual(proofs, {
    started: true,
    unchanged: true,
    reused: false,
    retry: true,
    reattached: false,
    afterStop: false,
    restarted: true,
    replacedRoot: false,
    stopped: 2,
  })
  const targetPath = fileURLToPath(
    new URL('../../chrome-extension/mexerica/page-target.ts', import.meta.url),
  )
  const coverage = await page.evaluate(async (path) => {
    const { readPageTarget } = await import(`/@fs${path}`)
    const own = document.createElement('div')
    const foreign = document.createElement('div')
    const localRoot = own.attachShadow({ mode: 'closed' })
    const unknown = foreign.attachShadow({ mode: 'closed' })
    const dom = {
      openOrClosedShadowRoot: (node) =>
        node === own ? localRoot : node === foreign ? unknown : null,
    }
    const read = () => readPageTarget(document, (node) => node === own, dom)

    document.body.replaceChildren(own, document.createElement('button'))
    const withOwn = read()?.cut

    document.body.append(foreign)
    const withForeign = read()?.cut
    const secret = document.createElement('input')

    secret.type = 'password'
    unknown.append(secret)

    return { withOwn, withForeign, blocked: read() === null }
  }, targetPath)
  assert.deepEqual(coverage, { withOwn: false, withForeign: true, blocked: true })
  console.log(
    `${LOCALES.length} idiomas conferidos nas duas telas; escolha, desligamento e marca da página: ok`,
  )
} finally {
  await browser.close()
  await server.close()
}
