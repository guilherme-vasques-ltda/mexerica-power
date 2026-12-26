// A Bot's owner rewrites its instructions in Edit Bot's Advanced page, saved with the rest.
import { inDatabase } from '../database.ts'
import { artifacts, until } from '../processes.ts'
import { closeEditBot, openEditBot, setBotDetails } from '../ui.ts'

import type { Stack } from '../stack.ts'
import type { Scenario } from '../ui.ts'
import type { Page } from 'playwright-core'

const NAME = 'Instructions Bot'
const LONG = Array.from(
  { length: 30 },
  (_, i) => `${String(i + 1)}. Check the release notes.`,
).join('\n')

const details = (page: Page) => page.getByRole('complementary', { name: 'Bot details' })
const field = (page: Page) =>
  page
    .getByRole('tabpanel', { name: 'Instructions' })
    .getByPlaceholder('Tell this Bot how to work…', { exact: true })

const stored = (stack: Stack, sessionId: string) =>
  inDatabase(
    stack.mongoUri,
    `const bot = await db.collection('agent_conversations').findOne({ sessionId: process.argv[2] })
    console.log(JSON.stringify(bot?.instructions ?? null))`,
    sessionId,
  )

async function shoot(page: Page, name: string) {
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.classList.add('light')
  })
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${artifacts}/bot-instructions-${name}-light.png` })
}

async function openChat(page: Page, name: string) {
  await page.getByRole('tab', { name: /^Bots/ }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: name }).first().click()
  await page.locator(`[aria-placeholder="Message ${name}"]`).waitFor()
}

async function openAdvanced(page: Page) {
  await openEditBot(page, 'Instructions')
  await field(page).waitFor()
}

async function api(stack: Stack, path: string, body: object, method = 'POST', token = stack.token) {
  const response = await fetch(`${stack.apiUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ teamId: stack.teamId, ...body }),
  })

  if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`)

  return (await response.json()) as { sessionId: string; id: string }
}

const scenario: Scenario = {
  name: "a Bot's owner rewrites its instructions in Edit Bot, saved with the rest",
  // The over-long save is refused on purpose, to show where the reason goes.
  expected:
    /"method":"PATCH","path":"\/agent\/conversations\/[0-9a-f-]+\/instructions","status":400,"error_code":"invalid_request"/,
  run: async (page, stack) => {
    const bot = await api(stack, '/agent/bots', { title: NAME, avatar: '07-ada' })

    await openChat(page, NAME)
    await setBotDetails(page, true)
    // Bot details no longer carries the instructions: they live in Edit Bot.
    if ((await details(page).getByText('Bot instructions').count()) > 0)
      throw new Error('Bot details still shows the instructions')
    await openAdvanced(page)
    await (await openEditBot(page, 'Automations')).getByText('No automations yet').waitFor()
    await openAdvanced(page)
    await shoot(page, 'empty')

    // Saving: the dialog closes and the instructions are stored as typed.
    await field(page).fill(LONG)
    await shoot(page, 'editing')
    const save = page.getByRole('button', { name: 'Save', exact: true })

    await save.click()
    await save.waitFor({ state: 'hidden' })
    await until(
      'the instructions to be stored',
      async () => stored(stack, bot.sessionId) === JSON.stringify(LONG),
    )
    await closeEditBot(page)
    await page.reload()
    await openChat(page, NAME)
    await openAdvanced(page)
    if ((await field(page).inputValue()) !== LONG) throw new Error('Edit Bot lost the Markdown')

    // Refused: the dialog stays open with the text, and the reason shows in a toast.
    await field(page).fill('x'.repeat(8001))
    await save.click()
    const toasts = page.getByRole('region', { name: 'Notifications' })
    const reason = toasts.getByText('Instructions must be at most 8000 characters')

    await reason.waitFor()
    if ((await field(page).inputValue()).length !== 8001)
      throw new Error('A refused save lost the text')
    await shoot(page, 'save-failed')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await save.waitFor({ state: 'hidden' })
    await closeEditBot(page)
    // An error toast stays until dismissed, and would cover what the next scenario clicks.
    for (const dismiss of await toasts.getByLabel('Dismiss', { exact: true }).all())
      await dismiss.click()
    await reason.waitFor({ state: 'detached' })
    if (stored(stack, bot.sessionId) !== JSON.stringify(LONG))
      throw new Error('A refused save changed the instructions')

    // Out of the lists the scenarios after this one read.
    await setBotDetails(page, false)
    await api(stack, `/agent/conversations/${bot.sessionId}/archive`, { archived: true }, 'PATCH')
    await openChat(page, 'E2E Bot')
  },
}

export default scenario
