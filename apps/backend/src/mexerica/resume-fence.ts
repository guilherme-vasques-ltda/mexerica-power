// Mexerica (MEP-902): monotonic (generation, handoffEpoch) fencing state for OpenAB session/resume.
import { agentConversations } from '@/lib/agent/db/shared'

import type { SessionRunClaim } from '@/lib/agent/run-admission'

export type SessionResumeFence = {
  generation?: number
  handoffEpoch?: number
  reservationToken?: string
  signal?: AbortSignal
}

export type HandoffLoadFence = SessionResumeFence & {
  release: () => void
  verify?: () => Promise<boolean>
  isSuperseded?: () => Promise<boolean>
}

export type HandoffRenewalState = {
  signal: AbortSignal
  isLost: () => boolean
}

/** Combines up to two optional AbortSignals into one without leaking listeners. */
export function combineAbortSignals(
  a: AbortSignal | undefined,
  b: AbortSignal | undefined,
): AbortSignal | undefined {
  if (!a) return b
  if (!b) return a

  return AbortSignal.any([a, b])
}

/** Returns true when a renewal state has observed definitive ownership loss. */
export function isRenewalLost(renewal: HandoffRenewalState | undefined): boolean {
  if (!renewal) return false

  return renewal.isLost() || renewal.signal.aborted
}

/** Builds the load fence passed into `attachOpenAbSession` and `loadSession`. */
export function buildLoadFence(
  claim: SessionRunClaim,
  generation: number,
  handoffEpoch: number | undefined,
  renewal: HandoffRenewalState | undefined,
  isSuperseded: () => Promise<boolean>,
): HandoffLoadFence {
  const signal = combineAbortSignals(claim.signal, renewal?.signal)
  const verify =
    claim.verify || renewal
      ? async () => {
          if (isRenewalLost(renewal)) return false
          if (claim.verify && !(await claim.verify())) return false

          return !isRenewalLost(renewal)
        }
      : undefined

  return {
    release: claim,
    generation,
    ...(handoffEpoch !== undefined ? { handoffEpoch } : {}),
    ...(claim.token ? { reservationToken: claim.token } : {}),
    ...(signal ? { signal } : {}),
    ...(verify ? { verify } : {}),
    isSuperseded,
  }
}

/** Periodically renews an active adoption lease during long startup, aborting on ownership loss. */
export async function withHandoffAdoptionRenewal<TInput, TResult>(
  input: TInput,
  run: (renewal: HandoffRenewalState) => Promise<TResult>,
  confirm: (input: TInput) => Promise<boolean>,
  intervalMs: number,
): Promise<TResult> {
  const controller = new AbortController()
  let lost = false
  let stopped = false
  const renewal: HandoffRenewalState = { signal: controller.signal, isLost: () => lost }
  const markLost = () => {
    if (stopped) return
    lost = true
    controller.abort()
    clearInterval(timer)
  }
  const timer = setInterval(() => {
    void Promise.resolve()
      .then(() => confirm(input))
      .then((ok) => {
        if (!ok) markLost()
      })
      .catch(() => {
        markLost()
      })
  }, intervalMs)

  try {
    return await run(renewal)
  } finally {
    stopped = true
    clearInterval(timer)
  }
}

const sessionResumeRanks = new Map<string, { generation: number; handoffEpoch: number }>()
const sessionResumeFences = new WeakMap<object, SessionResumeFence>()

/** Enforces monotonic `(generation, handoffEpoch)` admission per conversation/session on this replica. */
export function admitSessionResumeGeneration(
  scopeKey: string,
  generation: number,
  handoffEpoch = 0,
): boolean {
  const cur = sessionResumeRanks.get(scopeKey)

  if (
    cur !== undefined &&
    (generation < cur.generation ||
      (generation === cur.generation && handoffEpoch < cur.handoffEpoch))
  )
    return false
  if (
    cur === undefined ||
    generation > cur.generation ||
    (generation === cur.generation && handoffEpoch > cur.handoffEpoch)
  )
    sessionResumeRanks.set(scopeKey, { generation, handoffEpoch })

  return true
}

/** Clears in-process session/resume rank high-water marks (for test isolation). */
export function resetSessionResumeGenerations(): void {
  sessionResumeRanks.clear()
}

/** Associates a TeamSession with its latest fencing metadata for reconnects. */
export function setSessionResumeFence(
  session: object,
  fence: SessionResumeFence | undefined,
): void {
  if (!fence) sessionResumeFences.delete(session)
  else sessionResumeFences.set(session, fence)
}

/** Reads the fencing metadata associated with a TeamSession (without aborted signals). */
export function getSessionResumeFence(session: object): SessionResumeFence | undefined {
  const stored = sessionResumeFences.get(session)

  if (!stored) return undefined

  return {
    ...(stored.generation !== undefined ? { generation: stored.generation } : {}),
    ...(stored.handoffEpoch !== undefined ? { handoffEpoch: stored.handoffEpoch } : {}),
    ...(stored.reservationToken ? { reservationToken: stored.reservationToken } : {}),
  }
}

/**
 * Merges the latest DB `(generation, handoffEpoch)` with any cached same-generation state.
 * When the generation advances, uses the new generation's DB epoch (defaulting to `0` when absent)
 * and never carries over a stale epoch or reservation token from a previous generation.
 */
export function resolveRefreshResumeFence(
  session: object,
  dbGeneration: number | undefined,
  dbHandoffEpoch?: number,
): SessionResumeFence | undefined {
  const cached = sessionResumeFences.get(session)
  const generation = typeof dbGeneration === 'number' ? dbGeneration : cached?.generation

  if (generation === undefined) return undefined
  const sameGeneration = cached?.generation === generation
  const fallbackEpoch = sameGeneration ? cached.handoffEpoch : 0
  const handoffEpoch = typeof dbHandoffEpoch === 'number' ? dbHandoffEpoch : fallbackEpoch
  const sameRank = sameGeneration && (cached.handoffEpoch ?? 0) === (handoffEpoch ?? 0)

  return {
    generation,
    ...(handoffEpoch !== undefined ? { handoffEpoch } : {}),
    ...(sameRank && cached.reservationToken ? { reservationToken: cached.reservationToken } : {}),
  }
}

/** Reads the conversation's latest DB rank and merges it with any cached same-rank token. */
export async function loadRefreshResumeFence(
  session: object,
  conversationId: string,
  teamId: string,
): Promise<SessionResumeFence | undefined> {
  const doc = await agentConversations()
    .findOne(
      { sessionId: conversationId, teamId },
      {
        projection: { claudeCodePreviewGeneration: 1, 'claudeCodePreviewContext.handoffEpoch': 1 },
      },
    )
    .catch(() => null)

  return resolveRefreshResumeFence(
    session,
    doc?.claudeCodePreviewGeneration,
    doc?.claudeCodePreviewContext?.handoffEpoch,
  )
}
