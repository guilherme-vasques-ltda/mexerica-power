// Mexerica: what a person does with the team in the installed app: its menu, a skill, a connector, the second step.
import { openSettings } from './app-areas-steps.ts'
import { Authenticator } from './mfa-fixture.ts'
import { openConnectors } from './ui.ts'
import { until } from './wikis-app-open.ts'

import type { AreaContext } from './app-areas-steps.ts'
import type { Json } from './run-pi-common.ts'

/** The team pi-installed-server.ts makes. */
const TEAM = 'Loja Piloto'

export async function teamMenuArea({ app, step }: AreaContext) {
  const { page } = app
  const open = page.getByRole('banner').getByRole('button', { name: TEAM }).first()

  await step('Press the name of the team: its menu opens', async () => {
    await open.click()
    await page.getByRole('menuitem', { name: /^Team settings/u }).waitFor()
  })
  await step('Switch team: the teams are listed', async () => {
    await page.getByRole('menuitem', { name: 'Switch team' }).click()
    await page.getByRole('menuitem', { name: 'Create or join team' }).waitFor()
    await page.getByRole('menuitem', { name: new RegExp(TEAM, 'u') }).waitFor()
  })
  await step('Team settings opens from it', async () => {
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await open.click()
    await page.getByRole('menuitem', { name: /^Team settings/u }).click()
    await page.getByRole('button', { name: 'Back to app', exact: true }).click()
  })
}

export async function skillLineArea({ app, step }: AreaContext) {
  const { page } = app
  const row = page.getByRole('main').getByRole('row').filter({ hasText: 'e2e-receipt' })

  await step('Look for the skills in Settings and open them', async () => {
    await openSettings(app)
    await page.getByRole('searchbox', { name: 'Search settings' }).fill('Skills')
    await page
      .getByRole('button', { name: /^Skills/u })
      .first()
      .click()
    await row.waitFor()
  })
  await step('Press a skill anywhere on its line: it opens', async () => {
    await row.getByText('How to write a receipt file').click()
    await page.getByText('SKILL-SAYS-TANGERINE').first().waitFor()
  })
  await step('Go back to the app', () =>
    page.getByRole('button', { name: 'Back to app', exact: true }).click(),
  )
}

export async function connectorArea({ app, server, step }: AreaContext) {
  const { page } = app
  const form = page.getByRole('dialog', { name: 'New MCP server' })
  const saved = page.getByRole('dialog', { name: 'MCP server saved' })

  await step('Open the Catalog and ask for a connector of my own', async () => {
    const catalog = await openConnectors(page)

    await catalog.getByRole('button', { name: /^Open Custom MCP server(?: ·|$)/u }).click()
    await form.waitFor()
  })
  await step('Give it a name with a space: the app says what is wrong with the name', async () => {
    await form.getByRole('textbox').first().fill('Meu estoque')
    await form.getByRole('textbox').nth(1).fill(server.orders.url)
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await page
      .getByText(/^Name: start with/u)
      .first()
      .waitFor()
  })
  await step('Correct the name and save: it answers', async () => {
    await form.getByRole('textbox').first().fill('estoque')
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await saved
      .getByText(/^Connected/u)
      .first()
      .waitFor()
  })
  await step('It is in the list, beside the other one at that address', async () => {
    await saved.getByRole('button', { name: 'Done', exact: true }).click()
    await page.getByText('2 connections').first().waitFor()
  })
}

export async function twoStepArea({ app, server, step }: AreaContext) {
  const { page } = app
  const turn = page.getByRole('switch', { name: 'Two-step verification' })
  const code = page.locator('input[placeholder="000000"]')

  await step('Open Settings, Security and turn on the second step', async () => {
    await openSettings(app)
    await page.getByRole('radio', { name: 'Complete', exact: true }).click()
    await page.getByRole('button', { name: 'Privacy and security', exact: true }).click()
    await page
      .getByRole('button', { name: /^Security/u })
      .first()
      .click()
    await turn.click()
    await page.getByRole('img', { name: 'QR code for your authenticator app' }).waitFor()
  })
  await step('Type the code of the authenticator app: it is on', async () => {
    const key = await page.locator('p.select-all').innerText()

    const phone = new Authenticator(key.replaceAll(/\s/gu, ''))

    await code.fill(await phone.code())
    await page.getByText('Two-factor authentication is on').first().waitFor()
    const kept = async () => ((await server.as('GET', '/auth/mfa')).body as Json).enabled === true

    await until('the server to keep it on', kept, 10_000)
  })
  await step('Press Add a passkey: the app waits for the browser, or says why not', async () => {
    await page.getByRole('button', { name: 'I saved them', exact: true }).click()
    await page.getByRole('button', { name: 'Add a passkey', exact: true }).click()
    await page
      .getByText(/Waiting for the browser|Could not add the passkey/u)
      .first()
      .waitFor({ timeout: 10_000 })
  })
}
