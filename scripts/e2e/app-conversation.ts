// Mexerica: what a person does inside a conversation besides writing: commands, files, a yes and a password.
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
import type { Page } from 'playwright-core'

const typed = `fictional-${randomUUID()}`
const PHOTO = resolve(import.meta.dirname, '../../apps/ios/tests/fixtures/media/wide.png')

/** What the simulated AI does about what is said below. */
export const CONVERSATION_ANSWERS = {
  'Confira a balança': [
    { tool: 'bash', args: { command: 'echo BALANCA-CONFERIDA' } },
    post('A balança está certa.'),
    { text: 'ok' },
  ],
  'Entre no painel da loja': [
    {
      tool: 'mcp__nuphos_tools__request_user_decision',
      args: {
        label: 'Ask for the password',
        category: 'credential',
        question: 'Qual é a senha do painel?',
        body: 'Preciso dela para entrar.',
        secretName: 'SENHA_DO_PAINEL',
      },
    },
    { text: 'ok' },
  ],
  'A Agenda não abre': [
    dispatched('mexerica_report_problem', {
      kind: 'bug',
      title: 'A Agenda não abre',
      description: 'Ao clicar em Agenda, nada acontece. Eu esperava ver a Agenda.',
      source: 'dev',
    }),
    { text: 'ok' },
  ],
  'Veja a foto': [post('Recebi a foto.'), { text: 'ok' }],
  'Leia o recibo': [post('Recebi o recibo.'), { text: 'ok' }],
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

  writeFileSync(receipt, 'Recibo 42')
  await step('Open the conversation', () => openAgent(page))
  await step('Attach a photo and send it: it is drawn in the conversation', async () => {
    await drop(page, PHOTO)
    await type(page, 'Veja a foto')
    await answered(page, 'Recebi a foto.')
    await until('the photo to be drawn', () =>
      page
        .getByRole('main')
        .locator('img')
        .evaluateAll((all) =>
          all.some((one) => (one as HTMLImageElement).naturalWidth > 500 && one.clientWidth > 60),
        ),
    )
  })
  await step('Attach a file and send it: the Agent gets it', async () => {
    await drop(page, receipt)
    await type(page, 'Leia o recibo')
    await answered(page, 'Recebi o recibo.')
    must(/recibo\.txt/u.test(sentToTheAi()), 'the Agent to be told of recibo.txt')
  })
}

export async function approvalArea({ app, step }: AreaContext) {
  const { page } = app
  const approve = page
    .getByRole('main')
    .locator('[data-decision-card]')
    .getByRole('button', { name: 'Approve once', exact: true })

  await step('Ask for something that needs a yes: the button is in the conversation', async () => {
    await openAgent(page)
    await type(page, 'Confira a balança')
    await approve.waitFor({ timeout: 120_000 })
  })
  await step('Approve: the Agent goes on', async () => {
    // The card ignores a click in its first second.
    await page.waitForTimeout(1_200)
    await approve.click()
    await answered(page, 'A balança está certa.')
  })
}

export async function passwordArea({ app, step }: AreaContext) {
  const { page } = app
  const field = page.getByRole('main').locator('input[type="password"]')

  await step('The Agent needs a password: a hidden field opens for it', async () => {
    await openAgent(page)
    await type(page, 'Entre no painel da loja')
    await field.waitFor({ timeout: 120_000 })
  })
  await step('Type it and send: it is kept, and never in the conversation', async () => {
    await field.fill(typed)
    await page.getByRole('button', { name: 'Send securely', exact: true }).click()
    await field.waitFor({ state: 'hidden' })
    must(!sentToTheAi().includes(typed), 'the password not to reach the AI')
    must((await page.getByText(typed).count()) === 0, 'the password not to be on screen')
  })
}
