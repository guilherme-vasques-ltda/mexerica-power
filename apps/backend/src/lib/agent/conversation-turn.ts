// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { outOfUsageUntilReset, refusedForNow } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity'
import { assertReadOnlyTriggerAvailable } from '@/mexerica/trigger-read-only'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import { channelIdOf, remindUnanswered, withChannelPosts } from './channel-wake'
import { reportDeliveryFailure, reportIfRestarted } from './conversation-delivery-report'
import { agentMessages } from './db'
import { buildPendingUserMessage, hasPendingUserMessage, speaksInOf } from './pending-messages'
import { requeuePendingAtHead } from './pending-queue'
import { noteIfComputerDropped, noteReplyFailed, usageResetsAtOf } from './reply-failed'
import { requeueTurnQueue } from './session-released'
import { setTriggerExecutions } from './trigger-executions'
import { recordFiresRan } from './trigger-missed-runs'
import { liveTriggerMessages, refreshTriggerPolicies, scheduledTriggerOf } from './trigger-pending'
import { readTurnHistory } from './turn-history'
import { reconnecting, undeliveredLead } from './turn-offline'
import { turnRunner } from './turn-runner'
import { failureLine, keepAnswersThatWait } from './waiting-answers'

import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { PendingUserMessage } from './pending-messages'
import type { TriggerOverlapPolicy } from './trigger-db-types'
import type { TriggerTurnContext } from './trigger-executions'
import type { UIMessage } from 'ai'

type ConversationTurn = {
  userId: string
  teamId: string
  targetSessionId: string
  messageId: string
  locale: string
  /** The Trigger fire this turn answers, when it came from one. */
  trigger?: TriggerTurnContext
  overlapPolicy?: TriggerOverlapPolicy
  runtimeBusy?: () => Promise<boolean>
  // `answers`: the question this message answers, when it carries a person's answer to one.
} & Pick<PendingUserMessage, 'answers' | 'speaksIn'>

type TurnArgs = [
  data: ConversationTurn,
  target: AgentConversation,
  renderedText: string,
  source: 'agent.thread' | 'agent.resource',
  metadata: MessageMetadata,
]

/** Shared durable delivery path for agent messages and authenticated resource events. */
export async function executeConversationTurn(...args: TurnArgs): Promise<void> {
  const outcome = await startConversationTurn(...args)

  if (outcome.status !== 'skipped') await outcome.run
}

type ConversationTurnResult =
  | { status: 'started' | 'queued'; run: Promise<string | undefined> }
  | { status: 'skipped'; run: Promise<undefined> }

const SKIPPED = { status: 'skipped', run: Promise.resolve(undefined) } as const

/** Queued messages run together across senders. App sends always run alone. */
export async function startConversationTurn(
  ...[data, target, renderedText, source, metadata]: TurnArgs
): Promise<ConversationTurnResult> {
  const queued = { status: 'queued' as const, run: Promise.resolve(undefined) }

  if (await hasPendingUserMessage(data.userId, data.targetSessionId, data.messageId)) return queued

  if (
    await agentMessages().findOne(
      { sessionId: data.targetSessionId, userId: data.userId, messageId: data.messageId },
      { projection: { _id: 1 } },
    )
  )
    return queued
  const message = {
    ...buildPendingUserMessage({ renderedText, metadata, source, actorUserId: data.userId }),
    id: data.messageId,
    ...(data.trigger ? { triggerContexts: [data.trigger] } : {}),
    ...(data.trigger?.kind === 'scheduled' ? { scheduledTriggerId: data.trigger.id } : {}),
    ...(data.answers ? { answers: data.answers } : {}),
    ...(data.speaksIn ? { speaksIn: data.speaksIn } : {}),
  }
  const claim = await turnRunner.claimAgentRunOrEnqueue({
    userId: data.userId,
    sessionId: data.targetSessionId,
    message,
    overlapPolicy: data.overlapPolicy,
    runtimeBusy: data.runtimeBusy,
  })

  if (claim.mode === 'skipped') return SKIPPED

  if (claim.mode === 'dropped')
    throw new AppError(429, 'conversation_queue_unavailable', 'Thread message could not be queued.')
  if (claim.mode === 'queued') return queued

  const awaitAdmission = data.overlapPolicy === 'skip'
  const admitted = Promise.withResolvers<void>()
  const run = async (): Promise<string | undefined> => {
    try {
      return await runTurn(
        data,
        target,
        source,
        claim.carried.length ? claim.carried : [message],
        awaitAdmission ? admitted.resolve : undefined,
      )
    } finally {
      claim.release()
    }
  }

  const execution = run()

  if (awaitAdmission) {
    const result = await Promise.race([
      admitted.promise.then(() => 'admitted' as const),
      execution.then(() => 'settled' as const),
    ]).catch((error: unknown) => {
      if (isTriggerOverlap(error)) return SKIPPED
      throw error
    })

    if (result === SKIPPED) return SKIPPED
    if (result === 'settled') return { status: 'queued', run: execution }
  }

  return { status: 'started', run: execution }
}

const isTriggerOverlap = (error: unknown) =>
  error instanceof AppError && error.code === 'trigger_overlap_active_turn'

export type DeliveredTo = Pick<ConversationTurn, 'userId' | 'teamId' | 'targetSessionId'> & {
  locale?: string
}

/**
 * Runs a turn for messages delivered to a conversation, after its history. A
 * thread message it takes and cannot run is reported to its sender.
 */
export async function runTurn(
  data: DeliveredTo,
  target: AgentConversation,
  source: string,
  pending: PendingUserMessage[],
  onAdmission?: () => void,
): Promise<string | undefined> {
  let taken = pending
  let started = false
  let unmarkRead: ((cutOff?: PendingUserMessage[]) => Promise<PendingUserMessage[]>) | undefined

  try {
    pending = await liveTriggerMessages(data.targetSessionId, pending)
    taken = pending
    pending = await refreshTriggerPolicies(data.targetSessionId, pending)
    taken = pending
    const isolated = pending.findIndex((message) => message.triggerReadOnly)
    const end = isolated === 0 ? 1 : isolated

    if (end > 0 && end < pending.length) {
      // A policy can tighten while a batch waits. Return the rest without
      // charging it as a retry or consuming unrelated input in the restricted turn.
      await requeuePendingAtHead(data.userId, data.targetSessionId, pending.slice(end))
      pending = pending.slice(0, end)
      taken = pending
    }
    if (pending.length === 0) return
    const fires = pending.flatMap((message) => message.triggerContexts ?? [])
    const readOnly = pending.some((message) => message.triggerReadOnly)

    if (readOnly) assertReadOnlyTriggerAvailable(target.kind)

    const markRunning = () => setTriggerExecutions(pending, 'running', { readOnly })

    if (!onAdmission) await markRunning()
    const history = await readTurnHistory(data, pending, source)

    if (!history) throw new Error('Target conversation no longer exists.')
    const { messages: fresh, markRead } = await withChannelPosts(
      data.targetSessionId,
      data.userId,
      pending.filter((message) => !history.answered.has(message.id)),
    )
    const [head, ...rest] = fresh

    taken = fresh
    if (!head) {
      await setTriggerExecutions(pending, 'completed')

      return
    }
    unmarkRead = await markRead()
    const prior = history.messages
      .filter((message) => !fresh.some((entry) => entry.id === message.messageId))
      .map(persistedMessageToUiMessage)
      .filter((message): message is UIMessage => message !== null)

    started = true
    const outcome = await turnRunner
      .runAgentForTrigger({
        userId: data.userId,
        teamId: data.teamId,
        sessionId: data.targetSessionId,
        nuphosToken: signNuphosToken(data.userId, 8 * 60 * 60),
        messages: [
          ...prior,
          ...fresh.map((message): UIMessage => ({
            id: message.id,
            role: 'user',
            metadata: message.metadata,
            parts: [{ type: 'text', text: message.renderedText }],
          })),
        ],
        firstMessage: target.firstMessage,
        source,
        ...(data.locale ? { locale: data.locale } : {}),
        // 'user' adds no Full Access default: a thread took its parent's mode at creation.
        origin: source === 'agent.resource' ? 'trigger' : 'user',
        scheduledTriggerId: scheduledTriggerOf(fresh),
        // The channels this turn answers, where a question was answered too: they show it typing.
        channelIds: fresh.flatMap((m) => channelIdOf(m) ?? speaksInOf(m) ?? []),
        ...(fresh.every((message) => channelIdOf(message)) ? { channelWoken: true } : {}),
        clientResendsRefusal: true,
        // An answer keeps its own wait, with its question (#3055).
        ...(fresh.some((message) => message.answers) ? {} : { waitsOutUsage: true }),
        ...(fires[0]
          ? { trigger: { id: fires[0].id, kind: fires[0].kind, fireId: fires[0].fireId } }
          : {}),
        ...(readOnly ? { readOnly } : {}),
        ...(onAdmission
          ? {
              onAdmission: async () => {
                await markRunning()
                onAdmission()
              },
            }
          : {}),
      })
      .catch(async (error: unknown) => {
        if (isTriggerOverlap(error)) throw error
        const offline = reconnecting(error, head)
        const draining = error instanceof AppError && error.code === 'server_draining'
        const limited = outOfUsageUntilReset(error) && !fresh.some((message) => message.answers)
        // Only an unbroken run of offline tries counts; out of usage waits for its reset.
        const offlineSince = offline ? (head.offlineSince ?? new Date().toISOString()) : undefined
        const requeued = { ...head, offlineSince }
        const usage = limited && {
          until: await usageResetsAtOf(target).catch((): undefined => undefined),
        }

        if (!offline && !draining && !limited && !refusedForNow(error)) throw error
        taken = []
        await unmarkRead?.()
        await setTriggerExecutions(fresh, 'queued', { retry: true })
        await requeueTurnQueue(data.userId, data.targetSessionId, rest, requeued, usage)
        // A channel that woke it says why, once per post, however often it retries.
        if (limited)
          for (const channelId of new Set(fresh.flatMap((m) => channelIdOf(m) ?? [])))
            await noteReplyFailed(channelId, data.targetSessionId, error)

        return null
      })

    if (!outcome) return
    await noteIfComputerDropped(outcome.finishReason, fresh.map(channelIdOf), target.sessionId)
    if (outcome.status === 'failed')
      throw new Error('Thread run failed; inspect the target conversation.')
    if (!outcome.finishReason?.includes('connection-lost'))
      await setTriggerExecutions(fresh, 'completed')
    await recordFiresRan(fresh)
    await remindUnanswered(target, fresh, outcome.finishReason, startConversationTurn)
    if (outcome.finishReason?.startsWith('connection-lost'))
      void reportIfRestarted(reportUndelivered, data, fresh, unmarkRead, outcome.finishReason)

    return outcome.finishReason
  } catch (error) {
    await unmarkRead?.()
    if (isTriggerOverlap(error)) throw error
    await reportUndelivered(
      data,
      await keepAnswersThatWait(target, taken, error),
      `${undeliveredLead(source, started, error)}: ${failureLine(error)}`,
      error,
    )
    throw error
  }
}

export const reportUndelivered = reportDeliveryFailure.bind(undefined, startConversationTurn)
