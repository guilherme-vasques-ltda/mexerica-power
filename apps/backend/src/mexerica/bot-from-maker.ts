import { randomUUID } from 'node:crypto'

import { createBot } from '@/lib/agent/bots'

import { inheritConnectionPolicies } from './connection-policy-store'

import type { NewBot } from '@/lib/agent/bots'

/** A Bot an agent makes with create_bot starts with that agent's connection choices. */
export async function createBotFromMaker(
  maker: { sessionId: string } | null | undefined,
  userId: string,
  teamId: string,
  bypass: boolean,
  bot: NewBot,
) {
  const sessionId = randomUUID()

  if (maker) await inheritConnectionPolicies(teamId, maker.sessionId, sessionId, userId)

  return createBot(userId, teamId, bypass, bot, sessionId)
}
