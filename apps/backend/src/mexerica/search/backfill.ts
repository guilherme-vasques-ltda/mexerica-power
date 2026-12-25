// Original clean-room implementation for Mexerica (MEP-898).
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'
import { isBerga } from '@/mexerica/berga/marker'
import { isSkybergaChat } from '@/mexerica/skyberga/chat-marker'

import { indexMessageBatch } from './indexer'
import { attachmentTexts, messageSearchIndex, searchBackfillState } from './store'

import type { IndexerDeps } from './indexer'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ObjectId } from 'mongodb'

export const BACKFILL_STATE_ID = 'messages-v1'
export const BACKFILL_BATCH_SIZE = 200
const BACKFILL_BATCH_DELAY_MS = 50
const BACKFILL_LEASE_MS = 60_000

export type BackfillDeps = IndexerDeps & {
  messagesCollection?: () => ReturnType<typeof agentMessages>
  backfillStateCollection?: () => ReturnType<typeof searchBackfillState>
  sleep?: (ms: number) => Promise<void>
  leaseOwner?: string
}

let activeStop = false
let activePromise: Promise<void> | null = null

export async function isSearchBackfillPending(deps?: BackfillDeps): Promise<boolean> {
  try {
    const state = await (deps?.backfillStateCollection ?? searchBackfillState)().findOne(
      { _id: BACKFILL_STATE_ID },
      { projection: { completedAt: 1 } },
    )

    return !state?.completedAt
  } catch {
    return false
  }
}

async function acquireLease(
  stateCol: ReturnType<typeof searchBackfillState>,
  leaseOwner: string,
  now: Date,
) {
  const leaseUntil = new Date(now.getTime() + BACKFILL_LEASE_MS)
  const existing = await stateCol.findOne({ _id: BACKFILL_STATE_ID })

  if (existing?.completedAt) return null
  if (
    existing?.leaseUntil &&
    existing.leaseUntil > now &&
    existing.leaseOwner &&
    existing.leaseOwner !== leaseOwner
  ) {
    return null
  }

  await stateCol.updateOne(
    { _id: BACKFILL_STATE_ID },
    {
      $set: { leaseOwner, leaseUntil, updatedAt: now },
      $setOnInsert: { _id: BACKFILL_STATE_ID },
    },
    { upsert: true },
  )

  return (await stateCol.findOne({ _id: BACKFILL_STATE_ID })) ?? null
}

function groupMessagesBySession(messages: readonly AgentMessage[]) {
  const groups = new Map<
    string,
    { sessionId: string; ownerUserId: string; messages: AgentMessage[] }
  >()

  for (const message of messages) {
    const key = `${message.userId}:${message.sessionId}`
    let group = groups.get(key)

    if (!group) {
      group = { sessionId: message.sessionId, ownerUserId: message.userId, messages: [] }
      groups.set(key, group)
    }
    group.messages.push(message)
  }

  return [...groups.values()]
}

export async function runMessageSearchBackfillBatch(
  deps: BackfillDeps & { lastMessageObjectId?: ObjectId; leaseOwner: string },
): Promise<{ processed: number; lastMessageObjectId?: ObjectId; completed: boolean }> {
  const now = new Date()
  const msgCol = (deps.messagesCollection ?? agentMessages)()
  const convCol = (deps.conversationsCollection ?? agentConversations)()
  const stateCol = (deps.backfillStateCollection ?? searchBackfillState)()
  const filter = deps.lastMessageObjectId ? { _id: { $gt: deps.lastMessageObjectId } } : {}
  const batch = await msgCol.find(filter).sort({ _id: 1 }).limit(BACKFILL_BATCH_SIZE).toArray()

  if (batch.length === 0) {
    await stateCol.updateOne(
      { _id: BACKFILL_STATE_ID },
      { $set: { completedAt: now, updatedAt: now }, $unset: { leaseUntil: '', leaseOwner: '' } },
      { upsert: true },
    )

    return { processed: 0, lastMessageObjectId: deps.lastMessageObjectId, completed: true }
  }

  const groups = groupMessagesBySession(batch)
  const sessionIds = [...new Set(groups.map((g) => g.sessionId))]
  const conversations = await convCol
    .find(
      { sessionId: { $in: sessionIds } },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          teamId: 1,
          external: 1,
          metadata: 1,
          skybergaChat: 1,
        },
      },
    )
    .toArray()
  const convByKey = new Map(conversations.map((conv) => [`${conv.userId}:${conv.sessionId}`, conv]))

  for (const group of groups) {
    const conv = convByKey.get(`${group.ownerUserId}:${group.sessionId}`)

    if (!conv?.teamId || conv.external || isBerga(conv) || isSkybergaChat(conv)) continue
    const triggerId = (conv.metadata as { trigger?: { id?: string } } | undefined)?.trigger?.id

    if (triggerId) continue
    await indexMessageBatch(
      {
        teamId: conv.teamId,
        sessionId: group.sessionId,
        ownerUserId: group.ownerUserId,
        messages: group.messages,
      },
      {
        conversationsCollection: deps.conversationsCollection ?? agentConversations,
        messageSearchIndexCollection: deps.messageSearchIndexCollection ?? messageSearchIndex,
        attachmentTextsCollection: deps.attachmentTextsCollection ?? attachmentTexts,
      },
    )
  }

  const nextWatermark = batch[batch.length - 1]?._id
  const completed = batch.length < BACKFILL_BATCH_SIZE

  await stateCol.updateOne(
    { _id: BACKFILL_STATE_ID },
    {
      $set: {
        ...(nextWatermark ? { lastMessageObjectId: nextWatermark } : {}),
        ...(completed
          ? { completedAt: now }
          : {
              leaseOwner: deps.leaseOwner,
              leaseUntil: new Date(now.getTime() + BACKFILL_LEASE_MS),
            }),
        updatedAt: now,
      },
      ...(completed ? { $unset: { leaseOwner: '', leaseUntil: '' } } : {}),
    },
    { upsert: true },
  )

  return {
    processed: batch.length,
    lastMessageObjectId: nextWatermark,
    completed,
  }
}

export async function runMessageSearchBackfill(
  deps?: BackfillDeps,
  shouldStop: () => boolean = () => activeStop,
): Promise<void> {
  const leaseOwner = deps?.leaseOwner ?? randomUUID()
  const stateCol = (deps?.backfillStateCollection ?? searchBackfillState)()
  const sleepFn =
    deps?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const initialState = await acquireLease(stateCol, leaseOwner, new Date())

  if (!initialState) return

  let watermark = initialState.lastMessageObjectId
  let totalProcessed = 0

  while (!shouldStop()) {
    const result = await runMessageSearchBackfillBatch({
      ...deps,
      lastMessageObjectId: watermark,
      leaseOwner,
    })

    totalProcessed += result.processed
    watermark = result.lastMessageObjectId
    if (result.completed) {
      logEvent('info', 'mexerica.search.backfill_completed', { totalProcessed })
      break
    }
    await sleepFn(BACKFILL_BATCH_DELAY_MS)
  }
}

export function startMessageSearchBackfill(): void {
  if (activePromise) return
  activeStop = false
  activePromise = runMessageSearchBackfill()
    .catch((error: unknown) => {
      logError('mexerica.search.backfill_failed', error)
    })
    .finally(() => {
      activePromise = null
    })
}

export async function stopMessageSearchBackfill(): Promise<void> {
  activeStop = true
  if (activePromise) await activePromise
}
