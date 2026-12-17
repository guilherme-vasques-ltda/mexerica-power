// Mexerica (MEP-902): handoff contention requeueing, final serialized confirmation, and session/resume fencing.
import { liveAttachment } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import {
  confirmConversationHandoffAdoption,
  evaluateHandoffTurn,
  handoffAdoptionInput,
} from './handoff-turn-fence'

import type {
  HandoffCleanupStore,
  HandoffConfirmStore,
  HandoffTurnMode,
  releaseConversationHandoffAdoption,
} from './handoff-turn-fence'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { SessionRunClaim } from '@/lib/agent/run-admission'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

export type HandoffAdoptionOutcome = 'adopted' | 'skipped' | 'contended'

export type SessionResumeFence = {
  /** Monotonic conversation generation; superseded generations are refused before `session/resume`. */
  generation?: number
  /** Reservation lease token propagated on wire metadata (`_meta['dev.openab/resumeFence']`). */
  reservationToken?: string
  /** Aborted immediately if the session reservation lease is lost or released. */
  signal?: AbortSignal
}

export type HandoffLoadFence = {
  release: () => void
  generation?: number
  reservationToken?: string
  signal?: AbortSignal
  verify?: () => Promise<boolean>
}

/** Thrown when a valid handoff encounters temporary reservation/lease contention and should retry. */
export class HandoffContentionError extends Error {
  constructor(message = 'Handoff encountered temporary session contention') {
    super(message)
    this.name = 'HandoffContentionError'
  }
}

export const CONTENTION_BASE_DELAY_MS = 1_000
export const CONTENTION_MAX_DELAY_MS = 8_000

const sessionResumeGenerations = new Map<string, number>()

/**
 * Enforces monotonic generation admission per conversation/session on this replica.
 * Returns `false` if a strictly higher generation was already admitted (stale resume).
 */
export function admitSessionResumeGeneration(scopeKey: string, generation: number): boolean {
  const current = sessionResumeGenerations.get(scopeKey)

  if (current !== undefined && generation < current) return false
  if (current === undefined || generation > current)
    sessionResumeGenerations.set(scopeKey, generation)

  return true
}

/** Clears in-process session/resume generation high-water marks (for test isolation). */
export function resetSessionResumeGenerations(): void {
  sessionResumeGenerations.clear()
}

/**
 * Re-enqueues a valid handoff hit by temporary contention with exponential backoff,
 * bounded attempts, and max-age TTL cap. Logs clearly when exhausted instead of silent drop.
 */
export async function requeueContendedHandoff(
  handoff: RuntimeHandoff,
  options: {
    maxAttempts: number
    maxAgeMs: number
    now?: number
    enqueue: (next: RuntimeHandoff) => Promise<unknown>
  },
): Promise<boolean> {
  const now = options.now ?? Date.now()
  const attempts = (handoff.attempts ?? 0) + 1
  const retry = now - handoff.at < options.maxAgeMs && attempts < options.maxAttempts

  if (!retry) {
    logEvent('warn', 'agent.runtime_handoff.contention_exhausted', {
      team_id: handoff.teamId,
      session_id: handoff.conversationId,
      attempts,
      age_ms: now - handoff.at,
    })

    return false
  }
  const delayMs = Math.min(CONTENTION_BASE_DELAY_MS * 2 ** (attempts - 1), CONTENTION_MAX_DELAY_MS)

  await options.enqueue({ ...handoff, attempts, retryAfter: now + delayMs })
  logEvent('info', 'agent.runtime_handoff.contention_requeued', {
    team_id: handoff.teamId,
    session_id: handoff.conversationId,
    attempts,
    retry_after_ms: delayMs,
  })

  return true
}

/** Runs one claimed handoff adoption, handling contention requeueing and failure retries. */
export async function runHandoffAdoption(
  handoff: RuntimeHandoff,
  adopt: (handoff: RuntimeHandoff) => Promise<unknown>,
  options: {
    maxAttempts: number
    maxAgeMs: number
    offlineRetryDelayMs: number
    enqueue: (next: RuntimeHandoff) => Promise<unknown>
  },
): Promise<void> {
  const outcome = await adopt(handoff).catch(async (error: unknown) => {
    const offline = error instanceof AppError && error.code === 'runtime_offline'
    const attempts = (handoff.attempts ?? 0) + (offline ? 0 : 1)
    const retry = offline || attempts < options.maxAttempts

    logError('agent.runtime_handoff.adopt_failed', error, {
      team_id: handoff.teamId,
      session_id: handoff.conversationId,
      attempts,
      retry,
      offline_cause: offline ? (error.details as { cause?: string } | undefined)?.cause : undefined,
    })
    if (retry) {
      await options.enqueue({
        ...handoff,
        attempts,
        ...(offline ? { retryAfter: Date.now() + options.offlineRetryDelayMs } : {}),
      })
    }

    return 'failed' as const
  })

  if (outcome === 'contended') {
    await requeueContendedHandoff(handoff, {
      maxAttempts: options.maxAttempts,
      maxAgeMs: options.maxAgeMs,
      enqueue: options.enqueue,
    })
  }
}

async function isHandoffStillEligible(input: {
  handoff: RuntimeHandoff
  expectedMode: HandoffTurnMode
  store: HandoffConfirmStore
  hasActiveRun: (ownerUserId: string, sessionId: string) => Promise<unknown>
}): Promise<{ eligible: boolean; generation?: number }> {
  const { handoff, expectedMode, store } = input
  const latest = await store.getConversationBySessionId(handoff.conversationId)
  const recheck = evaluateHandoffTurn(handoff, latest)

  if (!recheck.ok || recheck.mode !== expectedMode) return { eligible: false }
  if (
    handoff.abandonedStreamId &&
    (!liveAttachment(latest) ||
      Boolean(await input.hasActiveRun(handoff.ownerUserId, handoff.conversationId)))
  )
    return { eligible: false }

  return { eligible: true, generation: latest?.claudeCodePreviewGeneration }
}

function buildLoadFence(claim: SessionRunClaim, generation: number): HandoffLoadFence {
  return {
    release: claim,
    generation,
    ...(claim.token ? { reservationToken: claim.token } : {}),
    ...(claim.signal ? { signal: claim.signal } : {}),
    ...(claim.verify ? { verify: claim.verify } : {}),
  }
}

/** Serializes final confirmation and `loadSession` admission against new-turn starts and lease loss. */
export async function confirmHandoffBeforeLoad(input: {
  handoff: RuntimeHandoff
  expectedMode: HandoffTurnMode
  adoptionId: string
  expectedGeneration?: number
  store: HandoffConfirmStore
  hasActiveRun: (ownerUserId: string, sessionId: string) => Promise<unknown>
  claimSessionRun: (ownerUserId: string, sessionId: string) => Promise<SessionRunClaim | null>
}): Promise<HandoffLoadFence | null> {
  const { handoff, expectedMode, store } = input
  const claim = await input.claimSessionRun(handoff.ownerUserId, handoff.conversationId)

  if (!claim) {
    const latest = await store.getConversationBySessionId(handoff.conversationId)
    const recheck = evaluateHandoffTurn(handoff, latest)

    if (recheck.ok && recheck.mode === expectedMode) {
      throw new HandoffContentionError('Session claim temporarily busy before loadSession')
    }

    return null
  }
  try {
    const { eligible, generation } = await isHandoffStillEligible(input)
    const confirm = store.confirmConversationHandoffAdoption ?? confirmConversationHandoffAdoption
    const confirmInput = handoffAdoptionInput(
      handoff,
      expectedMode,
      input.adoptionId,
      input.expectedGeneration,
    )

    if (!eligible || !(await confirm(confirmInput))) {
      claim()

      return null
    }
    if (claim.isLost?.() || (claim.verify && !(await claim.verify()))) {
      claim()
      throw new HandoffContentionError('Session reservation lost while confirming handoff')
    }

    return buildLoadFence(claim, generation ?? input.expectedGeneration ?? 0)
  } catch (error) {
    claim()
    throw error
  }
}

export async function releasePublishedHandoffAdoptions(
  sessions: { conversationId: string; teamId: string; handoffAdoptionId?: string }[],
  release: typeof releaseConversationHandoffAdoption,
): Promise<void> {
  await Promise.all(
    sessions.map((s) => {
      const id = s.handoffAdoptionId

      if (!id) return Promise.resolve()
      s.handoffAdoptionId = undefined

      return release(s.conversationId, s.teamId, id).catch(() => null)
    }),
  )
}

export function clearOrReleaseHandoffTurn(
  sessionId: string,
  teamId: string,
  turnKey: string | undefined,
  adoptionId: string | undefined,
  store: HandoffCleanupStore,
): Promise<void> {
  if (turnKey) return store.clearConversationHandedOffTurn(sessionId, teamId, turnKey, adoptionId)

  return adoptionId
    ? store.releaseConversationHandoffAdoption(sessionId, teamId, adoptionId)
    : Promise.resolve()
}

export function releaseIdleHandedOffSession(
  session: {
    conversationId: string
    teamId: string
    turnKey?: string
    turnOrigin?: AgentSessionOrigin
    handoffAdoptionId?: string
    activeTurn?: unknown
  },
  observed: { kind: string; reason?: string },
  store: HandoffCleanupStore,
): void {
  const { turnKey, handoffAdoptionId } = session

  if (
    (!turnKey && !handoffAdoptionId) ||
    session.activeTurn ||
    (observed.kind !== 'complete' && observed.reason === 'runtime_connection_lost')
  )
    return
  Object.assign(session, {
    turnKey: undefined,
    turnOrigin: undefined,
    handoffAdoptionId: undefined,
  })
  const { conversationId, teamId } = session

  void clearOrReleaseHandoffTurn(conversationId, teamId, turnKey, handoffAdoptionId, store).catch(
    () => null,
  )
}
