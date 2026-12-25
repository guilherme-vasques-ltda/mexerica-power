import { randomUUID } from 'node:crypto'

import { createBot } from '@/lib/agent/bots'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'

import { inheritConnectionPolicies } from './connection-policy-store'
import { reservedObserver } from './reserved-bots/caller'

import type { NewBot } from '@/lib/agent/bots'

/** A Bot an agent makes starts with that agent's connection choices. */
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

/**
 * "+" on Bots, for whoever calls: a person's Bot gets the default selection, an agent's the one of
 * the conversation its credential was made for. When that is not this person's in this team it is
 * empty, not left out: some connectors read a missing selection as the whole team's.
 */
export async function createBotForCaller(
  c: Parameters<typeof reservedObserver>[0],
  teamId: string,
  bot: NewBot,
) {
  const userId = c.get('userId')
  const caller = reservedObserver(c)

  if (caller === null) return createBot(userId, teamId, true, bot)
  const source = caller ? await credentialSourceOf(caller) : null
  const maker = source?.userId === userId && source.teamId === teamId ? source : null

  return createBotFromMaker(maker, userId, teamId, false, {
    ...bot,
    credentialAccess: maker ? (maker.credentialAccess ?? null) : noConversationCredentials(userId),
  })
}
