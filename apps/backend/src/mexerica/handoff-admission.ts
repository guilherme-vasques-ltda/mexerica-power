// Mexerica (MEP-902): handoff contention requeueing, final serialized confirmation, and session/resume fencing.
import { liveAttachment } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import {
  clearOrReleaseHandoffTurn,
  confirmConversationHandoffAdoption,
  evaluateHandoffTurn,
  handoffAdoptionInput,
} from './handoff-turn-fence'
import { buildLoadFence, isRenewalLost } from './resume-fence'

import type {
  HandoffCleanupStore,
  HandoffConfirmStore,
  HandoffTurnMode,
} from './handoff-turn-fence'
import type { HandoffLoadFence, HandoffRenewalState } from './resume-fence'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { SessionRunClaim } from '@/lib/agent/run-admission'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

export type { HandoffLoadFence, HandoffRenewalState, SessionResumeFence } from './resume-fence'
export {
  admitSessionResumeGeneration,
  currentResumeFence,
  loadRefreshResumeFence,
  resetSessionResumeGenerations,
  setSessionResumeFence,
} from './resume-fence'

export type HandoffAdoptionOutcome = 'adopted' | 'skipped' | 'contended'

/** Thrown when a valid handoff encounters temporary reservation/lease contention and should retry. */
export class HandoffContentionError extends Error {
  constructor(message = 'Handoff encountered temporary session contention') {
    super(message)
    this.name = 'HandoffContentionError'
  }
}

export const CONTENTION_BASE_DELAY_MS = 1_000
export const CONTENTION_MAX_DELAY_MS = 8_000

/** Re-enqueues a contended handoff with capped backoff until maxAgeMs; logs success only on Redis confirm. */
export async function requeueContendedHandoff(
  handoff: RuntimeHandoff,
  options: {
    maxAgeMs: number
    now?: number
    enqueue: (next: RuntimeHandoff) => Promise<boolean>
    ack?: (handoff: RuntimeHandoff) => Promise<unknown>
    gaveUp?: (handoff: RuntimeHandoff) => Promise<unknown>
  },
): Promise<boolean> {
  const { teamId: team_id, conversationId: session_id } = handoff
  const now = options.now ?? Date.now()
  const attempts = (handoff.attempts ?? 0) + 1

  if (now - handoff.at >= options.maxAgeMs) {
    logEvent('warn', 'agent.runtime_handoff.contention_exhausted', {
      team_id,
      session_id,
      attempts,
      age_ms: now - handoff.at,
    })
    await options.ack?.(handoff)
    await options.gaveUp?.(handoff)

    return false
  }
  const delayMs = Math.min(
    CONTENTION_BASE_DELAY_MS * 2 ** Math.min(attempts - 1, 4),
    CONTENTION_MAX_DELAY_MS,
  )
  const persisted = await options.enqueue({ ...handoff, attempts, retryAfter: now + delayMs })

  if (!persisted) {
    logEvent('warn', 'agent.runtime_handoff.contention_requeue_failed', {
      team_id,
      session_id,
      attempts,
    })

    return false
  }
  logEvent('info', 'agent.runtime_handoff.contention_requeued', {
    team_id,
    session_id,
    attempts,
    retry_after_ms: delayMs,
  })

  return true
}

/** Runs one claimed handoff adoption, acknowledging only on completion/exhaustion and preserving leases on Redis failure. */
export async function runHandoffAdoption(
  handoff: RuntimeHandoff,
  adopt: (handoff: RuntimeHandoff) => Promise<unknown>,
  options: {
    maxAttempts: number
    maxAgeMs: number
    offlineRetryDelayMs: number
    enqueue: (next: RuntimeHandoff) => Promise<boolean>
    ack: (handoff: RuntimeHandoff) => Promise<unknown>
    /** No server tries this one again. */
    gaveUp?: (handoff: RuntimeHandoff) => Promise<unknown>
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
      const persisted = await options.enqueue({
        ...handoff,
        attempts,
        ...(offline ? { retryAfter: Date.now() + options.offlineRetryDelayMs } : {}),
      })

      if (!persisted) {
        logEvent('warn', 'agent.runtime_handoff.requeue_failed', {
          team_id: handoff.teamId,
          session_id: handoff.conversationId,
          attempts,
        })
      }
    } else {
      await options.ack(handoff)
      await options.gaveUp?.(handoff)
    }

    return 'failed' as const
  })

  if (outcome === 'contended') {
    await requeueContendedHandoff(handoff, options)

    return
  }
  if (outcome !== 'failed') await options.ack(handoff)
}

async function isHandoffStillEligible(input: {
  handoff: RuntimeHandoff
  expectedMode: HandoffTurnMode
  store: HandoffConfirmStore
  hasActiveRun: (ownerUserId: string, sessionId: string) => Promise<unknown>
}): Promise<{ eligible: boolean; generation?: number; handoffEpoch?: number }> {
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

  return {
    eligible: true,
    generation: latest?.claudeCodePreviewGeneration,
    handoffEpoch: latest?.claudeCodePreviewContext?.handoffEpoch,
  }
}

function matchesExpectedGen(expected: number | undefined, actual: number | undefined): boolean {
  return expected === undefined || (actual ?? 0) === expected
}

async function ensureClaimStillHeld(claim: SessionRunClaim): Promise<void> {
  if (claim.isLost?.() || (claim.verify && !(await claim.verify()))) {
    throw new HandoffContentionError('Session reservation lost while confirming handoff')
  }
}

async function rejectIfLost(
  isSuperseded: () => Promise<boolean>,
  claim: SessionRunClaim,
  message: string,
): Promise<null> {
  if (!(await isSuperseded())) throw new HandoffContentionError(message)
  claim()

  return null
}

/** Serializes final confirmation and `loadSession` admission against new-turn starts and lease loss. */
export async function confirmHandoffBeforeLoad(input: {
  handoff: RuntimeHandoff
  expectedMode: HandoffTurnMode
  adoptionId: string
  expectedGeneration?: number
  renewal?: HandoffRenewalState
  store: HandoffConfirmStore
  hasActiveRun: (ownerUserId: string, sessionId: string) => Promise<unknown>
  claimSessionRun: (ownerUserId: string, sessionId: string) => Promise<SessionRunClaim | null>
}): Promise<HandoffLoadFence | null> {
  const { handoff, expectedMode, store, renewal } = input
  const claim = await input.claimSessionRun(handoff.ownerUserId, handoff.conversationId)
  const isSuperseded = async () => {
    const post = await isHandoffStillEligible(input)

    return !post.eligible || !matchesExpectedGen(input.expectedGeneration, post.generation)
  }

  if (!claim) {
    if (!(await isSuperseded()))
      throw new HandoffContentionError('Session claim temporarily busy before loadSession')

    return null
  }
  try {
    const { eligible, generation, handoffEpoch } = await isHandoffStillEligible(input)

    if (!eligible || !matchesExpectedGen(input.expectedGeneration, generation)) {
      claim()

      return null
    }
    const confirm = store.confirmConversationHandoffAdoption ?? confirmConversationHandoffAdoption
    const confirmInput = handoffAdoptionInput(
      handoff,
      expectedMode,
      input.adoptionId,
      input.expectedGeneration,
    )

    if (isRenewalLost(renewal) || !(await confirm(confirmInput)))
      return await rejectIfLost(
        isSuperseded,
        claim,
        'Handoff adoption lease expired before confirmation',
      )
    await ensureClaimStillHeld(claim)
    if (isRenewalLost(renewal))
      return await rejectIfLost(
        isSuperseded,
        claim,
        'Handoff adoption lease lost during confirmation',
      )

    return buildLoadFence(
      claim,
      generation ?? input.expectedGeneration ?? 0,
      handoffEpoch,
      renewal,
      isSuperseded,
    )
  } catch (error) {
    claim()
    throw error
  }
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
