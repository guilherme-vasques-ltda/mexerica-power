import { config } from '@/config'
import { liveAttachment } from '@/lib/agent/db/shared'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { probeExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { logError } from '@/lib/observability'

import {
  enqueueIdleCompaction,
  hasThresholdAttempt,
  rearmThresholdAttempts,
} from '../idle-compaction/store'

import { compactionDecision, eligibleCompactSnapshot } from './policy'
import { readAutoCompaction } from './settings'

import type { IdleCompactionIntent } from '../idle-compaction/store'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

const DISPATCH_WINDOW_MS = 2 * 60_000
const FINISH_GRACE_MS = 2_000

export type CompletedCompactionTurn = {
  teamId: string
  userId: string
  sessionId: string
  turnId: string
  replyId: string
  completedAt: Date
  lastTurnText?: string
  synthetic: boolean
  snapshot: Promise<SessionExecutionState | null>
}

const live = {
  read: readAutoCompaction,
  queued: hasQueuedTranscriptMessage,
  attempted: hasThresholdAttempt,
  rearm: rearmThresholdAttempts,
  enqueue: enqueueIdleCompaction,
}

export async function scheduleContextCompaction(turn: CompletedCompactionTurn, deps = live) {
  const snapshot = eligibleCompactSnapshot(await turn.snapshot)

  if (!snapshot) return
  const { usage, epoch, revision } = snapshot
  const settings = await deps.read(turn.teamId)
  const decision = compactionDecision(settings, usage, turn.lastTurnText)

  if (decision === 'rearm') {
    await deps.rearm(turn.sessionId, usage.model, turn.completedAt)

    return
  }
  if (turn.synthetic || decision === 'skip' || (await deps.queued(turn.userId, turn.sessionId)))
    return
  if (await deps.attempted(turn.sessionId, usage.model, turn.completedAt)) return
  const deadlineAt = new Date(turn.completedAt.getTime() + DISPATCH_WINDOW_MS)

  await deps.enqueue({
    sessionId: turn.sessionId,
    userId: turn.userId,
    teamId: turn.teamId,
    turnId: turn.turnId,
    source: 'context_threshold',
    sourceId: usage.model,
    threshold: {
      replyId: turn.replyId,
      model: usage.model,
      epoch,
      revision,
      limit: usage.limitTokens,
    },
    compactAt: new Date(turn.completedAt.getTime() + FINISH_GRACE_MS),
    deadlineAt,
    expiresAt: deadlineAt,
    contextTokens: usage.usedTokens,
    createdAt: turn.completedAt,
    updatedAt: turn.completedAt,
  })
}

export function scheduleContextCompactionAfterTurn(turn: CompletedCompactionTurn): void {
  if (!config.mexericaIdleWarmCompaction) return
  void scheduleContextCompaction(turn).catch((error: unknown) => {
    logError('mexerica.auto_compaction.schedule_failed', error, { session_id: turn.sessionId })
  })
}

export async function thresholdRuntimeSession(
  intent: IdleCompactionIntent,
  conversation: AgentConversation,
) {
  if (!intent.teamId || !intent.threshold) return
  const attachment = liveAttachment(conversation)

  if (!attachment) return
  const settings = await readAutoCompaction(intent.teamId)

  if (!settings.enabled) return
  const current = eligibleCompactSnapshot(
    await probeExecutionState(conversation, 3_000).catch(() => null),
  )

  if (
    current?.epoch === intent.threshold.epoch &&
    current.revision >= intent.threshold.revision &&
    current.usage.model === intent.threshold.model &&
    current.usage.usedTokens === intent.contextTokens &&
    current.usage.limitTokens === intent.threshold.limit &&
    compactionDecision(settings, current.usage) === 'compact'
  )
    return {
      sessionId: attachment.openabSessionId,
      epoch: current.epoch,
      revision: current.revision,
      usage: current.usage,
    }
}
