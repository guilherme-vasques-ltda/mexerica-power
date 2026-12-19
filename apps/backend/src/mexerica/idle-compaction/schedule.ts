// Idle warm compaction scheduling (MEP-1208): resolves recurring schedules and
// latest turn context, evaluates policy guards, and persists/cancels intents.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { CRON_TIME_ZONE, parseUtcCron } from '@/lib/cron'
import { logError, logEvent } from '@/lib/observability'
import { loops } from '@/mexerica/loops/store'

import { evaluateIdleWarmCompaction, isCompactCommandText } from './policy'
import { cancelPendingCompactions, enqueueIdleCompaction } from './store'

import type { IdleCompactionSource } from './store'

export const IDLE_COMPACTION_SOURCE = 'mexerica.idle_compaction'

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
  lastTurnCompletedAt?: Date
  scheduledTriggerId?: string
  source?: string
  now?: Date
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
      trigger &&
      trigger.cronExpression &&
      (!trigger.expiresAt || trigger.expiresAt.getTime() > now.getTime())
    ) {
      try {
        const nextScheduledRunAt = parseUtcCron(
          trigger.cronExpression,
          now,
          trigger.timeZone ?? CRON_TIME_ZONE,
        )
          .next()
          .toDate()

        if (nextScheduledRunAt.getTime() > now.getTime()) {
          return { source: 'cron_trigger', sourceId: scheduledTriggerId, nextScheduledRunAt }
        }
      } catch (error) {
        logError('mexerica.idle_compaction.cron_parse_failed', error, {
          session_id: sessionId,
          trigger_id: scheduledTriggerId,
        })
      }
    }
  }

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

export async function resolveLatestTurnContext(
  sessionId: string,
  userId: string,
): Promise<LatestTurnContext> {
  const latest = await agentTokenUsage().findOne({ sessionId, userId }, { sort: { createdAt: -1 } })
  const contextTokens = latest?.tokens.inputTokens ?? latest?.tokens.totalTokens ?? 0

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

  const usage = await resolveLatestTurnContext(params.sessionId, params.userId)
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

  const result = await enqueueIdleCompaction({
    sessionId: params.sessionId,
    userId: params.userId,
    ...(params.teamId ? { teamId: params.teamId } : {}),
    turnId: params.turnId,
    source: recurring.source,
    sourceId: recurring.sourceId,
    compactAt: decision.compactAt,
    expiresAt: decision.expiresAt,
    nextScheduledRunAt: recurring.nextScheduledRunAt,
    contextTokens: usage.contextTokens,
    ttlMs: decision.ttlMs,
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
    expires_at: decision.expiresAt.toISOString(),
    context_tokens: usage.contextTokens,
    ttl_ms: decision.ttlMs,
  })

  return { scheduled: true, reason: decision.reason }
}

export async function cancelIdleCompactionForSession(
  sessionId: string,
  reason: string,
  now = new Date(),
): Promise<void> {
  try {
    await cancelPendingCompactions(sessionId, reason, now)
  } catch (error) {
    logError('mexerica.idle_compaction.cancel_failed', error, { session_id: sessionId, reason })
  }
}
