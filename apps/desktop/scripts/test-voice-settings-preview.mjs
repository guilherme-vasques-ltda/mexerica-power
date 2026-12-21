import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

import { chromium } from 'playwright-core'

const evidence = process.env.VOICE_EVIDENCE_DIR

if (evidence) await mkdir(evidence, { recursive: true })
const base = 'http://127.0.0.1:52392/'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })

try {
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 630 } })
    const errors = []
    const external = []

    page.setDefaultTimeout(25000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue()
      external.push(new URL(route.request().url()).origin)
      return route.abort()
    })

    const open = (settings = 'voice', audio = 'connect') =>
      page.goto(`${base}?settings=${settings}&audio=${audio}&catalog=1&theme=${theme}`)
    const shot = (name) => evidence && page.screenshot({ path: `${evidence}/${name}-${theme}.png` })
    const card = page.getByRole('button', { name: /^Voz dos Bots/ })
    const back = page.getByRole('button', { name: 'Voltar para Voz', exact: true })
    const app = page.getByRole('button', { name: 'Voltar para o app', exact: true })
    const readTab = page.getByRole('tab', { name: 'Leitura e ditado' })
    const audioTab = page.getByRole('tab', { name: 'Ferramentas de áudio' })
    const connect = page.getByRole('button', { name: 'Conectar ElevenLabs', exact: true })
    const dialog = page.getByRole('dialog', { name: 'Conectar ElevenLabs' })
    const botHeading = page.getByRole('heading', { name: 'Ajustes dos Bots', exact: true })
    const scroll = () => page.locator('main .header-edge').evaluate((node) => node.scrollTop)

    await open()
    await card.scrollIntoViewIfNeeded()
    const top = await scroll()

    assert.ok(top > 0, 'origin really scrolled')
    await card.click()
    await botHeading.waitFor()
    assert.equal(await back.evaluate((node) => document.activeElement === node), true)
    await shot('voltar-para-voz')
    await back.press('Enter')
    await card.waitFor()
    assert.equal(await readTab.getAttribute('aria-selected'), 'true')
    assert.ok(Math.abs((await scroll()) - top) <= 1, 'return restores the pixel offset')
    assert.equal(await card.evaluate((node) => document.activeElement === node), true)
    await shot('cartao-restaurado')
    await card.press('Enter')
    await botHeading.waitFor()
    await page.evaluate(() => window.switchFixtureVoiceUser())
    await back.waitFor({ state: 'hidden' })
    await app.click()
    await page.getByText('Aplicativo', { exact: true }).waitFor()

    await open('bots')
    await botHeading.waitFor()
    assert.equal(await back.count(), 0)

    await open()
    await audioTab.click()
    await connect.waitFor()
    await shot('conectar-elevenlabs')
    await connect.press('Enter')
    const keyField = dialog.locator(
      'input[type="password"][aria-label="Chave de acesso de ElevenLabs"]',
    )

    await keyField.waitFor()
    assert.equal(await keyField.inputValue(), '')
    assert.equal(await dialog.getByText('OpenAI', { exact: true }).count(), 0)
    await shot('formulario-elevenlabs')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await audioTab.getAttribute('aria-selected'), 'true')
    assert.equal(await connect.evaluate((node) => document.activeElement === node), true)

    await connect.click()
    await keyField.fill('fixture-elevenlabs')
    await dialog.getByRole('button', { name: 'Salvar' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await connect.waitFor({ state: 'hidden' })
    const toggle = page.getByRole('switch', { name: 'Usar ElevenLabs com os Bots' })

    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    assert.ok(await toggle.isEnabled())
    assert.equal(await audioTab.getAttribute('aria-selected'), 'true')

    await open('voice', 'unavailable')
    await audioTab.click()
    await page.getByText('Indisponível', { exact: true }).waitFor()
    assert.equal(await connect.count(), 0)

    await open()
    const dictation = page.getByRole('combobox', { name: 'Conexão', exact: true }).nth(1)
    const fixed = page.getByText('GPT-Transcribe', { exact: true })

    await dictation.click()
    await page.getByRole('option', { name: 'Ditado padrão', exact: true }).click()
    await dictation.click()
    await page.getByRole('option', { name: 'OpenAI', exact: true }).click()
    await page.reload()
    await fixed.waitFor()
    assert.match(await dictation.innerText(), /OpenAI/)
    assert.equal(await page.getByRole('combobox', { name: 'Modelo', exact: true }).count(), 0)
    await shot('modelo-do-ditado')

    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    console.log(`${theme}: retorno, teclado, conta, entrada direta e conexão passaram`)
    await page.close()
  }
} finally {
  await browser.close()
}
