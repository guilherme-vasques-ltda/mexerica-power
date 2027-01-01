// A gate in front of the page, such as a company sign-in, that starts to answer every call with its
// own address while the page is open: what is sent then waits in the browser and goes once.
import assert from 'node:assert/strict'

import { until } from './processes.ts'

import type { Page } from 'playwright-core'

const closeGate = (page: Page) =>
  page.route('**/api/**', (route) =>
    route.fulfill({ status: 302, headers: { location: 'https://gate.outside.test/login' } }),
  )

/** The sign-out reaches the server as soon as it can, with nobody touching the page. */
export async function openGate(page: Page) {
  await page.unroute('**/api/**')
  await until('no cookie left', async () => (await page.context().cookies()).length === 0)
}

/** Leaves the gate closed again: the sign-out that comes next must hold all the same. */
export async function gateEnds(page: Page, photo: (name: string) => Promise<unknown>) {
  const question = 'Quais pedidos da padaria saem no portão?'
  const strip = page.getByRole('region', { name: 'Na fila deste aparelho' })
  const shown = page.locator('.workspace-desk').getByText(question).filter({ visible: true })
  const sent: string[] = []

  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/agent/chat'))
      sent.push(request.postData() ?? '')
  })
  await closeGate(page)
  await page.getByRole('textbox', { name: 'Mensagem' }).first().click()
  await page.keyboard.type(question)
  await page.keyboard.press('Enter')
  await strip.getByText(question).waitFor()
  await strip.getByText('Mensagem não enviada').waitFor()
  await photo('gate')
  sent.length = 0
  // Open only once the page is leaving: noticing it by itself, the page would take the button away.
  const opened = page.waitForEvent('framenavigated').then(() => page.unroute('**/api/**'))

  await page.getByRole('button', { name: 'Entrar de novo' }).click()
  await opened
  await until('the kept message to go', async () => sent.some((body) => body.includes(question)))
  await strip.waitFor({ state: 'detached' })
  await shown.first().waitFor()
  await page.waitForTimeout(1500)
  assert.equal(await shown.count(), 1, 'the kept message shows once')
  assert.equal(sent.filter((body) => body.includes(question)).length, 1, 'and went once')
  await closeGate(page)
}
