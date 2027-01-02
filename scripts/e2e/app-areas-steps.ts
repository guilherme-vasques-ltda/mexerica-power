// Mexerica: what app-areas.ts does in each area, by the names a person reads on screen.
import {
  attachmentsArea,
  commandsArea,
  connectAccountArea,
  CONVERSATION_ANSWERS,
  failedAnswerArea,
  passwordArea,
} from './app-conversation.ts'
import { AGENT } from './app-names.ts'
import { screensArea, settingsPagesArea } from './app-screens.ts'
import { skillsArea } from './app-skills.ts'
import { connectorArea, skillLineArea, teamMenuArea, twoStepArea } from './app-team.ts'
import { must } from './binding-access-scenarios.ts'
import { post, type } from './pi-installed-app.ts'
import { signInCode } from './processes.ts'
import { newTask, openBots, openRow } from './ui.ts'
import { until } from './wikis-app-open.ts'

import type { startServer } from './pi-installed-server.ts'
import type { Open } from './wikis-app-open.ts'
import type { Page } from 'playwright-core'

export type AreaContext = {
  /** The open app; `reopen` replaces it. */
  app: Open
  server: Awaited<ReturnType<typeof startServer>>
  /** Closes the app and opens it again, signed in as it was left. */
  reopen: () => Promise<void>
  /** One thing a person does, photographed once it is done. */
  step: (what: string, action: () => Promise<unknown>) => Promise<void>
}
type Area = { id: string; run: (context: AreaContext) => Promise<unknown> }

/** What the simulated AI answers to what is said below. */
export const ANSWERS = {
  ...CONVERSATION_ANSWERS,
  'Qual o prazo de troca?': [post('O prazo é de 30 dias.'), { text: 'ok' }],
  'Conte o estoque': [{ text: 'Estoque contado: 12 caixas.' }],
}

const said = (page: Page, text: string) => page.getByText(text, { exact: true }).first()

export async function openSettings({ page, email }: Open) {
  await page.getByRole('button', { name: email, exact: true }).click()
  await page.getByRole('menuitem', { name: /^Settings/ }).click()
}

async function signInArea({ app, step }: AreaContext) {
  const { page, email } = app
  const field = page.locator('input[type=email]')

  await step('Open the app and read it in English', async () => {
    await field.waitFor()
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
    await page.reload()
    await field.waitFor()
  })
  await step('Type an address with a mistake: the app refuses it in plain words', async () => {
    await field.fill('e2e..typo@example.com')
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByText("That email address doesn't look right.").first().waitFor()
  })
  const before = signInCode(email)

  await step('Type the right address and ask for the code', async () => {
    await field.fill(email)
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByText('Enter the 6-digit code').waitFor()
  })
  const accept = page.getByRole('button', { name: 'Accept and continue' })
  const home = page.getByRole('tab', { name: /^Conversations/ })

  await step('Type the code', async () => {
    const code = await until('the new code', async () => {
      const now = signInCode(email)

      return now === before ? undefined : now
    })

    await page.locator('input[placeholder="000000"]').fill(code)
    await accept.or(home).first().waitFor({ timeout: 90_000 })
  })
  await step('Accept the documents and land in the team', async () => {
    if (await accept.isVisible()) {
      for (const box of await page.getByRole('checkbox').all()) await box.check()
      await accept.click()
    }
    await home.waitFor({ timeout: 90_000 })
  })
}

/** The start screen of a new account, which the list beside it decides. */
async function startScreenArea({ app, step }: AreaContext) {
  const { page } = app
  const welcome = page.getByRole('main').getByRole('button', { name: 'Chat with Berga' })

  await step('Open the Inbox from the start screen', async () => {
    await welcome.waitFor()
    await page.getByRole('button', { name: 'Inbox', exact: true }).click()
    await welcome.waitFor({ state: 'hidden' })
  })
  await step('Go back: the same start screen is there', async () => {
    await page.getByRole('button', { name: 'Back', exact: true }).first().click()
    await welcome.waitFor({ timeout: 10_000 })
  })
}

async function newAgentArea({ app, server, step }: AreaContext) {
  const { page } = app
  const form = page.getByRole('dialog', { name: 'New Agent' })

  await step('Open Conversations and press New Agent', async () => {
    await openBots(page)
    await page.getByRole('button', { name: 'New Agent', exact: true }).first().click()
  })
  await step('Choose to create from scratch and give it a name', async () => {
    await page.getByRole('button', { name: /^Create from scratch/ }).click()
    await form.getByRole('textbox', { name: 'Agent name' }).fill(AGENT)
  })
  await step('Press Create: its conversation opens', async () => {
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await form.waitFor({ state: 'hidden' })
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
    await page.locator('[data-sidebar-row]').filter({ hasText: AGENT }).first().waitFor()
  })
  const list = `/agent/conversations?teamId=${server.stack.teamId}&bots=true`

  must((await server.as('GET', list)).text.includes(AGENT), 'the server to keep the new Agent')
}

async function chatArea(context: AreaContext) {
  const { app, step } = context
  const { page } = app

  await step('Open the Agent from the list', async () => {
    await openBots(page)
    await openRow(page, AGENT)
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
  })
  await step('Send a message and read the answer', async () => {
    await type(page, 'Qual o prazo de troca?')
    await said(page, 'O prazo é de 30 dias.').waitFor({ timeout: 120_000 })
  })
  // An error stays until it is dismissed, so the check after the step finds it beside the message box.
  await step('Copy the link with the clipboard blocked: the notice leaves Send clear', async () => {
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('blocked'))
    })
    await page
      .locator('[data-sidebar-row]')
      .filter({ hasText: AGENT })
      .first()
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Copy link', exact: true }).click()
    await page.getByText('Could not copy link').first().waitFor()
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
  })
  await step('Close the app and open it again: the answer is still there', async () => {
    await context.reopen()
    await openBots(context.app.page)
    await openRow(context.app.page, AGENT)
    await said(context.app.page, 'O prazo é de 30 dias.').waitFor()
  })
}

async function jobsArea({ app, step }: AreaContext) {
  const { page } = app

  await step('Open Jobs and press New job', () => newTask(page))
  await step('Say what to do and read the answer', async () => {
    await type(page, 'Conte o estoque')
    await said(page, 'Estoque contado: 12 caixas.').waitFor({ timeout: 120_000 })
  })
  await step('The job is in the list', () =>
    page.locator('[data-sidebar-row]').filter({ hasText: 'Conte o estoque' }).first().waitFor(),
  )
}

const isDark = (page: Page) =>
  page.evaluate(() => !document.documentElement.classList.contains('light'))

async function settingsArea(context: AreaContext) {
  const { step } = context

  await step('Open the profile menu, Settings, Appearance', async () => {
    const { page } = context.app

    await openSettings(context.app)
    await page.getByRole('button', { name: 'Appearance', exact: true }).click()
    await page.getByRole('heading', { name: 'Appearance' }).waitFor()
  })
  await step('Choose the dark theme: the window changes at once', async () => {
    await context.app.page.getByRole('button', { name: 'Dark', exact: true }).click()
    await until('the window to turn dark', () => isDark(context.app.page), 10_000)
  })
  await step('Close the app and open it again: the theme was kept', async () => {
    await context.reopen()
    await context.app.page.getByRole('tab', { name: /^Conversations/ }).waitFor()
    await until('the window to open dark', () => isDark(context.app.page), 10_000)
  })
}

/** In the order a new person meets them: the conversation is with the Agent made before it. */
export const AREAS: Area[] = [
  { id: 'sign-in', run: signInArea },
  { id: 'start-screen', run: startScreenArea },
  { id: 'new-agent', run: newAgentArea },
  { id: 'chat', run: chatArea },
  { id: 'commands', run: commandsArea },
  { id: 'attachments', run: attachmentsArea },
  { id: 'failed-answer', run: failedAnswerArea },
  { id: 'connect-account', run: connectAccountArea },
  { id: 'password', run: passwordArea },
  { id: 'jobs', run: jobsArea },
  { id: 'team-menu', run: teamMenuArea },
  { id: 'skill-line', run: skillLineArea },
  { id: 'connector', run: connectorArea },
  { id: 'settings', run: settingsArea },
  { id: 'screens', run: screensArea },
  { id: 'settings-pages', run: settingsPagesArea },
  { id: 'skills', run: skillsArea },
  // Last: the account asks for a second step from here on.
  { id: 'two-step', run: twoStepArea },
]
