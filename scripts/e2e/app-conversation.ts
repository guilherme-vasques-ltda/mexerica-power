// Mexerica: what a person does inside a conversation besides writing: commands, files, an answer that
// failed, an account to connect and a password.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { AGENT } from './app-names.ts'
import { must } from './binding-access-scenarios.ts'
import { dispatched } from './mexerica-ai-steps.ts'
import { drop, post, type } from './pi-installed-app.ts'
import { artifacts } from './processes.ts'
import { openBots, openRow } from './ui.ts'
import { until } from './wikis-app-open.ts'

import type { AreaContext } from './app-areas-steps.ts'
import type { Step } from './mexerica-ai-steps.ts'
import type { Page } from 'playwright-core'

const typed = `fictional-${randomUUID()}`
const PHOTO = resolve(import.meta.dirname, '../../apps/ios/tests/fixtures/media/wide.png')

const ask = (args: Record<string, unknown>): Step => ({
  tool: 'mcp__nuphos_tools__request_user_decision',
  args: { label: 'Ask', body: 'Preciso disso para continuar.', ...args },
})

/** What the simulated AI does about what is said below. */
export const CONVERSATION_ANSWERS: Record<string, Step[]> = {
  'Veja meu e-mail': [
    ask({
      category: 'integration',
      question: 'Conecte o seu Gmail.',
      credentials: [{ provider: 'personal', id: 'gmail' }],
    }),
    post('Pedi o seu Gmail.'),
    { text: 'ok' },
  ],
  'Entre no painel da loja': [
    ask({
      category: 'credential',
      question: 'Qual é a senha do painel?',
      secretName: 'SENHA_DO_PAINEL',
    }),
    post('Pedi a senha.'),
    { text: 'ok' },
  ],
  'A Agenda não abre': [
    dispatched('mexerica_report_problem', {
      kind: 'bug',
      title: 'A Agenda não abre',
      description: 'Ao clicar em Agenda, nada acontece. Eu esperava ver a Agenda.',
      source: 'dev',
    }),
    post('Confira o cartão abaixo.'),
    { text: 'ok' },
  ],
  'Veja a foto': [post('Recebi a foto.'), { text: 'ok' }],
  'Leia o recibo': [
    dispatched('channel_read', {
      label: 'Read the file',
      channelId: '{{channelId ([0-9a-f-]+)}}',
      // Of the latest message that has files.
      before: '{{#[^]*getFiles[^0-9]+([0-9]+)}}',
      limit: 1,
    }),
    post('Recebi o recibo.'),
    { text: 'ok' },
  ],
  'Some as vendas': [{ status: 400 }],
}

const said = (page: Page, text: string) => page.getByText(text, { exact: true }).first()
const answered = (page: Page, text: string) => said(page, text).waitFor({ timeout: 120_000 })

async function openAgent(page: Page) {
  await openBots(page)
  await openRow(page, AGENT)
  await page.getByRole('textbox', { name: 'Message' }).waitFor()
}

/** Everything the simulated AI was sent so far. */
function sentToTheAi() {
  const log = join(artifacts, 'mexerica-ai.jsonl')

  return existsSync(log) ? readFileSync(log, 'utf8') : ''
}

export async function commandsArea({ app, step }: AreaContext) {
  const { page } = app
  const notice = page.locator('[role="dialog"][data-type], [role="alertdialog"][data-type]')

  await step('Open the conversation', () => openAgent(page))
  await step('Type /compact and send it: the app compacts, the Agent gets no message', async () => {
    const before = sentToTheAi().length

    await type(page, '/compact')
    await notice
      .filter({ hasText: /compact|started a new session/iu })
      .first()
      .waitFor()
    await page.waitForTimeout(3_000)
    must(!sentToTheAi().slice(before).includes('/compact'), 'the Agent not to get /compact as text')
    must((await said(page, '/compact').count()) === 0, '/compact not to be a message')
  })
  await step('Tell the Mexerica team about a problem with /dev: the card opens', async () => {
    await type(page, '/dev A Agenda não abre')
    await page
      .getByRole('button', { name: 'Send report', exact: true })
      .waitFor({ timeout: 120_000 })
  })
}

export async function attachmentsArea({ app, step }: AreaContext) {
  const { page } = app
  const receipt = join(artifacts, 'recibo.txt')
  const photo = page.getByRole('main').getByRole('img', { name: 'wide.png' }).last()

  writeFileSync(receipt, 'Recibo 42')
  await step('Open the conversation', () => openAgent(page))
  await step('Attach a photo and send it: it is drawn in the conversation', async () => {
    await drop(page, PHOTO)
    await type(page, 'Veja a foto')
    await answered(page, 'Recebi a foto.')
    const width = () => photo.evaluate((one) => (one as HTMLImageElement).naturalWidth)

    await until('the photo to be drawn', async () => (await width()) > 0, 20_000)
  })
  await step('Attach a file and send it: the Agent gets it', async () => {
    await drop(page, receipt)
    await type(page, 'Leia o recibo')
    await answered(page, 'Recebi o recibo.')
    must(sentToTheAi().includes('recibo.txt'), 'the Agent to be told of recibo.txt')
  })
}

export async function failedAnswerArea({ app, step }: AreaContext) {
  const { page } = app
  const main = page.getByRole('main')
  const retry = main.getByRole('button', { name: 'Retry', exact: true }).last()
  const asked = main.getByText('Some as vendas', { exact: true })

  await step('The AI fails to answer: the conversation says why, in plain words', async () => {
    await openAgent(page)
    await type(page, 'Some as vendas')
    await retry.waitFor({ timeout: 120_000 })
    must(!(await main.innerText()).includes('Request failed'), 'plain words, not "Request failed"')
  })
  await step('Press Retry: the Agent is asked again', async () => {
    const before = await asked.count()

    await retry.click()
    await until('the Agent to be asked again', async () => (await asked.count()) > before)
  })
}

export async function connectAccountArea({ app, step }: AreaContext) {
  const { page } = app

  await step('The Agent needs an account: the conversation has the button to connect', async () => {
    await openAgent(page)
    await type(page, 'Veja meu e-mail')
    await answered(page, 'Pedi o seu Gmail.')
    await page
      .getByRole('main')
      .locator('[data-decision-question="Conecte o seu Gmail."]')
      .getByRole('button', { name: 'Connect', exact: true })
      .waitFor()
  })
}

export async function passwordArea({ app, step }: AreaContext) {
  const { page } = app
  const card = page.getByRole('main').locator('[data-decision-question*="senha do painel"]')
  const field = card.locator('input[type="password"]')

  await step('The Agent needs a password: its card opens', async () => {
    await openAgent(page)
    await type(page, 'Entre no painel da loja')
    await card.getByRole('button', { name: 'Turn on the Vault' }).waitFor({ timeout: 120_000 })
  })
  await step('Turn on the Vault from the card and come back: there is a hidden field', async () => {
    await card.getByRole('button', { name: 'Turn on the Vault' }).click()
    const add = page.getByRole('button', { name: 'Add this computer', exact: true })

    await add.click()
    await add.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Back to app', exact: true }).click()
    await openAgent(page)
    await field.waitFor()
  })
  await step('Type it and save: it is kept, and never in the conversation', async () => {
    await field.fill(typed)
    await card.getByRole('button', { name: 'Save to the Vault', exact: true }).click()
    await card.waitFor({ state: 'hidden' })
    const kept = () => page.evaluate(async () => JSON.stringify(await window.api.vaultItems()))

    must((await kept()).includes('SENHA_DO_PAINEL'), 'the Vault to keep it')
    must(!sentToTheAi().includes(typed), 'the password not to reach the AI')
    must((await page.getByText(typed).count()) === 0, 'the password not to be on screen')
  })
}
