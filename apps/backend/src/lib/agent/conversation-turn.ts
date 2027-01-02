// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file (299 lines) plus the Mexerica hook */
import { undeliveredMark } from '@/mexerica/agent-exchanges/undelivered-mark'
import { decisionAnswerMessage } from '@/mexerica/decision-answer-files/wake'
import { randomUUID } from 'node:crypto'

import {
  mustNotRunAgain,
  outOfUsageUntilReset,
  refusedForMemory,
  refusedForNow,
} from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'
import { getTeamMembership, signNuphosToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { automationOf, instructionsOf, rehearsalOf } from '@/mexerica/automation-permissions/decide'
import { packageRoutineConnections } from '@/mexerica/bot-packages/routine-connections'
import {
  claimOrDeferTurn,
  throwDeferredRefusal,
  TurnRequeueDeferredError,
} from '@/mexerica/bot-dispatch/deferred-requeue'
import { topicModelRuntime, topicModelUnavailable } from '@/mexerica/bot-topics/model'
import { mayDeliverBotTopicRelay } from '@/mexerica/bot-topics/relay-authorization'
import { isCitedDelivery } from '@/mexerica/projects/agents/delivery'
import { resolveBotTopicRoot } from '@/mexerica/bot-topics/root'
import { standingEmptyReplyNotes } from '@/mexerica/empty-reply/standing'
import { scheduleIdleWarmCompactionAfterTurn } from '@/mexerica/idle-compaction/schedule'
import { noteQuoteEnd } from '@/mexerica/item-jobs/quote-origin'
import { noteItemJobFailed } from '@/mexerica/item-jobs/store'
import { settleNewsRuns } from '@/mexerica/news-only/runs'
import { isPublicSearchNotice } from '@/mexerica/engine/public-search-notice'
import { claimReadsDelivery, readsFireStands } from '@/mexerica/scheduled-gate/reads/delivery'
import { recordReadsDrop } from '@/mexerica/scheduled-gate/reads/drop'
import { answersAgain, isAgainNote } from '@/mexerica/answer-again/marks'
import { LIMIT_SENDER } from '@/mexerica/limit-continuation/sender'
import { continuesAfterLimit } from '@/mexerica/limit-continuation/continue'
import { CannotContinueError, isLimitNote } from '@/mexerica/limit-continuation/note'
import { heldOver } from '@/mexerica/queue-delivery/holds'
import { keepUnrunAsk } from '@/mexerica/queue-delivery/unrun-ask'
import { filterAutomaticFollowups } from '@/mexerica/todo-policy/continuation'
import { continuesTopicPause, pauseActorOf } from '@/mexerica/turn-pause/actor'
import { standingPauseNotes } from '@/mexerica/turn-pause/note-permission'
import { enqueueCompletedSlots } from '@/mexerica/routine-notices/completed'
import { admitRoutineRecovery } from '@/mexerica/routine-reconnect/decide'
import { recordGoodRuns } from '@/mexerica/trigger-good-run'
import { recordLateGoodRuns } from '@/mexerica/turn-late-end'
import { liveWorkflowSteps } from '@/mexerica/workflows/withdraw'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import { remindUnanswered } from './channel-unanswered'
import { channelIdOf, withChannelPosts } from './channel-wake'
import { agentMessages, getConversationBySessionId } from './db'
import { canReplyIn } from './devices/conversation-computer'
import { systemSender } from './message-metadata'
import { isTeammateNotice, usageTriesSpent, waitsForUsage } from './pending-message-types'
import { buildPendingUserMessage, hasPendingUserMessage, speaksInOf } from './pending-messages'
import { noteIfComputerDropped, noteReplyFailed, usageResetsAtOf } from './reply-failed'
import { requeueTurnQueue } from './session-released'
import { recordFailedFires } from './trigger-failed-runs'
import { recordFiresRan, scheduledFireStamp, triggerIdOf } from './trigger-missed-runs'
import { liveTriggerMessages, scheduledTriggerOf } from './trigger-pending'
import { readTurnHistory } from './turn-history'
import { reconnecting, undeliveredLead } from './turn-offline'
import { turnRunner } from './turn-runner'
import { recordFiresStarted, reportIfRestarted, sendAgainIfUndelivered } from './turn-lost-fires'
import { keepUndelivered } from './undelivered-send'
import { failureLine, keepAnswersThatWait } from './waiting-answers'

import type { ConversationTriggerRun } from './conversation-trigger-run'
import type { AgentConversation } from './db'
import type { LostPrompt } from './lost-prompt'
import type { MessageMetadata } from './message-metadata'
import type { PendingUserMessage } from './pending-messages'
import type { UIMessage } from 'ai'

type ConversationTurn = {
  userId: string
  /** Mexerica (MEP-1574): the person a turn runs as when it is not the conversation's owner. */
  actorUserId?: string
  teamId: string
  targetSessionId: string
  messageId: string
  locale: string
  /** The Trigger fire this turn answers, when it came from one. */
  trigger?: ConversationTriggerRun
  deferRequeue?: true
  beforeRun?: () => Promise<void>
  // `answers`: the question this message answers, when it carries a person's answer to one.
} & Pick<
  PendingUserMessage,
  | 'answers'
  | 'answerSessionId'
  | 'answerAttachments'
  | 'speaksIn'
  | 'ownTurn'
  | 'scheduledFor'
  | 'triggerTimeoutSeconds'
  | 'gateConsent'
  | 'reservedFire'
  | 'heldMessage'
  | 'rehearsal'
  | 'automationInstructions'
  | 'routineRecovery'
>

type TurnArgs = [
  data: ConversationTurn,
  target: AgentConversation,
  renderedText: string,
  source: 'agent.thread' | 'agent.resource',
  metadata: MessageMetadata,
]

/** Shared durable delivery path for agent messages and authenticated resource events. */
export async function executeConversationTurn(...args: TurnArgs): Promise<void> {
  await startConversationTurn(...args).then(({ run }) => run)
}

type TurnStart = { status: 'started' | 'queued'; run: Promise<string | undefined> }

/** Ordinary senders keep their two statuses. Only the Trigger executor submits reads fires. */
export async function startConversationTurn(...args: TurnArgs): Promise<TurnStart> {
  const result = await startTriggerOrConversationTurn(...args)

  if (result.status === 'dropped') return { status: 'queued', run: result.run }

  return result
}

export async function startTriggerOrConversationTurn(
  ...[data, target, renderedText, source, metadata]: TurnArgs
): Promise<TurnStart | { status: 'dropped'; run: Promise<undefined> }> {
  const id = data.trigger?.id ?? triggerIdOf({ source, metadata })
  const packageRoutineId =
    id &&
    (await packageRoutineConnections({
      packageRoutineId: id,
      sessionId: data.targetSessionId,
      teamId: data.teamId,
      userId: data.userId,
    }))
      ? id
      : undefined
  const message = {
    ...buildPendingUserMessage({
      renderedText,
      metadata,
      source,
      actorUserId: data.actorUserId ?? data.userId,
    }),
    id: data.messageId,
    ...scheduledFireStamp(data.trigger, data.scheduledFor),
    ...(data.gateConsent ? { gateConsent: data.gateConsent } : {}),
    ...(data.reservedFire ? { reservedFire: data.reservedFire } : {}),
    ...(data.heldMessage ? { heldMessage: data.heldMessage } : {}),
    ...(data.rehearsal ? { rehearsal: data.rehearsal } : {}),
    ...(data.automationInstructions ? { automationInstructions: data.automationInstructions } : {}),
    ...(data.routineRecovery ? { routineRecovery: data.routineRecovery } : {}),
    ...(data.triggerTimeoutSeconds !== undefined
      ? { triggerTimeoutSeconds: data.triggerTimeoutSeconds }
      : {}),
    ...(data.answers ? { answers: data.answers, answerSessionId: data.answerSessionId } : {}),
    ...(data.answerAttachments ? { answerAttachments: data.answerAttachments } : {}),
    ...(data.speaksIn ? { speaksIn: data.speaksIn } : {}),
    ...(data.ownTurn || packageRoutineId ? { ownTurn: true as const } : {}),
    ...(packageRoutineId ? { packageRoutineId } : {}),
  }

  if (!(await admitsDelivery(data, target, message)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  // Also the answer for a redelivery already accepted, not only for a busy target.
  const queued = { status: 'queued' as const, run: Promise.resolve(undefined) }

  if (await hasPendingUserMessage(data.userId, data.targetSessionId, data.messageId)) return queued
  if (
    await agentMessages().findOne(
      { sessionId: data.targetSessionId, userId: data.userId, messageId: data.messageId },
      { projection: { _id: 1 } },
    )
  )
    return queued
  if (data.gateConsent) {
    const result = await claimReadsDelivery(
      message,
      data.trigger?.id,
      target,
      data.targetSessionId,
      () => turnRunner.claimAgentRunForSession(data.userId, data.targetSessionId),
    )

    if ('reason' in result) {
      await recordReadsDrop(data.trigger?.id, message, result.reason)

      return { status: 'dropped', run: Promise.resolve(undefined) }
    }

    return {
      status: 'started',
      run: runTurn(data, target, source, [message]).finally(result.release),
    }
  }
  if (target.botTopicModel) {
    const instance = await topicModelRuntime(data, target.botTopicModel)

    if (instance.provider !== target.agentRuntime || instance.id !== target.runtimeId)
      throw topicModelUnavailable()
  }
  if (data.deferRequeue) {
    return await claimOrDeferTurn(
      () => turnRunner.claimAgentRunForSession(data.userId, data.targetSessionId),
      () => runTurn(data, target, source, [message]),
      data.beforeRun,
    )
  }
  const claim = await turnRunner.claimAgentRunOrEnqueue({
    userId: data.userId,
    sessionId: data.targetSessionId,
    message,
  })

  if (claim.mode === 'dropped')
    throw new AppError(429, 'conversation_queue_unavailable', 'Thread message could not be queued.')
  if (claim.mode === 'queued') return queued

  const run = async (): Promise<string | undefined> => {
    try {
      // A recovered queue already contains this delivery; never append it twice.
      return await runTurn(data, target, source, claim.carried.length ? claim.carried : [message])
    } finally {
      claim.release()
    }
  }

  return { status: 'started', run: run() }
}

type DeliveredTo = Pick<
  ConversationTurn,
  'userId' | 'actorUserId' | 'teamId' | 'targetSessionId'
> & {
  locale?: string
  deferRequeue?: true
}

/** Whether this delivery may reach the target at all: a Bot topic takes only its own kinds. */
export async function admitsDelivery(
  data: DeliveredTo,
  target: AgentConversation,
  message: PendingUserMessage,
): Promise<boolean> {
  return (
    !(target.botTopicOf || message.metadata?.botTopicRelay) ||
    ((await acceptsTopicDeliveries(data, target)) && (await permitsTopicDelivery(target, message)))
  )
}

async function acceptsTopicDeliveries(data: DeliveredTo, target: AgentConversation) {
  return (
    !target.archivedAt &&
    target.sessionId === data.targetSessionId &&
    target.userId === data.userId &&
    target.teamId === data.teamId &&
    (!target.botTopicOf || Boolean(await resolveBotTopicRoot(target)))
  )
}

async function permitsTopicDelivery(
  target: AgentConversation,
  item: PendingUserMessage,
): Promise<boolean> {
  if (item.metadata?.botTopicRelay)
    return (
      item.source === 'agent.thread' &&
      (await mayDeliverBotTopicRelay(target, item.metadata, item.id, item.renderedText))
    )
  // Mexerica (MEP-2961): the person's message that cited this Agent in a project.
  if (target.projectVisit && (await isCitedDelivery(target, item))) return true
  if (!target.botTopicOf || continuesTopicPause(target, item)) return true
  // What goes on with its owner's own turn in the topic.
  if (
    (isLimitNote(item.id) || isAgainNote(item.id)) &&
    item.metadata?.sender.id === LIMIT_SENDER &&
    !item.speaksIn
  )
    return item.actorUserId === target.userId

  return (
    item.source === 'agent.resource' &&
    item.actorUserId === target.userId &&
    item.answerSessionId === target.sessionId &&
    Boolean(item.answers && !item.answers.channelId) &&
    item.metadata?.sender.type === 'system' &&
    item.metadata.sender.id === 'nuphos:decision' &&
    !item.metadata.sourceSessionId &&
    !item.scheduledTriggerId &&
    !item.speaksIn
  )
}

/** Access can end while a teammate's notice waits, so it is asked again as its turn starts. */
const mayStillReply = async (conversation: AgentConversation, userId: string) =>
  Boolean(conversation.teamId && (await getTeamMembership(userId, conversation.teamId))) &&
  (await canReplyIn(conversation, userId))

/**
 * Runs a turn for messages delivered to a conversation, after its history. A
 * thread message it takes and cannot run is reported to its sender.
 */
export async function runTurn(
  data: DeliveredTo & Pick<ConversationTurn, 'trigger' | 'beforeRun'>,
  target: AgentConversation,
  source: string,
  pending: PendingUserMessage[],
): Promise<string | undefined> {
  const given = pending
  let taken = pending
  let started = false
  let lostPrompt: LostPrompt | undefined
  let cutAfterActing = false
  let unmarkRead: Parameters<typeof reportIfRestarted>[2]

  try {
    pending = await liveTriggerMessages(data.targetSessionId, pending)
    pending = await standingPauseNotes(target, pending)
    pending = await standingEmptyReplyNotes(target, pending)
    // Mexerica (MEP-1582): a workflow step cancelled while its wake-up was queued starts no turn.
    pending = await liveWorkflowSteps(pending)
    taken = pending
    if (pending.length === 0) return
    const history = await readTurnHistory(data, pending, source)

    if (!history) throw new Error('Target conversation no longer exists.')
    if (history.conversation.botTopicOf || pending.some((item) => item.metadata?.botTopicRelay)) {
      const current = history.conversation
      const valid = await acceptsTopicDeliveries(data, current)
      const allowed = await Promise.all(
        pending.map(async (item) =>
          !current.botTopicOf && !item.metadata?.botTopicRelay
            ? true
            : valid && (await permitsTopicDelivery(current, item)),
        ),
      )

      pending = pending.filter((_, index) => allowed[index])
      taken = pending
      if (pending.length === 0) return
      if (current.botTopicOf) source = pending[0]!.source
    }
    pending = await filterAutomaticFollowups(history.conversation, history.messages, pending)
    taken = pending
    const { messages: fresh, markRead } = await withChannelPosts(
      data.targetSessionId,
      data.userId,
      pending.filter((message) => !history.answered.has(message.id)),
    )
    const [head, ...rest] = fresh

    taken = fresh
    if (!head) return
    const packageRoutineId = fresh.find((message) => message.packageRoutineId)?.packageRoutineId

    if (packageRoutineId && fresh.length !== 1)
      throw new AppError(409, 'routine_turn_must_run_alone', 'Run this routine in its own turn')
    const publicSearch = fresh.some(({ metadata }) => isPublicSearchNotice(metadata))

    unmarkRead = await markRead()
    const prior = history.messages
      .filter((message) => !fresh.some((entry) => entry.id === message.messageId))
      .map(persistedMessageToUiMessage)
      .filter((message): message is UIMessage => message !== null)

    // A fire a reads check let through is checked once more, as the turn is about to start.
    if (
      head.gateConsent &&
      !(await readsFireStands(head, triggerIdOf(head), history.conversation, data.targetSessionId))
    ) {
      await recordReadsDrop(triggerIdOf(head), head, 'check_not_standing')

      return
    }
    const actor =
      pauseActorOf(fresh) ?? (isTeammateNotice(head, data.userId) ? head.actorUserId! : data.userId)

    if (actor !== data.userId && !(await mayStillReply(history.conversation, actor)))
      throw new AppError(
        403,
        'conversation_read_only',
        'its author can no longer reply in this conversation.',
      )
    let recoveryAccount: Awaited<ReturnType<typeof admitRoutineRecovery>>

    if (head.routineRecovery) {
      const triggerId = triggerIdOf(head)

      if (!triggerId || fresh.length !== 1) return
      recoveryAccount = await admitRoutineRecovery(
        triggerId,
        history.conversation,
        head.routineRecovery,
      )
      if (!recoveryAccount) return
    }
    if (head.gateConsent) await data.beforeRun?.()
    started = true
    const turnStartedAt = new Date()
    const scheduledTriggerId = scheduledTriggerOf(fresh)
    const botTopicQuestionIds = fresh.flatMap(({ metadata }) =>
      metadata?.botTopicRelay?.kind === 'question' ? [metadata.botTopicRelay.questionId] : [],
    )
    const outcome = await turnRunner
      .runAgentForTrigger({
        userId: actor,
        ...(actor === data.userId ? {} : { conversationOwnerUserId: data.userId }),
        teamId: data.teamId,
        sessionId: data.targetSessionId,
        nuphosToken: signNuphosToken(actor, 8 * 60 * 60, data.targetSessionId),
        messages: [
          ...(publicSearch ? [] : prior),
          ...(await Promise.all(
            fresh.map((message) => decisionAnswerMessage(message, history.conversation, actor)),
          )),
        ],
        firstMessage: target.firstMessage,
        source,
        ...(data.locale ? { locale: data.locale } : {}),
        // 'user' adds no Full Access default: a thread took its parent's mode at creation.
        origin:
          source === 'agent.resource' &&
          !history.conversation.botTopicOf &&
          !botTopicQuestionIds.length
            ? 'trigger'
            : 'user',
        ...(history.conversation.botTopicOf ? { botTopicDelivery: true } : {}),
        ...(botTopicQuestionIds.length ? { botTopicQuestionIds } : {}),
        scheduledTriggerId,
        automationId: automationOf(fresh),
        automationInstructions: instructionsOf(fresh),
        ...(packageRoutineId ? { packageRoutineId } : {}),
        ...(recoveryAccount ? { recoveryAccount } : {}),
        rehearsal: rehearsalOf(fresh),
        ...(head.triggerTimeoutSeconds !== undefined
          ? { triggerTimeoutSeconds: head.triggerTimeoutSeconds }
          : {}),
        // The channels this turn answers, where a question was answered too: they show it typing.
        channelIds: fresh.flatMap((m) => channelIdOf(m) ?? speaksInOf(m) ?? []),
        ...(fresh.every((message) => channelIdOf(message)) ? { channelWoken: true } : {}),
        clientResendsRefusal: !publicSearch,
        onPromptLost: (prompt) => {
          lostPrompt = prompt
        },
        onCutAfterActing: () => {
          cutAfterActing = true
        },
        ...(!publicSearch && waitsForUsage(fresh) ? { waitsOutUsage: true } : {}),
        ...(publicSearch ? {} : { startedBy: head, startedWith: rest.length }),
        ...(data.trigger ? { trigger: data.trigger } : {}),
      })
      .catch(async (error: unknown) => {
        // A fire a reads check let through is never parked in the shared queue to be tried again.
        if (head.gateConsent) throw error
        // What goes on with it already waits in the queue, and the posts it read stay read.
        if (continuesAfterLimit(error)) {
          taken = []
          // One answered again by itself did not fail to answer.
          if (answersAgain(error)) return null
          for (const channelId of new Set(
            fresh.flatMap((m) => channelIdOf(m) ?? speaksInOf(m) ?? []),
          ))
            await noteReplyFailed(channelId, data.targetSessionId, error)

          return null
        }
        if (error instanceof CannotContinueError && head.speaksIn)
          await noteReplyFailed(head.speaksIn, data.targetSessionId, error)
        const offline = reconnecting(error, head)
        const draining = error instanceof AppError && error.code === 'server_draining'
        const limited = waitsForUsage(fresh) && outOfUsageUntilReset(error)
        // Only an unbroken run of offline tries counts; out of usage waits for its reset.
        const offlineSince = offline ? (head.offlineSince ?? new Date().toISOString()) : undefined
        // A fallback list may have moved the conversation meanwhile: that wait was the old agent's.
        const moved =
          limited &&
          (await getConversationBySessionId(data.targetSessionId))?.runtimeId !== target.runtimeId
        const usage = limited &&
          !moved && {
            until: await usageResetsAtOf(target).catch((): undefined => undefined),
          }

        if (!offline && !draining && !limited && !refusedForNow(error)) throw error
        taken = []
        await unmarkRead?.()
        if (data.deferRequeue) throwDeferredRefusal(error, usage ? usage.until : undefined)
        await requeueTurnQueue(data.userId, data.targetSessionId, rest, head, {
          usage,
          memory: refusedForMemory(error),
          offlineSince,
        })
        // A channel that woke it says why, once per post, however often it retries.
        if (limited)
          for (const channelId of new Set(fresh.flatMap((m) => channelIdOf(m) ?? [])))
            await noteReplyFailed(channelId, data.targetSessionId, error)

        return null
      })

    if (!outcome) return
    if (source === 'agent.thread')
      await noteQuoteEnd(
        data,
        fresh.map(({ id }) => id),
        outcome.ranToEnd && outcome.finishReason === 'stop' ? 'completed' : 'uncertain',
      )
    await noteIfComputerDropped(outcome.finishReason, fresh.map(channelIdOf), target.sessionId)
    if (outcome.status === 'failed')
      throw new Error('Thread run failed; inspect the target conversation.')
    if (publicSearch) return outcome.finishReason
    await settleNewsRuns(data.targetSessionId, fresh, outcome)
    const lost = outcome.finishReason?.startsWith('connection-lost')

    // A lost turn's fires started now; their slots wait for the restart check (reportIfRestarted).
    await (lost ? recordFiresStarted(fresh) : recordFiresRan(fresh))
    if (outcome.ranToEnd && outcome.finishReason === 'stop') {
      await recordGoodRuns(fresh)
      if (outcome.noNews === undefined) await enqueueCompletedSlots(target.sessionId, fresh)
    } else if (outcome.finishReason?.includes('connection-lost'))
      void recordLateGoodRuns(data, fresh)
    await remindUnanswered(target, fresh, outcome.finishReason, startConversationTurn)
    if (lost)
      void reportIfRestarted(data, fresh, unmarkRead, outcome.finishReason !== 'connection-lost', {
        reportUndelivered,
        lost: lostPrompt,
        acted: cutAfterActing,
      })
    else if (outcome.finishReason === 'local-connection-lost')
      void sendAgainIfUndelivered(data, fresh, unmarkRead, lostPrompt)
    else if (outcome.status === 'completed' && !botTopicQuestionIds.length)
      scheduleIdleWarmCompactionAfterTurn({
        sessionId: data.targetSessionId,
        userId: data.userId,
        teamId: data.teamId,
        turnId: head.id,
        lastTurnText: head.renderedText,
        turnStartedAt,
        source,
      })

    return outcome.finishReason
  } catch (error) {
    if (error instanceof TurnRequeueDeferredError) throw error
    await settleNewsRuns(data.targetSessionId, taken, { failed: true })
    // Posts an agent acted on stay read: unread, they would wake it again.
    if (!mustNotRunAgain(error)) await unmarkRead?.()
    await reportUndelivered(
      data,
      await keepAnswersThatWait(target, taken, error),
      `${undeliveredLead(source, started, error)}: ${failureLine(error)}`,
      error,
    )
    throw error
  } finally {
    heldOver(data.userId, data.targetSessionId, given)
  }
}

/**
 * The one rule for an accepted message: it runs as a turn of its target, or its
 * sender is told, once, that it did not. A thread message is answered in its
 * sender's thread; a person's send stays in the conversation, with the reason;
 * a channel's wake notice is a line in that channel; a Trigger's fire is
 * recorded on the Trigger, which has no sender to tell.
 */
export async function reportUndelivered(
  data: Omit<DeliveredTo, 'teamId'> & { teamId?: string },
  messages: readonly PendingUserMessage[],
  reason: string,
  error?: unknown,
): Promise<void> {
  heldOver(data.userId, data.targetSessionId, messages)
  await recordFailedFires(error, messages)
  await noteItemJobFailed(
    data.targetSessionId,
    messages.map(({ id }) => id),
  )
  for (const message of messages) {
    const senderId = message.metadata?.sourceSessionId

    await keepUndelivered(data, message, reason, error, messages.some(usageTriesSpent))
    if (message.source === 'mcp') await keepUnrunAsk(data, message, reason)
    // Only an agent's message is answered. The answer is Nuphos's own notice,
    // never an agent's, so it is never reported back: threads cannot ping-pong.
    if (message.source !== 'agent.thread' || !senderId || message.metadata?.botTopicRelay) continue
    const failed = (error: unknown) => {
      logError('agent.thread.undelivered_report_failed', error, {
        session_id: data.targetSessionId,
        source_session_id: senderId,
        message_id: message.id,
      })
    }

    try {
      const sender = await getConversationBySessionId(senderId)

      // The same owner and team the delivery was authorized for; an archived one is restored.
      if (
        sender?.userId !== data.userId ||
        !sender.teamId ||
        (data.teamId && sender.teamId !== data.teamId)
      )
        continue
      const excerpt = message.renderedText.slice(0, 200)
      const notice = `Your message to thread ${data.targetSessionId} ${reason} It began: "${excerpt}". Check that thread before resending anything, since work may be partly done. If its agent is unavailable, move it to a running agent (update_task runtimeId) first.`
      // Not awaited: this turn still holds its own target, and the sender may be busy.
      const { run } = await startConversationTurn(
        {
          ...data,
          teamId: sender.teamId,
          targetSessionId: senderId,
          messageId: randomUUID(),
          locale: data.locale ?? 'en',
        },
        sender,
        notice,
        'agent.resource',
        {
          ...systemSender(
            'nuphos',
            'Nuphos',
            `/teams/${sender.teamId}/agent/${data.targetSessionId}`,
          ),
          ...undeliveredMark(reason, message.id),
        },
      )

      run.catch(failed)
    } catch (error) {
      failed(error)
    }
  }
}
