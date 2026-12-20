// Idle warm compaction runner (MEP-1208): claims persisted due intents and
// dispatches `/compact` through turnRunner while checking concurrency guards.
import { randomUUID } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { readTurnHistory } from '@/lib/agent/turn-history'
import { turnRunner } from '@/lib/agent/turn-runner'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { signNuphosToken } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { thresholdRuntimeSession } from '../auto-compaction/schedule'

import { IDLE_COMPACTION_COMMAND, IDLE_COMPACTION_SOURCE } from './policy'
import { claimNextDueCompaction, expireStaleCompactions, finishCompaction } from './store'

import type { IdleCompactionIntent } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentRunOutcome, TriggerRunParams } from '@/lib/agent/turn-runner'
import type { UIMessage } from 'ai'

export {
  cancelIdleCompactionForSession,
  IDLE_COMPACTION_SOURCE,
  maybeScheduleIdleWarmCompaction,
  resolveLatestTurnContext,
  resolveRecurringNextRun,
} from './schedule'
export type { LatestTurnContext, RecurringNextRun, ScheduleIdleCompactionParams } from './schedule'

export const IDLE_COMPACTION_LEASE_MS = 2 * 60_000
const MAX_COMPACTIONS_PER_SWEEP = 25

export type IdleCompactionDeps = {
  workerId?: string
  leaseMs?: number
  maxPerSweep?: number
  /** Clock read on every claim and before every `/compact` dispatch so long runs never go cold. */
  clock?: () => Date
  getConversation?: (sessionId: string) => Promise<AgentConversation | null>
  expireStale?: (now: Date) => Promise<number>
  claimNext?: (now: Date, workerId: string, leaseMs: number) => Promise<IdleCompactionIntent | null>
  finish?: typeof finishCompaction
  hasActiveRun?: (userId: string, sessionId: string) => Promise<boolean>
  hasQueuedMessage?: (userId: string, sessionId: string) => Promise<boolean>
  claimSession?: (userId: string, sessionId: string) => Promise<(() => void) | null>
  loadPriorMessages?: (intent: IdleCompactionIntent) => Promise<UIMessage[]>
  thresholdSession?: typeof thresholdRuntimeSession
  runCompact?: (params: TriggerRunParams) => Promise<AgentRunOutcome>
  mintToken?: (userId: string) => string
}

export type SweepResult = { expired: number; completed: number; skipped: number; failed: number }

type ResolvedDeps = Required<IdleCompactionDeps>

function resolveDeps(deps: IdleCompactionDeps, fallbackClock: () => Date): ResolvedDeps {
  return {
    workerId: deps.workerId ?? `worker-${randomUUID()}`,
    leaseMs: deps.leaseMs ?? IDLE_COMPACTION_LEASE_MS,
    maxPerSweep: deps.maxPerSweep ?? MAX_COMPACTIONS_PER_SWEEP,
    clock: deps.clock ?? fallbackClock,
    getConversation: deps.getConversation ?? getConversationBySessionId,
    expireStale: deps.expireStale ?? expireStaleCompactions,
    claimNext: deps.claimNext ?? claimNextDueCompaction,
    finish: deps.finish ?? finishCompaction,
    hasActiveRun: deps.hasActiveRun ?? turnRunner.hasActiveAgentRunForSession,
    hasQueuedMessage: deps.hasQueuedMessage ?? hasQueuedTranscriptMessage,
    claimSession: deps.claimSession ?? turnRunner.claimAgentRunForSession,
    loadPriorMessages: deps.loadPriorMessages ?? (async () => []),
    thresholdSession: deps.thresholdSession ?? thresholdRuntimeSession,
    runCompact: deps.runCompact ?? turnRunner.runAgentForTrigger,
    mintToken: deps.mintToken ?? ((userId: string) => signNuphosToken(userId, 60 * 60)),
  }
}

function summarizeError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300)
}

export type TranscriptMessageInput = {
  messageId: string
  role: string
  parts: unknown[]
  metadata?: unknown
  origin?: unknown
  turnKind?: unknown
}

export async function loadIdleCompactionPriorMessages(
  intent: IdleCompactionIntent,
  toUiMessage: (message: TranscriptMessageInput) => UIMessage | null,
): Promise<UIMessage[]> {
  const history = await readTurnHistory(
    { targetSessionId: intent.sessionId, userId: intent.userId, teamId: intent.teamId ?? '' },
    [],
    IDLE_COMPACTION_SOURCE,
  )

  if (!history) return []

  return history.messages
    .map(toUiMessage)
    .filter((message): message is UIMessage => message !== null)
}

function effectiveDeadlineMs(intent: IdleCompactionIntent): number {
  const deadline = intent.deadlineAt.getTime()
  const expires = intent.expiresAt.getTime()

  return Number.isFinite(deadline) ? Math.min(deadline, expires) : expires
}

async function executeOneIntent(
  intent: IdleCompactionIntent,
  deps: ResolvedDeps,
): Promise<'completed' | 'skipped' | 'failed'> {
  const now = deps.clock()

  if (now.getTime() >= effectiveDeadlineMs(intent)) {
    await deps.finish(
      intent._id,
      deps.workerId,
      'expired',
      { reason: 'cache_expired_before_run' },
      now,
    )

    return 'skipped'
  }
  const conversation = await deps.getConversation(intent.sessionId)

  if (
    !conversation ||
    conversation.archivedAt ||
    (intent.teamId && intent.teamId !== conversation.teamId) ||
    (intent.source === 'context_threshold'
      ? intent.userId !== conversation.userId || !intent.teamId
      : runtimeProvider(conversation.agentRuntime) !== 'claude-code')
  ) {
    const reason = !conversation ? 'conversation_missing' : 'conversation_ineligible'

    await deps.finish(intent._id, deps.workerId, 'skipped', { reason }, deps.clock())

    return 'skipped'
  }
  if (
    intent.expectedActivitySeq !== undefined &&
    conversation.activitySeq !== undefined &&
    conversation.activitySeq !== intent.expectedActivitySeq
  ) {
    await deps.finish(
      intent._id,
      deps.workerId,
      'cancelled',
      { reason: 'newer_turn_ran' },
      deps.clock(),
    )

    return 'skipped'
  }
  if (
    (await deps.hasActiveRun(intent.userId, intent.sessionId)) ||
    (await deps.hasQueuedMessage(intent.userId, intent.sessionId))
  ) {
    await deps.finish(
      intent._id,
      deps.workerId,
      'cancelled',
      { reason: 'session_busy' },
      deps.clock(),
    )

    return 'skipped'
  }
  const release = await deps.claimSession(intent.userId, intent.sessionId)

  if (!release) {
    await deps.finish(
      intent._id,
      deps.workerId,
      'cancelled',
      { reason: 'session_busy' },
      deps.clock(),
    )

    return 'skipped'
  }

  return await runClaimedCompact(intent, conversation, release, deps)
}

async function runClaimedCompact(
  intent: IdleCompactionIntent,
  conversation: AgentConversation,
  release: () => void,
  deps: ResolvedDeps,
): Promise<'completed' | 'skipped' | 'failed'> {
  try {
    const prior = await deps.loadPriorMessages(intent)
    const threshold = intent.source === 'context_threshold'
    const expectedSession =
      threshold && intent.threshold?.replyId === prior.at(-1)?.id
        ? await deps.thresholdSession(intent, conversation)
        : undefined

    if (
      (threshold && !expectedSession) ||
      (await deps.hasQueuedMessage(intent.userId, intent.sessionId))
    ) {
      await deps.finish(
        intent._id,
        deps.workerId,
        'cancelled',
        { reason: 'session_changed_or_busy' },
        deps.clock(),
      )

      return 'skipped'
    }
    const dispatchNow = deps.clock()

    if (dispatchNow.getTime() >= effectiveDeadlineMs(intent)) {
      await deps.finish(
        intent._id,
        deps.workerId,
        'expired',
        { reason: 'cache_expired_before_run' },
        dispatchNow,
      )

      return 'skipped'
    }
    const outcome = await deps.runCompact({
      userId: intent.userId,
      teamId: intent.teamId,
      sessionId: intent.sessionId,
      nuphosToken: deps.mintToken(intent.userId),
      messages: [
        ...prior,
        {
          id: `idle-compact:${intent.sessionId}:${intent.turnId}`,
          role: 'user',
          parts: [{ type: 'text', text: IDLE_COMPACTION_COMMAND }],
        },
      ],
      firstMessage: conversation.firstMessage,
      source: IDLE_COMPACTION_SOURCE,
      ...(expectedSession ? { compactionTarget: expectedSession } : {}),
      origin: 'user',
      ...(conversation.credentialAccess ? { credentialAccess: conversation.credentialAccess } : {}),
      locale: conversation.metadata?.locale ?? 'en-US',
    })

    if (outcome.status === 'completed') {
      await deps.finish(
        intent._id,
        deps.workerId,
        'completed',
        { reason: 'compacted' },
        deps.clock(),
      )

      return 'completed'
    }
    if (outcome.finishReason === 'cancelled') {
      await deps.finish(
        intent._id,
        deps.workerId,
        'cancelled',
        { reason: 'session_busy' },
        deps.clock(),
      )

      return 'skipped'
    }
    const detail = outcome.finishReason ?? outcome.pauseReason ?? ''

    await deps.finish(
      intent._id,
      deps.workerId,
      'failed',
      { error: `status:${outcome.status}:${detail}` },
      deps.clock(),
    )

    return 'failed'
  } catch (error) {
    logError('mexerica.idle_compaction.run_failed', error, {
      session_id: intent.sessionId,
      turn_id: intent.turnId,
    })
    await deps.finish(
      intent._id,
      deps.workerId,
      'failed',
      { error: summarizeError(error) },
      deps.clock(),
    )

    return 'failed'
  } finally {
    release()
  }
}

export async function processDueIdleCompactions(
  now?: Date,
  deps: IdleCompactionDeps = {},
): Promise<SweepResult> {
  const resolved = resolveDeps(deps, now ? () => now : () => new Date())
  const expired = await resolved.expireStale(resolved.clock())
  let completed = 0
  let skipped = 0
  let failed = 0

  for (let i = 0; i < resolved.maxPerSweep; i += 1) {
    const claimNow = resolved.clock()
    const intent = await resolved.claimNext(claimNow, resolved.workerId, resolved.leaseMs)

    if (!intent) break
    const result = await executeOneIntent(intent, resolved)

    if (result === 'completed') completed += 1
    else if (result === 'failed') failed += 1
    else skipped += 1
  }

  return { expired, completed, skipped, failed }
}
