// Accepts a condition only when the server can check it, before anything starts.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { findConnection } from './checks'

import type { BergaUntil, StoredRepeat } from './types'
import type { AgentConversation } from '@/lib/agent/db'

export const untilRequestDeps = { findConnection }

type Asked = { botId: string; until?: BergaUntil }

/** One entry per step, in order; undefined for a step that does not repeat. */
export async function openRepeats(
  steps: Asked[],
  bots: Map<string, AgentConversation>,
): Promise<(StoredRepeat | undefined)[]> {
  const opened: (StoredRepeat | undefined)[] = []

  for (const { botId, until } of steps) {
    const bot = bots.get(botId)

    if (!until || !bot) {
      opened.push(undefined)
      continue
    }
    if (!config.mexericaBergaUntil)
      throw new AppError(
        409,
        'berga_until_unavailable',
        'Repeating a step until its checks pass is off on this server. Nothing was started.',
      )
    const installationId = await untilRequestDeps.findConnection(bot, until)

    if (!installationId)
      throw new AppError(
        409,
        'berga_until_unreadable',
        `The server could not read the checks of ${until.pullRequest} with a GitHub connection of the Bot ${bot.title}. Nothing was started.`,
      )
    opened.push({ installationId, phase: 'working', attempts: [] })
  }

  return opened
}
