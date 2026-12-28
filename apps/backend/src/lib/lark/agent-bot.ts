import { randomUUID } from 'node:crypto'

import {
  larkAgentThreads,
  larkChatMappings,
  larkProcessedEvents,
  larkUserMappings,
} from './agent-bot-store'

import type {
  LarkAgentThread,
  LarkChatMapping,
  LarkProcessedEvent,
  LarkUserMapping,
} from './agent-bot-store'

export {
  larkAgentThreads,
  larkChatMappings,
  larkProcessedEvents,
  larkUserMappings,
  setupLarkAgentIndexes,
} from './agent-bot-store'
export type {
  LarkAgentThread,
  LarkChatMapping,
  LarkProcessedEvent,
  LarkUserMapping,
} from './agent-bot-store'
export { consumeLarkPairCode, createLarkPairCode, normalizeLarkPairCode } from './agent-bot-pairing'

// ─── Chat mappings ───────────────────────────────────────────────────────────
// Any mapping for this chat regardless of enabled state — lets the receive path
// tell "never linked" (auto-link it) apart from "admin disabled it" (stay quiet).
export async function getLarkChatMappingAny(
  appId: string,
  chatId: string,
): Promise<LarkChatMapping | null> {
  return await larkChatMappings().findOne({ appId, chatId })
}

export async function listLarkChatMappings(teamId: string): Promise<LarkChatMapping[]> {
  return await larkChatMappings().find({ teamId }).sort({ updatedAt: -1 }).toArray()
}

export async function upsertLarkChatMapping(data: {
  appId: string
  chatId: string
  teamId: string
  createdBy: string
  name?: string
  enabled?: boolean
}): Promise<LarkChatMapping> {
  const now = new Date()
  const mapping = await larkChatMappings().findOneAndUpdate(
    { appId: data.appId, chatId: data.chatId },
    {
      $setOnInsert: { createdAt: now, createdBy: data.createdBy },
      $set: {
        teamId: data.teamId,
        enabled: data.enabled ?? true,
        updatedAt: now,
        ...(data.name ? { name: data.name } : {}),
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!mapping) throw new Error('Failed to upsert Lark chat mapping')

  return mapping
}

export async function deleteLarkChatMapping(
  appId: string,
  chatId: string,
  teamId: string,
): Promise<boolean> {
  const result = await larkChatMappings().deleteOne({ appId, chatId, teamId })

  return result.deletedCount > 0
}

// ─── User mappings ───────────────────────────────────────────────────────────
export async function getLarkUserMapping(
  appId: string,
  teamId: string,
  larkOpenId: string,
): Promise<LarkUserMapping | null> {
  return await larkUserMappings().findOne({ appId, teamId, larkOpenId, enabled: true })
}

export async function listLarkUserMappings(teamId: string): Promise<LarkUserMapping[]> {
  return await larkUserMappings().find({ teamId }).sort({ updatedAt: -1 }).toArray()
}

export async function upsertLarkUserMapping(data: {
  appId: string
  larkOpenId: string
  teamId: string
  nuphosUserId: string
  createdBy: string
}): Promise<LarkUserMapping> {
  const now = new Date()
  const mapping = await larkUserMappings().findOneAndUpdate(
    { appId: data.appId, teamId: data.teamId, larkOpenId: data.larkOpenId },
    {
      $setOnInsert: { createdAt: now, createdBy: data.createdBy },
      $set: { nuphosUserId: data.nuphosUserId, enabled: true, updatedAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!mapping) throw new Error('Failed to upsert Lark user mapping')

  return mapping
}

export async function deleteLarkUserMapping(
  appId: string,
  teamId: string,
  larkOpenId: string,
): Promise<boolean> {
  const result = await larkUserMappings().deleteOne({ appId, teamId, larkOpenId })

  return result.deletedCount > 0
}

// ─── Event idempotency ───────────────────────────────────────────────────────
export async function claimLarkEvent(data: {
  eventId: string
  appId?: string
  chatId?: string
  threadId?: string
}): Promise<boolean> {
  const now = new Date()
  const processingExpiresAt = new Date(now.getTime() + 5 * 60_000)

  try {
    await larkProcessedEvents().insertOne({
      eventId: data.eventId,
      appId: data.appId,
      chatId: data.chatId,
      threadId: data.threadId,
      status: 'processing',
      processingExpiresAt,
      createdAt: now,
      updatedAt: now,
    })

    return true
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err
    const result = await larkProcessedEvents().findOneAndUpdate(
      { eventId: data.eventId, status: 'processing', processingExpiresAt: { $lt: now } },
      {
        $set: {
          appId: data.appId,
          chatId: data.chatId,
          threadId: data.threadId,
          status: 'processing',
          processingExpiresAt,
          updatedAt: now,
        },
        $unset: { error: '' },
      },
      { returnDocument: 'after' },
    )

    return result !== null
  }
}

export async function markLarkEvent(
  eventId: string,
  status: LarkProcessedEvent['status'],
  error?: string,
): Promise<void> {
  await larkProcessedEvents().updateOne(
    { eventId },
    {
      $set: { status, ...(error ? { error: error.slice(0, 1000) } : {}), updatedAt: new Date() },
      $unset: { processingExpiresAt: '', ...(error ? {} : { error: '' }) },
    },
  )
}

// ─── Agent threads ───────────────────────────────────────────────────────────
export async function getOrCreateLarkAgentThread(data: {
  appId: string
  chatId: string
  threadId: string
  teamId: string
  agentUserId: string
  createdByLarkOpenId: string
  lastLarkEventId: string
}): Promise<{ thread: LarkAgentThread; isNew: boolean }> {
  const now = new Date()
  const sessionId = randomUUID()
  const thread = await larkAgentThreads().findOneAndUpdate(
    { appId: data.appId, chatId: data.chatId, threadId: data.threadId },
    {
      $setOnInsert: {
        sessionId,
        teamId: data.teamId,
        agentUserId: data.agentUserId,
        createdByLarkOpenId: data.createdByLarkOpenId,
        createdAt: now,
      },
      $set: { lastLarkEventId: data.lastLarkEventId, lastActiveAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!thread) throw new Error('Failed to create Lark agent thread')

  return { thread, isNew: thread.sessionId === sessionId }
}

// Wipes all Lark bridge records for a team on disconnect so a later reinstall
// (or a different tenant binding) never reuses stale threads/mappings that still
// carry the old teamId/agentUserId.
export async function deleteLarkTeamBridgeState(teamId: string): Promise<void> {
  await Promise.all([
    larkChatMappings().deleteMany({ teamId }),
    larkUserMappings().deleteMany({ teamId }),
    larkAgentThreads().deleteMany({ teamId }),
  ])
}
