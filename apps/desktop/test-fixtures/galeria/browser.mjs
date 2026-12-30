// Copyright Guilherme Vasques Ltda. See NOTICE.
import assert from 'node:assert/strict'

import { chromium } from 'playwright-core'

import { galleryUrl, parseAddress } from './address.ts'

const origin = 'http://127.0.0.1:52477'
const [mode, output, search = '?scenario=approval-error&theme=dark&width=720'] =
  process.argv.slice(2)

if (mode && (mode !== '--capture' || !output?.endsWith('.png'))) {
  throw new Error(
    'Uso: node test-fixtures/galeria/browser.mjs [--capture ARQUIVO.png "?scenario=…&theme=…&width=…"]',
  )
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--no-sandbox'],
})

try {
  const context = await browser.newContext({
    viewport: { width: 1040, height: 620 },
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const errors = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())

    if (url.origin === origin) return route.continue()

    errors.push(`Solicitação externa: ${url.origin}`)

    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  const preview = page.locator('[data-gallery-preview]')

  async function open(scenario, width = 360, theme = 'dark') {
    await page.goto(origin + galleryUrl({ scenario, width, theme }))
    await preview.waitFor()
    assert.equal((await preview.boundingBox())?.width, width)
    assert.equal(
      await page.locator('html').evaluate((html) => html.classList.contains('light')),
      theme === 'light',
    )
  }

  if (mode === '--capture') {
    const { scenario, width, theme } = parseAddress(search)

    await open(scenario, width, theme)
    await page.evaluate(() => document.fonts.ready.then(() => document.fonts.status))
    assert.deepEqual(errors, [])
    await page.screenshot({ path: output, animations: 'disabled' })
    console.log(origin + galleryUrl({ scenario, width, theme }))
    console.log(output)
  } else {
    await open('approval-error')
    await preview.getByRole('alert').waitFor()
    await preview.getByRole('button', { name: 'Aprovar uma vez' }).click()
    await preview.getByText('Aprovação simulada.').waitFor()
    await page.getByRole('button', { name: 'Reiniciar cenário' }).click()
    await preview.getByRole('alert').waitFor()
    await page.getByRole('button', { name: 'Copiar endereço' }).click()
    await page.getByText('Endereço copiado.').waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), page.url())

    await page.getByLabel('Largura', { exact: true }).click()
    await page.getByRole('option', { name: '720 px' }).click()
    await page.waitForURL('**/*width=720')
    await preview.waitFor()
    assert.equal((await preview.boundingBox())?.width, 720)

    await open('approval-waiting', 720, 'light')
    await preview.getByRole('button', { name: 'Negar', exact: true }).click()
    await preview.getByText('Recusa simulada.').waitFor()

    await open('approval-expired', 360, 'light')
    assert.equal(await preview.getByRole('button', { name: 'Aprovar uma vez' }).count(), 0)
    await preview.getByRole('button', { name: 'Pedir de novo' }).click()
    await preview.getByRole('status').waitFor()

    await open('queue-waiting')
    await preview.getByRole('button', { name: 'Mover para cima' }).click()
    assert.match(await preview.innerText(), /Separe os produtos[\s\S]*Confira se a planilha/)
    await preview.getByRole('button', { name: 'Retomar' }).first().click()

    await open('queue-offline', 720, 'light')
    await preview.getByRole('button', { name: 'Aguardar até 24 horas' }).click()
    await preview
      .getByRole('status')
      .getByText(/Computador da Loja/)
      .waitFor()

    await open('queue-error')
    await preview.getByText(/O computador perdeu a conexão/).waitFor()
    await preview.getByRole('button', { name: 'Tentar de novo', exact: true }).click()
    assert.equal(await preview.getByText(/O computador perdeu a conexão/).count(), 0)

    await open('queue-expired', 720)
    await preview.getByRole('button', { name: 'Preparar rascunho de reenvio' }).click()
    await preview.getByText('Rascunho preparado', { exact: true }).waitFor()

    assert.deepEqual(errors, [])
    console.log('Sete cenários, dois temas, duas larguras, endereço e ações da prévia verificados.')
  }
} finally {
  await browser.close()
}
