// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Archive page reads the archive afresh each time it opens (#4604), and lists
// what Tasks would have: a Bot's work stays with the Bot (#4605).
import { randomUUID } from 'node:crypto'

import { rest } from './leave-helpers.ts'
import { artifacts } from './processes.ts'
import { openFromSearch, openJobs } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

const FIRST = 'E2E Task archived first'
const LATER = 'E2E Task archived on another device'
const MINE = 'E2E my archived Task'
const BOTS = "E2E the Bot's archived Task"

/** A Task imported and archived through the API, as another device does: this window hears nothing. */
export async function archivedTask(stack: Stack, title: string, parentSessionId?: string) {
  const api = rest(stack, stack.token)
  const sessionId = randomUUID()

  // A conversation is stored only with its runtime (#4614): seed it as an imported local session.
  await api('PUT', `/agent/conversations/${sessionId}/transcript`, {
    teamId: stack.teamId,
    title,
    agentRuntime: 'claude-code',
    import: true,
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: title }] }],
  })
  if (parentSessionId)
    await api('PUT', `/agent/conversations/${sessionId}/parent`, {
      teamId: stack.teamId,
      parentSessionId,
    })
  await api('PATCH', `/agent/conversations/${sessionId}/archive`, {
    teamId: stack.teamId,
    archived: true,
  })

  return sessionId
}

async function openArchived(page: Page, title: string) {
  await openFromSearch(page, 'Archive')
  const archive = page
    .getByRole('main')
    .filter({ has: page.getByRole('button', { name: 'Unarchive', exact: true }) })

  await archive.getByText(title, { exact: true }).waitFor({ timeout: 15_000 })

  return archive
}

export const archivePopoverScenarios: Scenario[] = [
  {
    name: 'Archived lists a Task archived elsewhere the next time it opens',
    run: async (page, stack) => {
      await archivedTask(stack, FIRST)
      await page.reload()
      // Captures for the PR are in the light theme.
      await page.evaluate(() => document.documentElement.classList.replace('dark', 'light'))
      await openArchived(page, FIRST)
      await openJobs(page)
      // The window stays open; the archive changes behind it.
      await archivedTask(stack, LATER)
      const archive = await openArchived(page, LATER)

      await archive.getByText(FIRST, { exact: true }).waitFor()
      await page.screenshot({ path: `${artifacts}/archived-page-reopened.png` })
      await openJobs(page)
    },
  },
  {
    name: 'Archived leaves out the Tasks a Bot dispatched on the Archive page',
    run: async (page, stack) => {
      const bot = await rest(stack, stack.token)<{ sessionId: string }>('POST', '/agent/bots', {
        teamId: stack.teamId,
        title: 'Archive Bot',
        avatar: '07-ada',
        agentRuntime: 'claude-code',
      })

      await archivedTask(stack, BOTS, bot.sessionId)
      await archivedTask(stack, MINE)
      await page.evaluate(() => document.documentElement.classList.replace('dark', 'light'))
      const archive = await openArchived(page, MINE)

      // Both came in the same page of the archive, so the Bot's Task is left out, not late.
      if ((await archive.getByText(BOTS, { exact: true }).count()) > 0)
        throw new Error("the Archived page lists the Bot's Task")
      await page.screenshot({ path: `${artifacts}/archived-page-bot-work.png` })
      await openJobs(page)
    },
  },
]
