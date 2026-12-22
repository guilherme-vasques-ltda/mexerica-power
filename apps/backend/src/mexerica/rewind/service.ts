// Rewinding a conversation to an earlier reply, and undoing it (MEP-1551).
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { withTranscriptWriteLock } from '@/lib/agent/db/transcript-write-lock'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'

import { keptMessages, putBack, scopeOf, stateAfter, syncSearch, takeOut } from './messages'
import { agentWorking, endAgentSession } from './session'
import { conversationRewinds } from './store'

import type { ClientSession } from 'mongodb'
import type { Rewindable } from './rules'
import type { AsideState, RewindMark } from './store'

const busy = () =>
  new AppError(409, 'conversation_busy', 'Wait for the current response to end, or stop it first')

const changed = () =>
  new AppError(409, 'rewind_changed', 'The conversation changed. Reload it and try again.')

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
  change: (current: Rewindable) => Promise<RewindMark[]>,
): Promise<RewindMark[]> {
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

/**
 * The conversation starts its next turn like one just moved: no agent session anywhere, so the
 * next prompt opens one from the stored transcript. The model settings carry over.
 */
async function applyToConversation(
  current: Rewindable,
  args: { count: number; marks: RewindMark[]; out: AsideState; back: AsideState },
  session: ClientSession,
) {
  const attachment = liveAttachment(current)
  const pick = attachment ? storedPick(attachment, current.agentRuntime) : {}
  const cleared = Object.keys(args.out).filter((field) => !(field in args.back))
  const now = new Date()
  const result = await updateConversationSettings(
    {
      sessionId: current.sessionId,
      userId: current.userId,
      teamId: current.teamId,
      mexericaRewoundAt: current.mexericaRewoundAt ?? { $exists: false },
      'inputRequests.status': { $ne: 'open' },
    },
    {
      $set: {
        ...args.back,
        ...(Object.keys(pick).length > 0 ? { initialSessionConfig: pick } : {}),
        mexericaRewinds: args.marks,
        mexericaRewoundAt: now,
        messageCount: args.count,
        transcriptUpdatedAt: now,
        transcriptWrittenAt: now,
      },
      $unset: {
        ...Object.fromEntries(cleared.map((field) => [field, ''])),
        claudeCodePreview: '',
        claudeCodePreviewContext: '',
        claudeCodePreviewRetractedAt: '',
        claudeCodePreviewWorkLost: '',
        instructionsDigest: '',
        pendingUnsignedSteers: '',
      },
    },
    { actorId: current.userId, via: 'session_lost' },
    session,
  )

  if (!result.matchedCount) throw changed()
}

/** Sets aside every message after `anchor`, if any, as a cut of its own that can be undone. */
async function setAside(
  current: Rewindable,
  anchor: { messageId: string; index: number },
  session: ClientSession,
) {
  const id = randomUUID()
  const gone = await takeOut(current, anchor.index, id, session)
  const kept = await keptMessages(current, anchor.index, session)
  const out = stateAfter(current, kept)

  if (gone.length === 0) return { gone, kept, out, marks: [] }
  const mark: RewindMark = {
    id,
    messageId: anchor.messageId,
    at: new Date(),
    hidden: gone.length,
  }

  await conversationRewinds().insertOne(
    {
      _id: id,
      ...scopeOf(current),
      teamId: current.teamId,
      anchorIndex: anchor.index,
      mark,
      aside: out,
    },
    { session },
  )

  return { gone, kept, out, marks: [mark] }
}

/**
 * Takes every message after `messageId`, one of the Bot's replies, out of the conversation.
 * Nothing changes when that reply is already the last message. Returns every cut not undone.
 */
export async function rewindConversation(
  conversation: Rewindable,
  messageId: string,
): Promise<RewindMark[]> {
  return whileSettled(conversation, async (current) => {
    const before = current.mexericaRewinds ?? []
    const anchor = await agentMessages().findOne(
      { ...scopeOf(current), messageId },
      { projection: { messageId: 1, index: 1, role: 1 } },
    )

    if (!anchor) throw new AppError(404, 'message_not_found', 'Message not found')
    if (anchor.role !== 'assistant')
      throw new AppError(409, 'message_not_rewindable', 'Rewind to one of the Bot’s replies')
    let gone: string[] = []
    let marks = before

    await withTransaction(async (session) => {
      const cut = await setAside(current, anchor, session)

      gone = cut.gone
      marks = [...before, ...cut.marks]

      if (gone.length > 0)
        await applyToConversation(
          current,
          { count: cut.kept.count, marks, out: cut.out, back: {} },
          session,
        )
    })

    if (gone.length === 0) return before
    await endAgentSession(current)
    await syncSearch(current, gone)
    logEvent('info', 'mexerica.conversation.rewound', {
      session_id: current.sessionId,
      team_id: current.teamId,
      hidden: gone.length,
    })

    return marks
  })
}

/**
 * Brings back what one cut took out, whichever it is, as long as the reply it came after is in the
 * conversation. What follows that reply now is set aside in its place, as one more cut. So every
 * message is always in the conversation or behind a cut whose reply is, and none is stranded.
 */
export async function undoRewind(
  conversation: Rewindable,
  rewindId: string,
): Promise<RewindMark[]> {
  return whileSettled(conversation, async (current) => {
    const before = current.mexericaRewinds ?? []
    const rewind = await conversationRewinds().findOne({ _id: rewindId, ...scopeOf(current) })

    if (!rewind) throw new AppError(404, 'rewind_not_found', 'Rewind not found')
    if (rewind.undoneAt) return before
    const anchor = { messageId: rewind.mark.messageId, index: rewind.anchorIndex }

    if (!(await agentMessages().findOne({ ...scopeOf(current), ...anchor }))) throw changed()
    let gone: string[] = []
    let marks = before

    await withTransaction(async (session) => {
      const cut = await setAside(current, anchor, session)
      const back = await putBack(rewindId, session)

      gone = cut.gone
      marks = [...before.filter(({ id }) => id !== rewindId), ...cut.marks]

      await applyToConversation(
        current,
        { count: cut.kept.count + back, marks, out: cut.out, back: rewind.aside },
        session,
      )
      await conversationRewinds().updateOne(
        { _id: rewindId },
        { $set: { undoneAt: new Date(), aside: {} } },
        { session },
      )
    })

    await endAgentSession(current)
    await syncSearch(current, gone, rewind.anchorIndex)
    logEvent('info', 'mexerica.conversation.rewind_undone', {
      session_id: current.sessionId,
      team_id: current.teamId,
      set_aside: gone.length,
    })

    return marks
  })
}
