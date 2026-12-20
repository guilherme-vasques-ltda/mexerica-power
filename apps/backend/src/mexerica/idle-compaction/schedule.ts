// Idle warm compaction scheduling (MEP-1208): resolves recurring schedules and
// latest turn context, evaluates policy guards, and persists/cancels intents.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { turnRunner } from '@/lib/agent/turn-runner'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { CRON_TIME_ZONE, parseUtcCron } from '@/lib/cron'
import { logError, logEvent } from '@/lib/observability'
import { loops } from '@/mexerica/loops/store'

import { evaluateIdleWarmCompaction, IDLE_COMPACTION_SOURCE, isCompactCommandText } from './policy'
import { cancelPendingCompactions, enqueueIdleCompaction } from './store'

import type { IdleCompactionSource } from './store'

export { IDLE_COMPACTION_SOURCE } from './policy'

export type RecurringNextRun = {
  source: IdleCompactionSource
  sourceId: string
  nextScheduledRunAt: Date
}

export type LatestTurnContext = {
  contextTokens: number
  rawUsage?: Record<string, unknown>
}

export type ScheduleIdleCompactionParams = {
  sessionId: string
  userId: string
  teamId?: string
  turnId: string
  lastTurnText?: string
  turnStartedAt?: Date
  lastTurnCompletedAt?: Date
  scheduledTriggerId?: string
  source?: string
  now?: Date
}

function nextCronDate(
  cronExpression: string,
  timeZone: string | undefined,
  sessionId: string,
  triggerId: string,
  now: Date,
): Date | null {
  try {
    const next = parseUtcCron(cronExpression, now, timeZone ?? CRON_TIME_ZONE)
      .next()
      .toDate()

    return next.getTime() > now.getTime() ? next : null
  } catch (error) {
    logError('mexerica.idle_compaction.cron_parse_failed', error, {
      session_id: sessionId,
      trigger_id: triggerId,
    })

    return null
  }
}

export async function resolveRecurringNextRun(
  sessionId: string,
  scheduledTriggerId: string | undefined,
  now = new Date(),
): Promise<RecurringNextRun | null> {
  if (scheduledTriggerId && ObjectId.isValid(scheduledTriggerId)) {
    const trigger = await agentTriggers().findOne({
      _id: new ObjectId(scheduledTriggerId),
      enabled: true,
      triggerType: 'cron',
      targetSessionId: sessionId,
    })

    if (
      trigger?.cronExpression &&
      (!trigger.expiresAt || trigger.expiresAt.getTime() > now.getTime())
    ) {
      const next = nextCronDate(
        trigger.cronExpression,
        trigger.timeZone,
        sessionId,
        scheduledTriggerId,
        now,
      )

      if (next)
        return { source: 'cron_trigger', sourceId: scheduledTriggerId, nextScheduledRunAt: next }
    }
  }

  // Fallback for cron-bound sessions when a turn carried multiple messages or a human spoke last.
  const cronTriggers = await agentTriggers()
    .find({ enabled: true, triggerType: 'cron', targetSessionId: sessionId })
    .limit(20)
    .toArray()
  let earliestCron: RecurringNextRun | null = null

  for (const trigger of cronTriggers) {
    if (!trigger._id || !trigger.cronExpression) continue
    if (trigger.expiresAt && trigger.expiresAt.getTime() <= now.getTime()) continue
    const triggerId = trigger._id.toHexString()
    const next = nextCronDate(trigger.cronExpression, trigger.timeZone, sessionId, triggerId, now)

    if (next && (!earliestCron || next.getTime() < earliestCron.nextScheduledRunAt.getTime())) {
      earliestCron = { source: 'cron_trigger', sourceId: triggerId, nextScheduledRunAt: next }
    }
  }
  if (earliestCron) return earliestCron

  const activeLoop = await loops().findOne(
    { sessionId, status: 'active', nextCheckAt: { $gt: now } },
    { sort: { nextCheckAt: 1 } },
  )

  if (activeLoop?.nextCheckAt) {
    return {
      source: 'loop',
      sourceId: activeLoop._id.toHexString(),
      nextScheduledRunAt: activeLoop.nextCheckAt,
    }
  }

  return null
}

/**
 * Reads the latest single-step prompt size (`kind: 'step_total'`). Never sums across steps
 * (`turn_total`) or falls back to `totalTokens`, which would misrepresent context occupancy.
 */
export async function resolveLatestTurnContext(
  sessionId: string,
  userId: string,
  turnStartedAt?: Date,
): Promise<LatestTurnContext> {
  const filter = {
    sessionId,
    userId,
    kind: 'step_total' as const,
    ...(turnStartedAt ? { createdAt: { $gte: turnStartedAt } } : {}),
  }
  const latest = await agentTokenUsage().findOne(filter, { sort: { createdAt: -1 } })
  const contextTokens = latest?.tokens.inputTokens ?? 0

  return { contextTokens, ...(latest?.rawUsage ? { rawUsage: latest.rawUsage } : {}) }
}

export async function maybeScheduleIdleWarmCompaction(
  params: ScheduleIdleCompactionParams,
): Promise<{ scheduled: boolean; reason: string }> {
  if (!config.mexericaIdleWarmCompaction) return { scheduled: false, reason: 'disabled' }
  if (
    params.source === IDLE_COMPACTION_SOURCE ||
    params.turnId.startsWith('idle-compact:') ||
    isCompactCommandText(params.lastTurnText)
  ) {
    return { scheduled: false, reason: 'last_turn_was_compact' }
  }

  const now = params.now ?? new Date()
  const completedAt = params.lastTurnCompletedAt ?? now
  const conversation = await getConversationBySessionId(params.sessionId)

  if (!conversation) return { scheduled: false, reason: 'conversation_missing' }
  const provider = runtimeProvider(conversation.agentRuntime)

  if (provider !== 'claude-code') return { scheduled: false, reason: 'unsupported_provider' }
  if (conversation.archivedAt) return { scheduled: false, reason: 'conversation_archived' }

  const recurring = await resolveRecurringNextRun(params.sessionId, params.scheduledTriggerId, now)

  if (!recurring) return { scheduled: false, reason: 'not_recurring_same_session' }

  const usage = await resolveLatestTurnContext(
    params.sessionId,
    params.userId,
    params.turnStartedAt,
  )
  const decision = evaluateIdleWarmCompaction({
    enabled: config.mexericaIdleWarmCompaction,
    provider,
    archived: Boolean(conversation.archivedAt),
    lastTurnText: params.lastTurnText,
    isRecurringSameSession: true,
    nextScheduledRunAt: recurring.nextScheduledRunAt,
    contextTokens: usage.contextTokens,
    lastTurnCompletedAt: completedAt,
    now,
    rawUsage: usage.rawUsage,
  })

  if (decision.action === 'skip') return { scheduled: false, reason: decision.reason }

  // Guard against a new turn/message arriving while we were reading metadata above.
  const [active, queued] = await Promise.all([
    turnRunner.hasActiveAgentRunForSession(params.userId, params.sessionId).catch(() => false),
    hasQueuedTranscriptMessage(params.userId, params.sessionId).catch(() => false),
  ])

  if (active || queued) return { scheduled: false, reason: 'session_busy' }

  const result = await enqueueIdleCompaction({
    sessionId: params.sessionId,
    userId: params.userId,
    ...(params.teamId ? { teamId: params.teamId } : {}),
    turnId: params.turnId,
    source: recurring.source,
    sourceId: recurring.sourceId,
    compactAt: decision.compactAt,
    deadlineAt: decision.deadlineAt,
    expiresAt: decision.expiresAt,
    nextScheduledRunAt: recurring.nextScheduledRunAt,
    contextTokens: usage.contextTokens,
    ttlMs: decision.ttlMs,
    ...(conversation.activitySeq !== undefined
      ? { expectedActivitySeq: conversation.activitySeq }
      : {}),
    reason: decision.reason,
    createdAt: now,
    updatedAt: now,
  })

  if (!result.inserted) return { scheduled: false, reason: 'already_compacted' }
  logEvent('info', 'mexerica.idle_compaction.scheduled', {
    session_id: params.sessionId,
    turn_id: params.turnId,
    source: recurring.source,
    compact_at: decision.compactAt.toISOString(),
    deadline_at: decision.deadlineAt.toISOString(),
    expires_at: decision.expiresAt.toISOString(),
    context_tokens: usage.contextTokens,
    ttl_ms: decision.ttlMs,
  })

  return { scheduled: true, reason: decision.reason }
}

/** Fire-and-forget entry point for `runTurn`; never throws into the conversation turn path. */
export function scheduleIdleWarmCompactionAfterTurn(params: ScheduleIdleCompactionParams): void {
  void maybeScheduleIdleWarmCompaction(params).catch((error: unknown) => {
    logError('mexerica.idle_compaction.schedule_failed', error, {
      session_id: params.sessionId,
      turn_id: params.turnId,
    })
  })
}

export async function cancelIdleCompactionForSession(
  sessionId: string,
  reason: string,
  now = new Date(),
): Promise<void> {
  if (!config.mexericaIdleWarmCompaction) return
  try {
    await cancelPendingCompactions(sessionId, reason, now)
  } catch (error) {
    logError('mexerica.idle_compaction.cancel_failed', error, { session_id: sessionId, reason })
  }
}
