import { agentLog } from './agent-log.ts'
import { BOT_SETUP_INSTRUCTIONS } from './fixture-settings.mjs'
import { rest } from './leave-helpers.ts'
import { until } from './processes.ts'
import { send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

export async function completeFixtureBotSetup(page: Page, stack: Stack, marker: string) {
  const owner = rest(stack, stack.token)
  const list = () =>
    owner<{ conversations: { sessionId: string; title?: string; botOnboarding?: string }[] }>(
      'GET',
      `/agent/conversations?teamId=${stack.teamId}&bots=true&search=E2E%20Bot`,
    )
  const bot = (await list()).conversations.find((row) => row.title === 'E2E Bot')

  if (!bot) throw new Error('The Bot to finish setting up is missing')
  await owner('PATCH', `/agent/conversations/${bot.sessionId}/instructions`, {
    teamId: stack.teamId,
    instructions: BOT_SETUP_INSTRUCTIONS,
  })
  const from = agentLog(stack).length

  await send(
    page,
    `I confirmed the saved instructions. E2E_ONBOARDING_COMPLETE E2E_DELIVERY:${marker}`,
  )
  await until('the Bot setup turn to finish', async () =>
    agentLog(stack)
      .slice(from)
      .some((entry) => entry.event === 'finish' && entry.marker === `E2E_DELIVERY:${marker}`),
  )
  const completion = agentLog(stack)
    .slice(from)
    .find((entry) => entry.event === 'onboarding-complete')

  if (!completion || completion.isError)
    throw new Error(
      `The fixture could not finish Bot setup: ${completion?.detail ?? 'no tool call'}`,
    )
  await until(
    'Bot setup to be stored as complete',
    async () =>
      (await list()).conversations.find((row) => row.sessionId === bot.sessionId)?.botOnboarding ===
      'completed',
  )
}
