// Moves a conversation's messages out of the transcript and back into it (MEP-1551).
import { agentMessages } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { deleteIndexedMessages } from '@/mexerica/search/forget-texts'
import { indexMessageBatch } from '@/mexerica/search/indexer'

import { rewoundMessages } from './store'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession, Filter } from 'mongodb'
import type { Rewindable } from './rules'
import type { AsideState } from './store'

const BATCH = 200

export const scopeOf = ({ sessionId, userId }: Rewindable) => ({ sessionId, userId })

/** Moves the messages of `current` that match `which` out, under `rewindId`. Returns their ids. */
export async function takeOut(
  current: Rewindable,
  which: Filter<AgentMessage>,
  rewindId: string,
  session: ClientSession,
): Promise<string[]> {
  const after = { ...scopeOf(current), ...which }
  const ids: string[] = []
  let batch: AgentMessage[] = []
  const flush = async () => {
    if (batch.length === 0) return
    await rewoundMessages().insertMany(
      batch.map((message) => ({ ...message, rewindId, teamId: current.teamId })),
      { session },
    )
    ids.push(...batch.map((message) => message.messageId))
    batch = []
  }

  for await (const message of agentMessages().find(after, { session }).sort({ index: 1 })) {
    batch.push(message)
    if (batch.length >= BATCH) await flush()
  }
  await flush()
  await agentMessages().deleteMany(after, { session })

  return ids
}

/** Moves the messages of `rewindId` back, exactly as they were. Returns how many the shown one got. */
export async function putBack(
  rewindId: string,
  shown: Rewindable,
  session: ClientSession,
): Promise<number> {
  let count = 0
  let batch: AgentMessage[] = []
  const flush = async () => {
    if (batch.length === 0) return
    await agentMessages().insertMany(batch, { session })
    count += batch.filter(({ sessionId }) => sessionId === shown.sessionId).length
    batch = []
  }

  for await (const row of rewoundMessages().find({ rewindId }, { session }).sort({ index: 1 })) {
    const { rewindId: _rewindId, teamId: _teamId, ...message } = row

    batch.push(message)
    if (batch.length >= BATCH) await flush()
  }
  await flush()
  await rewoundMessages().deleteMany({ rewindId }, { session })

  return count
}

export async function keptMessages(
  current: Rewindable,
  anchorIndex: number,
  session: ClientSession,
) {
  const kept = { ...scopeOf(current), index: { $lte: anchorIndex } }
  const last = await agentMessages().findOne(kept, {
    sort: { index: -1 },
    projection: { createdAt: 1 },
    session,
  })

  return {
    count: await agentMessages().countDocuments(kept, { session }),
    at: last?.createdAt ?? new Date(0),
  }
}

/** The index only speeds the search up, so it never fails the change that already landed. */
export async function syncSearch(current: Rewindable, gone: string[], backAfter?: number) {
  const { sessionId, teamId, userId } = current

  try {
    // What is set aside can come back, so the text of its files stays with it.
    if (gone.length > 0)
      await deleteIndexedMessages({ sessionId, teamId, messageIds: gone, keepTexts: true })
    if (backAfter === undefined) return
    const { source, trigger } = (current.metadata ?? {}) as { source?: string; trigger?: object }
    const index = (messages: AgentMessage[]) =>
      indexMessageBatch({
        teamId,
        sessionId,
        ownerUserId: userId,
        messages,
        source,
        hasTrigger: Boolean(trigger),
      })
    let batch: AgentMessage[] = []

    for await (const message of agentMessages().find({
      ...scopeOf(current),
      index: { $gt: backAfter },
    })) {
      batch.push(message)
      if (batch.length < BATCH) continue
      await index(batch)
      batch = []
    }
    await index(batch)
  } catch (error) {
    logError('mexerica.rewind.search_sync_failed', error, { session_id: sessionId })
  }
}

/** The summary and checkpoint that cover messages after the kept ones. */
export function stateAfter(
  conversation: AsideState,
  kept: { count: number; at: Date },
): AsideState {
  const { compactionSummary, compactionMessageCount, checkpoint } = conversation

  return {
    ...(compactionSummary !== undefined && (compactionMessageCount ?? Infinity) > kept.count
      ? {
          compactionSummary,
          ...(compactionMessageCount === undefined ? {} : { compactionMessageCount }),
        }
      : {}),
    ...(checkpoint && checkpoint.updatedAt > kept.at ? { checkpoint } : {}),
  }
}
