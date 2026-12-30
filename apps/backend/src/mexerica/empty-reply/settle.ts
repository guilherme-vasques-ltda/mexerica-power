// MEP-1739: a Task's turn that worked for a person and ended without a written answer gets one more
// turn to write it. When that one is silent too, the person is told. A Bot's chat has its own
// reminder (channel-unanswered.ts), and so has a Task another agent asked (thread-unreported.ts).
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata, systemSender } from '@/lib/agent/message-metadata'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { turnInterruptedPart } from '@/lib/claude-code-preview/preview-transcript'
import { logError, logEvent } from '@/lib/observability'
import { NO_REPLY_CODE } from '@/lib/push/turn-outcome'
import { isBerga } from '@/mexerica/berga/marker'
import { pushTemplate, savedLanguage } from '@/mexerica/push-copy'
import { TURN_PAUSE_SENDER } from '@/mexerica/turn-pause/actor'
import { pauseGate } from '@/mexerica/turn-pause/admission'

import {
  EMPTY_REPLY_INSTRUCTION,
  EMPTY_REPLY_SENDER,
  emptyReplyNoteId,
  isEmptyReplyNote,
} from './note'
import { didWork, handedOver, wroteReply } from './reply'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type EndedTurn = {
  sessionId: string
  ownerUserId: string
  /** Who the turn ran as; the extra turn runs as the same person. */
  actorUserId: string
}

export type EmptyReply = {
  /** The line that tells the person there is no answer, to store and stream with the turn. */
  notice?: ReturnType<typeof turnInterruptedPart> & { code: string }
  /** Queues the one turn that writes the answer. Called once the silent turn is stored. */
  ask?: () => Promise<void>
}

/** A person's message, their answer to a question, or the Continue they pressed. */
function fromPerson(metadata: MessageMetadata | undefined): boolean {
  if (metadata?.sender.type === 'user') return metadata.source === 'nuphos'

  return metadata?.sender.id === 'nuphos:decision' || metadata?.sender.id === TURN_PAUSE_SENDER
}

const isTask = (conversation: AgentConversation) =>
  conversation.kind === undefined &&
  !conversation.external &&
  !conversation.botTopicOf &&
  !conversation.archivedAt &&
  !isBot(conversation) &&
  !isBerga(conversation)

const languageOf = async (conversation: AgentConversation, userId: string) =>
  (await savedLanguage(userId)) ?? conversation.metadata?.locale ?? null

/** Reads how a turn that ran to its end left the person. Never throws: the turn itself is done. */
export async function settleEmptyReply(
  turn: EndedTurn,
  parts: readonly unknown[],
): Promise<EmptyReply> {
  // A promise without a new lookup may be the response to our one reminder.
  if (wroteReply(parts, true)) return {}
  try {
    return await settle(turn, parts)
  } catch (error) {
    logError('mexerica.empty_reply.settle_failed', error, { session_id: turn.sessionId })

    return {}
  }
}

async function settle(turn: EndedTurn, ending: readonly unknown[]): Promise<EmptyReply> {
  const { sessionId, ownerUserId: userId } = turn
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation?.teamId || !isTask(conversation)) return {}
  const opening = await agentMessages().findOne(
    { sessionId, userId, role: 'user' },
    { sort: { index: -1 } },
  )

  if (!opening) return {}
  const metadata = parseMessageMetadata(opening.metadata)
  const asked = Boolean(metadata && isEmptyReplyNote({ source: metadata.source, metadata }))

  if (!asked && !fromPerson(metadata)) return {}
  // What an earlier replica stored of this same turn before it restarted counts too.
  const before = await agentMessages()
    .find({ sessionId, userId, role: 'assistant', index: { $gt: opening.index } })
    .toArray()
  const parts = [...before.flatMap((message) => message.parts), ...ending]

  if (wroteReply(parts, asked) || handedOver(parts) || !(asked || didWork(parts))) return {}
  if (openInputRequests(conversation).length > 0 || (await pauseGate(sessionId))) return {}
  if (asked || (await alreadyAsked(opening)))
    return { notice: await noReplyNotice(conversation, turn, opening) }

  return { ask: () => ask(conversation, turn, opening) }
}

const alreadyAsked = async ({ sessionId, userId, messageId }: AgentMessage) =>
  (await agentMessages().findOne(
    { sessionId, userId, messageId: emptyReplyNoteId(messageId) },
    { projection: { _id: 1 } },
  )) !== null

async function noReplyNotice(
  conversation: AgentConversation,
  { sessionId, actorUserId }: EndedTurn,
  opening: AgentMessage,
) {
  logEvent('warn', 'mexerica.empty_reply.gave_up', { session_id: sessionId })

  return {
    ...turnInterruptedPart(`${opening.messageId}:no-reply`, {
      reason: 'error',
      message: pushTemplate(await languageOf(conversation, actorUserId), 'noReplyNotice'),
    }),
    code: NO_REPLY_CODE,
  }
}

const SETTLED_TASKS = new Set(['completed', 'done', 'cancelled', 'failed', 'stopped'])

/** Work the agent left running speaks when it ends. A runtime that does not answer says nothing. */
async function stillWorking(conversation: AgentConversation): Promise<boolean> {
  const { conversationExecutionState } =
    await import('@/lib/claude-code-preview/session-execution-state')
  const state = await conversationExecutionState(conversation).catch(() => null)

  return Boolean(
    state?.automation?.pending.length ||
    state?.automation?.running ||
    Object.values(state?.asyncTasks ?? {}).some((task) => !SETTLED_TASKS.has(task.state)),
  )
}

async function ask(
  conversation: AgentConversation,
  { sessionId, ownerUserId, actorUserId }: EndedTurn,
  opening: AgentMessage,
): Promise<void> {
  const failed = (error: unknown) => {
    logError('mexerica.empty_reply.ask_failed', error, { session_id: sessionId })
  }

  try {
    const waiting = await listPendingUserMessages(ownerUserId, sessionId)

    // The person already wrote again: that turn answers them.
    if (waiting.some(({ chat, metadata }) => chat || metadata?.sender.type === 'user')) return
    if (await stillWorking(conversation)) return
    const language = await languageOf(conversation, actorUserId)
    const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
    const { run } = await startConversationTurn(
      {
        userId: ownerUserId,
        ...(actorUserId === ownerUserId ? {} : { actorUserId }),
        teamId: conversation.teamId!,
        targetSessionId: sessionId,
        messageId: emptyReplyNoteId(opening.messageId),
        locale: conversation.metadata?.locale ?? 'en-US',
        ownTurn: true,
      },
      conversation,
      `${pushTemplate(language, 'noReplyAsk')}\n\n${EMPTY_REPLY_INSTRUCTION}`,
      'agent.resource',
      systemSender(EMPTY_REPLY_SENDER, 'Mexerica'),
    )

    logEvent('info', 'mexerica.empty_reply.asked', { session_id: sessionId })
    run.catch(failed)
  } catch (error) {
    failed(error)
  }
}
