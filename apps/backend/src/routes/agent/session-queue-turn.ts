// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
// All clients share the session queue. Releasing the active turn starts the next one.
import { randomUUID } from 'node:crypto'

import { agentMessages, hasBeenAnswered } from '@/lib/agent/db'
import { isBerga } from '@/mexerica/berga/marker'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import {
  hasQueuedTranscriptMessage,
  takeLaunched,
  takePendingUserMessages,
} from '@/lib/agent/pending-queue'
import { sessionReleased } from '@/lib/agent/session-released'
import { startTraceSpan } from '@/lib/agent/tracing'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { refusal } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { assertNotBlocked } from '@/mexerica/account-standing'
import { assertTopicModelReady } from '@/mexerica/bot-topics/preflight'
import { resolveBotTopicRoot } from '@/mexerica/bot-topics/root'
import { offerComputerWait } from '@/mexerica/computer-wait/admission'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { heldMessageExists, queuedComputerWaitInput } from '@/mexerica/computer-wait/queries'
import { inDurableOrder } from '@/mexerica/computer-wait/sequence'
import { closeCardsForAcceptedSend } from '@/mexerica/decision-cards/chat-reply'
import { deliveryOf, recordStarting } from '@/mexerica/queue-delivery/record'
import { endPauseByMessage, sendHeldByPause } from '@/mexerica/turn-pause/admission'
import { voiceOriginOf } from '@/mexerica/voice/relay/voice-mark'

import { launchAcceptedChatTurn } from './chat-post-run'
import { buildSlackBoundTurnPlan, findSlackBoundThread } from './chat-slack-bound'
import { assertDecisionUnanswered } from './decision-reply'
import { claimAgentRunForSession, createAgentRun } from './run-registry'
import { queuedChatBody } from './session-queue-body'
import { getFirstUserMessage } from './transcript'
import { acceptAgentRun } from './turn-start-frame'

import type { AgentChatBody, AgentRunTrace, InternalChatCtx } from './types'
import type { AgentConversation, AgentCredentialAccess } from '@/lib/agent/db'
import type { PendingUserMessage, QueuedChatTurn } from '@/lib/agent/pending-message-types'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { ScheduledSend } from '@/mexerica/quota-schedule/worker'
import type { UIMessage } from 'ai'

export { queuedChatContext } from './session-queue-body'

export type QueueableChat = {
  contentHash?: string
  body: AgentChatBody
  conversation: AgentConversation | null
  runOwnerUserId: string
  userId: string
  streamId: string
  readOnlyResume: boolean
  clientView: UIMessage[]
  snapshot: SessionExecutionState | undefined
  context: Omit<QueuedChatTurn, 'streamId' | 'message' | 'credentialAccess'>
  credentialAccess: AgentCredentialAccess | undefined
  /** Its Box is offline and resuming: the message waits in the queue for it. */
  runtimeOffline?: boolean
}

export function messageText(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
    .join('\n\n')
}

// A queued id is shown to everyone in the conversation and removed by value.
const QUEUED_ID = /^[\w-]{1,128}$/
// What a direct send can store: its message becomes one Mongo document, capped
// at 16 MB. A waiting message (inline photos included) sits in Redis until then.
const MAX_QUEUED_MESSAGE_CHARS = 12_000_000

/** A new message, not a continuation or a reply. */
function freshSend({ body, ...args }: QueueableChat): boolean {
  return (
    !args.readOnlyResume &&
    !body.resume &&
    !body.resumeReason &&
    !body.continueAfterInterruption &&
    args.clientView.at(-1)?.role === 'user'
  )
}

/**
 * The session claim when the message runs now, 'queued' when it waits. Null
 * leaves the request to the runtime's own admission (continuations, replies).
 */
export async function admitQueueableChat(
  args: QueueableChat,
): Promise<
  { mode: 'run'; release: () => void; item: PendingUserMessage } | { mode: 'queued' } | null
> {
  const { conversation } = args
  const message = args.clientView.at(-1)

  if (!freshSend(args) || !message) return null
  const waits =
    args.runtimeOffline === true ||
    (Boolean(conversation?.claudeCodePreview) && args.snapshot?.state === 'disconnected')

  const legacyApproval =
    args.context.composer &&
    conversation?.approvalCards?.some(
      (card) => card.status === 'waiting' && card.actorUserId === args.userId && card.chatClosable,
    )

  const owner = args.runOwnerUserId
  const sessionId = args.body.id
  const computerBarrier = conversation && (await computerWaitBarrier(owner, sessionId))
  // A paused turn holds what anything but a person in the signed-in app sends (MEP-1574).
  const signedIn = args.context.signedIn === true
  const barrier =
    computerBarrier || (conversation !== null && (await sendHeldByPause(sessionId, signedIn)))

  if (
    conversation?.claudeCodePreview &&
    args.snapshot?.schemaVersion !== 2 &&
    !waits &&
    !legacyApproval &&
    !barrier
  )
    return null
  if (!QUEUED_ID.test(message.id))
    throw new AppError(400, 'invalid_request', 'A message id may use letters, digits, - and _')
  if (JSON.stringify(message).length > MAX_QUEUED_MESSAGE_CHARS)
    throw new AppError(413, 'message_too_large', 'This message is too large to send')
  if (conversation && args.context.decisionReplyTo)
    await assertDecisionUnanswered(conversation, args.context.decisionReplyTo, message.id)
  if (waits && args.runtimeOffline !== true) offerComputerWait(args, 'runtime_disconnected')
  const behind = barrier || (await hasQueuedTranscriptMessage(owner, sessionId))
  const release = behind ? null : await claimAgentRunForSession(owner, sessionId)

  // Mexerica (MEP-1539): the first message to a chosen model does not wait behind a run, where a
  // refusal would already have consumed it: the app keeps it and sends it again.
  if (!behind && !release && conversation?.botTopicModel && !conversation.messageCount)
    throw refusal('The agent cannot accept a message yet')
  const runtimeBusy =
    waits || legacyApproval || (args.snapshot?.schemaVersion === 2 && !args.snapshot.actions?.send)

  const item: PendingUserMessage = {
    ...buildPendingUserMessage({
      renderedText: messageText(message),
      source: 'app',
      actorUserId: args.userId,
      metadata: parseMessageMetadata(message.metadata),
    }),
    id: message.id,
    ...(args.contentHash && { contentHash: args.contentHash }),
    chat: {
      ...args.context,
      streamId: args.streamId,
      message,
      ...(args.credentialAccess ? { credentialAccess: args.credentialAccess } : {}),
    },
  }

  if (!conversation) return { mode: 'run', release: release ?? (() => {}), item }
  let queued: boolean

  try {
    if (
      release &&
      !args.context.decisionReplyTo &&
      (await hasBeenAnswered(sessionId, owner, message.id))
    ) {
      release()

      return { mode: 'queued' }
    }
    // Recheck after the claim: a replica may have accepted a wait since the first read.
    if (
      release &&
      !runtimeBusy &&
      !(await computerWaitBarrier(owner, sessionId)) &&
      !(await sendHeldByPause(sessionId, signedIn))
    )
      return { mode: 'run', release, item }
    queued = await enqueuePendingUserMessage(
      owner,
      sessionId,
      await inDurableOrder(item, conversation),
      true,
    )
    if (queued && args.context.composer)
      await closeCardsForAcceptedSend(conversation, {
        actorUserId: args.userId,
        messageId: message.id,
        acceptedAt: new Date(item.receivedAt),
      })
    // Behind others in the queue, a person's message still ends the pause that holds them all.
    if (queued && signedIn) await endPauseByMessage(sessionId, args.userId)
  } catch (error) {
    release?.()
    throw error
  }
  if (release) release()
  else sessionReleased(owner, sessionId)
  if (!queued)
    throw new AppError(
      503,
      'message_queue_unavailable',
      'Could not queue this message. Send it again.',
    )
  logEvent('info', 'agent.chat.queued', {
    user_id: args.userId,
    session_id: sessionId,
    message_id: message.id,
    stream_id: args.streamId,
    runtime_busy: runtimeBusy,
  })

  return { mode: 'queued' }
}

export { queuedChatReply } from './session-queue-body'

/** Runs a queued app send as its sender and passes the session claim to the turn. */
export async function launchQueuedChatTurn(
  conversation: AgentConversation,
  item: PendingUserMessage & { chat: QueuedChatTurn },
  releaseClaim: () => void,
  /** Mexerica: sent just now, in a live call, so it is not in the queue. */
  direct = false,
  scheduled?: ScheduledSend,
): Promise<void> {
  const sessionId = conversation.sessionId
  const teamId = conversation.teamId
  const actorUserId = item.actorUserId ?? conversation.userId
  // An explicit review choice and a live call keep their server-recorded app provenance.
  const ownerReview =
    isBerga(conversation) &&
    item.source === 'app' &&
    item.actorUserId === conversation.userId &&
    item.metadata?.modelHint?.required === true
  const signedIn =
    item.chat.signedIn === true && (ownerReview || voiceOriginOf(item.metadata) !== undefined)

  if (!teamId) throw new Error('A queued message lost its conversation team.')
  await assertNotBlocked(actorUserId, conversation.userId)
  if (
    conversation.botTopicOf &&
    (conversation.archivedAt ||
      actorUserId !== conversation.userId ||
      item.metadata?.botTopicRelay ||
      item.source === 'agent.thread' ||
      !(await resolveBotTopicRoot(conversation)))
  )
    throw new AppError(404, 'not_found', 'Conversation not found')
  const retrying = (item.attempts ?? 0) > 0
  const delivery = scheduled ? undefined : await deliveryOf(sessionId, item)

  // Stored alone, it ran on a server that kept no record; one that was starting never got there.
  if (
    delivery === 'delivered' ||
    (delivery !== 'starting' &&
      !retrying &&
      (await agentMessages().findOne(
        { sessionId, userId: conversation.userId, messageId: item.id },
        { projection: { _id: 1 } },
      )))
  ) {
    await takePendingUserMessages(conversation.userId, sessionId, [item]).finally(releaseClaim)

    return
  }
  if (!item.computerWait && (await heldMessageExists(teamId, sessionId, item.id))) {
    await takeLaunched(conversation.userId, sessionId, item).finally(releaseClaim)

    return
  }
  await assertTopicModelReady(conversation)
  if (!scheduled && delivery !== 'starting') await recordStarting(sessionId, item)
  const input = await queuedComputerWaitInput(item, { ...conversation, teamId }, actorUserId)
  const chat = input ? { ...input, streamId: item.chat.streamId } : item.chat
  const body = queuedChatBody(sessionId, teamId, chat, conversation.messageCount === 0)
  const slackThread = await findSlackBoundThread(sessionId, conversation.metadata?.source)
  const { messages, mirror } = await buildSlackBoundTurnPlan({
    body,
    clientView: [chat.message],
    serverHistoryOnly: true,
    sessionId,
    runOwnerUserId: conversation.userId,
    teamId,
  })
  const chatRuntime = await resolveConversationChatRuntime(teamId, conversation, {
    userId: actorUserId,
  })
  const requestId = randomUUID()
  const chatSpan = startTraceSpan({
    name: 'turn',
    type: 'task',
    metadata: {
      route: '/agent/chat',
      method: 'QUEUED',
      requestId,
      userId: actorUserId,
      sessionId,
      teamId,
    },
  })
  const chatCtx: InternalChatCtx = {
    requestId,
    streamId: chat.streamId,
    userId: actorUserId,
    locale: chat.locale,
    currentUrl: chat.currentUrl ?? null,
    localToolsEnabled: chat.localTools,
    secretCardEnabled: chat.secretCard,
    actionUndo: chat.actionUndo,
    taskUndo: chat.taskUndo,
    chartTypes: chat.chartTypes,
    uiCatalog: chat.uiCatalog,
    turnPauseClient: chat.turnPause,
    kubeContext: chat.kubeContext,
    canvasContext: chat.canvasContext,
    diagramId: chat.diagramId,
    isInApp: true,
    agentOrigin: 'user',
    ...(signedIn ? { signedIn } : {}),
  }
  const runTrace: AgentRunTrace = {
    requestId,
    userId: actorUserId,
    sessionId,
    teamId,
    streamId: chat.streamId,
    route: '/agent/chat',
    method: 'QUEUED',
    chatSpan,
  }
  const run = createAgentRun(conversation.userId, sessionId, chat.streamId, runTrace, {
    humanTurn: true,
  })

  logEvent('info', 'agent.chat.queued_turn_start', {
    request_id: requestId,
    user_id: actorUserId,
    session_id: sessionId,
    stream_id: chat.streamId,
    message_id: item.id,
    waited_ms: Date.now() - Date.parse(item.receivedAt),
  })
  acceptAgentRun(run, item.computerWait || scheduled ? [] : messages)
  launchAcceptedChatTurn({
    run,
    chatCtx,
    chatSpan,
    body,
    teamId,
    messages,
    firstMessage: getFirstUserMessage(messages),
    locale: chat.locale,
    credentialAccess: conversation.botTopicOf ? undefined : chat.credentialAccess,
    credentialAccessRequested: !conversation.botTopicOf && Boolean(chat.credentialAccess),
    releaseClaim,
    slack: slackThread
      ? {
          thread: slackThread,
          runOwnerUserId: conversation.userId,
          userName: item.metadata?.sender?.displayName ?? '',
          mirror,
        }
      : null,
    chatRuntime,
    ...(scheduled ? { scheduled } : { queued: item }),
    ...(direct && {
      direct,
      onPersisted: () =>
        closeCardsForAcceptedSend(conversation, {
          actorUserId,
          messageId: item.id,
          acceptedAt: new Date(item.receivedAt),
        }),
    }),
  })
}
