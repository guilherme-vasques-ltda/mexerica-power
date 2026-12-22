// Rewinding a conversation to an earlier reply, and undoing it (MEP-1551).
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { withTranscriptWriteLock } from '@/lib/agent/db/transcript-write-lock'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { deleteIndexedMessages, indexMessageBatch } from '@/mexerica/search/indexer'

import { agentWorking, endAgentSession } from './session'
import { conversationRewinds, rewoundMessages } from './store'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'
import type { Rewindable } from './rules'
import type { AsideState, ConversationRewind, RewindMark } from './store'

const BATCH = 200

const busy = () =>
  new AppError(409, 'conversation_busy', 'Wait for the current response to end, or stop it first')

/** Nothing may be running, queued or waiting on the person: each could act on what leaves. */
async function assertSettled(conversation: Rewindable) {
  const { userId, sessionId } = conversation

  if (
    conversation.inputRequests?.some((request) => request.status === 'open') ||
    conversation.approvalCards?.some((card) => card.status === 'waiting') ||
    conversation.waitingAnswers?.length
  )
    throw new AppError(409, 'decision_pending', 'Answer or dismiss the open request first')
  if (
    (await hasQueuedTranscriptMessage(userId, sessionId)) ||
    (await computerWaitBarrier(userId, sessionId)) ||
    (await getActiveAgentRunForSession(userId, sessionId)) ||
    (await agentWorking(conversation))
  )
    throw busy()
}

/** Runs `change` on the conversation as it is once no turn can start in it. */
async function whileSettled(
  conversation: Rewindable,
  change: (current: Rewindable) => Promise<RewindMark | undefined>,
): Promise<RewindMark | undefined> {
  const { sessionId, userId, teamId } = conversation

  await assertSettled(conversation)
  const release = await claimAgentRunForSession(userId, sessionId)

  if (!release) throw busy()
  try {
    return await withTranscriptWriteLock(sessionId, userId, async () => {
      const current = await agentConversations().findOne({ sessionId, userId, teamId })

      if (!current) throw new AppError(404, 'not_found', 'Conversation not found')

      return change({ ...current, teamId })
    })
  } finally {
    release()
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

/**
 * The conversation starts its next turn like one just moved: no agent session anywhere, so the
 * next prompt opens one from the stored transcript. The model settings carry over.
 */
async function applyToConversation(
  current: Rewindable,
  args: { count: number; mark: RewindMark | undefined; out: AsideState; back: AsideState },
  session: ClientSession,
) {
  const attachment = liveAttachment(current)
  const pick = attachment ? storedPick(attachment, current.agentRuntime) : {}
  const cleared = Object.keys(args.out).filter((field) => !(field in args.back))
  const now = new Date()
  const result = await agentConversations().updateOne(
    {
      sessionId: current.sessionId,
      userId: current.userId,
      teamId: current.teamId,
      'mexericaRewind.id': current.mexericaRewind?.id ?? { $exists: false },
      'inputRequests.status': { $ne: 'open' },
    },
    {
      $set: {
        ...args.back,
        ...(Object.keys(pick).length > 0 ? { initialSessionConfig: pick } : {}),
        ...(args.mark ? { mexericaRewind: args.mark } : {}),
        mexericaRewoundAt: now,
        messageCount: args.count,
        transcriptUpdatedAt: now,
        transcriptWrittenAt: now,
      },
      $unset: {
        ...Object.fromEntries(cleared.map((field) => [field, ''])),
        ...(args.mark ? {} : { mexericaRewind: '' }),
        claudeCodePreview: '',
        claudeCodePreviewContext: '',
        claudeCodePreviewRetractedAt: '',
        claudeCodePreviewWorkLost: '',
        instructionsDigest: '',
        pendingUnsignedSteers: '',
      },
    },
    { session },
  )

  if (!result.matchedCount)
    throw new AppError(409, 'rewind_changed', 'The conversation changed. Reload it and try again.')
}

const scopeOf = ({ sessionId, userId }: Rewindable) => ({ sessionId, userId })

/** Moves every message after `anchorIndex` out, under `rewindId`. Returns their ids. */
async function takeOut(
  current: Rewindable,
  anchorIndex: number,
  rewindId: string,
  session: ClientSession,
): Promise<string[]> {
  const after = { ...scopeOf(current), index: { $gt: anchorIndex } }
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

/** Moves the messages of `rewindId` back, exactly as they were. */
async function putBack(rewindId: string, session: ClientSession): Promise<number> {
  let count = 0
  let batch: AgentMessage[] = []
  const flush = async () => {
    if (batch.length === 0) return
    await agentMessages().insertMany(batch, { session })
    count += batch.length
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

async function keptMessages(current: Rewindable, anchorIndex: number, session: ClientSession) {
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
async function syncSearch(current: Rewindable, gone: string[], backAfter?: number) {
  const { sessionId, teamId, userId } = current

  try {
    if (gone.length > 0) await deleteIndexedMessages({ sessionId, teamId, messageIds: gone })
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

/**
 * Takes every message after `messageId`, one of the Bot's replies, out of the conversation.
 * Nothing changes when that reply is already the last message.
 */
export async function rewindConversation(
  conversation: Rewindable,
  messageId: string,
): Promise<RewindMark | undefined> {
  return whileSettled(conversation, async (current) => {
    const anchor = await agentMessages().findOne(
      { ...scopeOf(current), messageId },
      { projection: { index: 1, role: 1 } },
    )

    if (!anchor) throw new AppError(404, 'message_not_found', 'Message not found')
    if (anchor.role !== 'assistant')
      throw new AppError(409, 'message_not_rewindable', 'Rewind to one of the Bot’s replies')
    const id = randomUUID()
    let mark: RewindMark | undefined
    let gone: string[] = []

    await withTransaction(async (session) => {
      mark = undefined
      gone = await takeOut(current, anchor.index, id, session)
      if (gone.length === 0) return
      const kept = await keptMessages(current, anchor.index, session)
      const out = stateAfter(current, kept)

      mark = { id, messageId, at: new Date(), hidden: gone.length }
      await applyToConversation(current, { count: kept.count, mark, out, back: {} }, session)
      await conversationRewinds().insertOne(
        {
          _id: id,
          ...scopeOf(current),
          teamId: current.teamId,
          anchorIndex: anchor.index,
          mark,
          aside: out,
          ...(current.mexericaRewind ? { previous: current.mexericaRewind } : {}),
        },
        { session },
      )
    })
    if (!mark) return current.mexericaRewind
    await endAgentSession(current)
    await syncSearch(current, gone)
    logEvent('info', 'mexerica.conversation.rewound', {
      session_id: current.sessionId,
      team_id: current.teamId,
      hidden: gone.length,
    })

    return mark
  })
}

/**
 * Brings back what the rewind in effect took out. Messages sent since then are taken out in their
 * place, under a rewind of their own, so undoing again returns to them.
 */
export async function undoRewind(
  conversation: Rewindable,
  rewindId: string,
): Promise<RewindMark | undefined> {
  return whileSettled(conversation, async (current) => {
    const rewind = await conversationRewinds().findOne({ _id: rewindId, ...scopeOf(current) })

    if (!rewind) throw new AppError(404, 'rewind_not_found', 'Rewind not found')
    if (current.mexericaRewind?.id !== rewindId) {
      if (rewind.undoneAt) return current.mexericaRewind
      throw new AppError(
        409,
        'rewind_changed',
        'The conversation changed. Reload it and try again.',
      )
    }
    const id = randomUUID()
    let mark: RewindMark | undefined
    let gone: string[] = []

    await withTransaction(async (session) => {
      mark = await swap(current, rewind, id, session).then((swapped) => {
        gone = swapped.gone

        return swapped.mark
      })
    })
    await endAgentSession(current)
    await syncSearch(current, gone, rewind.anchorIndex)
    logEvent('info', 'mexerica.conversation.rewind_undone', {
      session_id: current.sessionId,
      team_id: current.teamId,
      set_aside: gone.length,
    })

    return mark
  })
}

async function swap(
  current: Rewindable,
  rewind: ConversationRewind,
  id: string,
  session: ClientSession,
) {
  const { anchorIndex, previous } = rewind
  const gone = await takeOut(current, anchorIndex, id, session)
  const kept = await keptMessages(current, anchorIndex, session)
  const out = stateAfter(current, kept)
  const back = await putBack(rewind._id, session)
  const mark: RewindMark | undefined =
    gone.length > 0
      ? { id, messageId: rewind.mark.messageId, at: new Date(), hidden: gone.length }
      : previous

  await applyToConversation(
    current,
    { count: kept.count + back, mark, out, back: rewind.aside },
    session,
  )
  if (gone.length > 0 && mark)
    await conversationRewinds().insertOne(
      {
        _id: id,
        ...scopeOf(current),
        teamId: current.teamId,
        anchorIndex,
        mark,
        aside: out,
        ...(previous ? { previous } : {}),
      },
      { session },
    )
  await conversationRewinds().updateOne(
    { _id: rewind._id },
    { $set: { undoneAt: new Date(), aside: {} } },
    { session },
  )

  return { gone, mark }
}
