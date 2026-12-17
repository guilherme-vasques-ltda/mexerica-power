import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export type BotDispatchSessionDoc = {
  _id: string
  teamId: string
  ownerId: string
  botId: string
  resourceKey: string
  sessionId: string
  createdAt: Date
  updatedAt: Date
}

// Literal collection name so MEP-183 registry.test.ts tracks it.
export const botDispatchSessions = (): Collection<BotDispatchSessionDoc> =>
  db().collection<BotDispatchSessionDoc>('mexerica_bot_dispatch_sessions')

export async function setupBotDispatchSessionIndexes(): Promise<void> {
  await botDispatchSessions().createIndex({ teamId: 1 }, { name: 'bot_dispatch_sessions_team' })
  await botDispatchSessions().createIndex({ ownerId: 1 }, { name: 'bot_dispatch_sessions_owner' })
}

export function buildSessionReservationKey(
  teamId: string,
  botId: string,
  resourceKey: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify(['mexerica-bot-dispatch-session', teamId, botId, resourceKey]))
    .digest('hex')
}

export async function reserveBotResourceSession(input: {
  teamId: string
  ownerId: string
  botId: string
  resourceKey: string
  candidateSessionId: string
}): Promise<string> {
  const _id = buildSessionReservationKey(input.teamId, input.botId, input.resourceKey)
  const now = new Date()
  const doc = await botDispatchSessions().findOneAndUpdate(
    { _id },
    {
      $setOnInsert: {
        _id,
        teamId: input.teamId,
        ownerId: input.ownerId,
        botId: input.botId,
        resourceKey: input.resourceKey,
        sessionId: input.candidateSessionId,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  return doc?.sessionId ?? input.candidateSessionId
}

export async function replaceArchivedBotResourceSession(input: {
  teamId: string
  botId: string
  resourceKey: string
  previousSessionId: string
  nextSessionId: string
}): Promise<string> {
  const _id = buildSessionReservationKey(input.teamId, input.botId, input.resourceKey)
  const updated = await botDispatchSessions().findOneAndUpdate(
    { _id, sessionId: input.previousSessionId },
    { $set: { sessionId: input.nextSessionId, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (updated) return updated.sessionId
  const current = await botDispatchSessions().findOne({ _id }, { projection: { sessionId: 1 } })

  return current?.sessionId ?? input.nextSessionId
}
