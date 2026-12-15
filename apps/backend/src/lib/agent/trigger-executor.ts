import { createHash, randomUUID } from 'node:crypto'

import { runtimeTurnActive } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { withRedisLogContext } from '@/lib/redis-op-log'
import { assertReadOnlyTriggerAvailable } from '@/mexerica/trigger-read-only'

import { postChannelMessage } from './channel-chat'
import { startConversationTurn } from './conversation-turn'
import { systemSender } from './message-metadata'
import { claimSessionRun } from './run-admission'
import { isRetiredTriggerShape } from './trigger-db'
import { beginTriggerExecution, setTriggerExecution } from './trigger-executions'
import { resolveExecutionAuthorization } from './trigger-executor-authorization'
import { readReportedStatus, resolveMessageTemplate } from './trigger-executor-context'
import { TRIGGER_SENDER_PREFIX, recordTriggerRan } from './trigger-missed-runs'

import type { ConversationTriggerRunKind } from './conversation-trigger-run'
import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { AgentTrigger } from './trigger-db'
import type { TriggerTurnContext } from './trigger-executions'

export { resolveMessageTemplate } from './trigger-executor-context'

type TriggerFireOptions = {
  /**
   * How this fire came about. Required — only the caller knows, and the run
   * list on the Trigger page exists to tell a scheduled fire apart from a
   * webhook and from someone pressing Run now. Defaulting it here would
   * mislabel runs silently.
   */
  runKind: ConversationTriggerRunKind
  deliveryId?: string
  /** Stable per fire (the BullMQ job id), so a redelivered fire is not delivered twice. */
  fireId?: string
  deliveryCount?: number
  deliveryIds?: string[]
}

export type TriggerFireResult = {
  sessionId: string
  fireId: string
} & (
  | { status: 'started' | 'queued'; run: Promise<unknown> }
  | { status: 'skipped'; reason: 'active_turn' }
)

export async function executeTrigger(
  trigger: AgentTrigger,
  webhookPayload: unknown,
  options: TriggerFireOptions,
): Promise<TriggerFireResult> {
  const result = await fireTrigger(trigger, webhookPayload, options)

  if (result.status !== 'skipped') await result.run

  return result
}

/** Resolves after admission. An accepted turn can still be waiting in the FIFO. */
export async function fireTrigger(
  trigger: AgentTrigger,
  webhookPayload: unknown,
  options: TriggerFireOptions,
): Promise<TriggerFireResult> {
  if (!trigger._id) throw new Error('Cannot execute a trigger without an id')
  if (isRetiredTriggerShape(trigger)) {
    throw new Error(`Trigger ${trigger._id.toHexString()} is a retired database alert`)
  }
  const triggerId = trigger._id.toHexString()
  const { target } = await resolveExecutionAuthorization(trigger)
  const fireId = options.fireId ?? randomUUID()
  const sessionId = target.sessionId
  const identity = { sessionId, fireId }
  const skipped = { ...identity, status: 'skipped', reason: 'active_turn' } as const
  const stamp: TriggerTurnContext = {
    id: triggerId,
    kind: options.runKind,
    fireId,
    configRevision: trigger.configRevision ?? 0,
    readOnly: trigger.readOnly === true,
    ...(options.runKind === 'manual' && !trigger.enabled ? { allowDisabled: true as const } : {}),
  }
  const previous = await beginTriggerExecution(trigger, sessionId, stamp, {
    count: options.deliveryCount,
    ids: options.deliveryIds,
  })

  if (previous === 'skipped') return skipped
  if (previous !== 'new')
    return {
      ...identity,
      status: previous === 'queued' ? 'queued' : 'started',
      run: Promise.resolve(),
    }

  const reportedStatus = readReportedStatus(webhookPayload)
  const context = templateContext(trigger, triggerId, webhookPayload, options, reportedStatus)
  let result: Awaited<ReturnType<typeof deliverToTargetSession>>

  try {
    if (stamp.readOnly) assertReadOnlyTriggerAvailable(target.kind)
    result = await deliverToTargetSession(
      trigger,
      target,
      resolveMessageTemplate(trigger.messageTemplate, context),
      stamp,
    )
  } catch (error) {
    await setTriggerExecution(stamp, 'failed', {
      errorCode: error instanceof AppError ? error.code : 'delivery_failed',
    })
    throw error
  }

  if (result.status === 'skipped') {
    await setTriggerExecution(stamp, 'skipped')

    return skipped
  }
  if (result.status === 'queued') await setTriggerExecution(stamp, 'queued')

  return { ...identity, ...result }
}

/** A fire is the Trigger speaking, never the owner: shown and attributed as such. */
function triggerMetadata(trigger: AgentTrigger): MessageMetadata {
  const triggerId = trigger._id!.toHexString()

  return systemSender(
    `${TRIGGER_SENDER_PREFIX}${triggerId}`,
    trigger.name,
    `/teams/${trigger.teamId}/triggers/${triggerId}`,
  )
}

/**
 * Wakes the bound session the way a GitHub event does. A busy session parks the
 * message until its turn releases, and identical parked fires coalesce.
 */
async function deliverToTargetSession(
  trigger: AgentTrigger,
  target: AgentConversation,
  text: string,
  stamp: TriggerTurnContext,
): ReturnType<typeof startConversationTurn> {
  const triggerId = trigger._id!.toHexString()
  const { sessionId } = target

  const messageId = createHash('sha256').update(`${triggerId}:${stamp.fireId}`).digest('hex')

  if (target.kind === 'channel') {
    const claim =
      trigger.overlapPolicy === 'skip' ? await claimSessionRun(target.userId, sessionId) : null

    if (claim?.mode === 'busy') return { status: 'skipped', run: Promise.resolve(undefined) }
    if (claim?.mode === 'coordination_unavailable')
      throw new AppError(
        503,
        'trigger_admission_unavailable',
        'Shared turn admission is unavailable.',
      )
    try {
      await postChannelMessage(target, { id: messageId, text, metadata: triggerMetadata(trigger) })
      await recordTriggerRan(triggerId)
      await setTriggerExecution(stamp, 'completed')

      return { status: 'started', run: Promise.resolve(undefined) }
    } finally {
      if (claim?.mode === 'acquired') claim.release()
    }
  }

  // The turn records the run once it has run (runTurn), which may be later, from the queue.
  // A Redis op that fails during it names this session and route.
  return withRedisLogContext({ session_id: sessionId, route: 'agent.resource' }, () =>
    startConversationTurn(
      {
        userId: target.userId,
        // resolveExecutionAuthorization paused the Trigger unless this is its team.
        teamId: target.teamId!,
        targetSessionId: sessionId,
        messageId,
        locale: target.metadata?.locale ?? 'en-US',
        trigger: stamp,
        overlapPolicy: trigger.overlapPolicy,
        runtimeBusy: () =>
          target.claudeCodePreview
            ? conversationExecutionState(target).then(runtimeTurnActive)
            : Promise.resolve(false),
      },
      target,
      text,
      'agent.resource',
      triggerMetadata(trigger),
    ),
  )
}

/**
 * Stable template context: `trigger.*` is always present; `payload.*` is the
 * webhook body (or undefined for cron). This way `{{payload.foo}}` resolves
 * for webhook triggers and templates don't have to special-case the source.
 */
function templateContext(
  trigger: AgentTrigger,
  triggerId: string,
  webhookPayload: unknown,
  options: TriggerFireOptions,
  reportedStatus: ReturnType<typeof readReportedStatus>,
) {
  return {
    trigger: {
      id: triggerId,
      name: trigger.name,
      firedAt: new Date().toISOString(),
      ...(options.deliveryId ? { deliveryId: options.deliveryId } : {}),
      ...(reportedStatus ? { reportedStatus } : {}),
    },
    ...(webhookPayload !== undefined ? { payload: webhookPayload } : {}),
  }
}
