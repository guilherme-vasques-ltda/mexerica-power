// Mexerica (MEP-1574, slice 7): runs a reads gate. Nothing the person or a Bot wrote is executed:
// the steps are a closed list this server evaluates itself. Every run starts by reading the Trigger
// again, and anything that does not check out ends as a skip (fail-closed). A skip spends
// no tokens; a pass wakes the Bot with one fixed sentence that carries nothing it read. Before the
// state is written and before the Bot is woken, everything is checked again: a consent taken back,
// a Trigger paused or removed, or a destination opened to others during the reads stops the run.
import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'

import { releaseGateSlot, tryAcquireGateSlot } from '../concurrency'

import { liveGatePauseDeps, pauseAfterErrors } from './auto-pause'
import { ReadsFailure } from './failure'
import { liveDestinationPrivate } from './destination'
import { liveReadsPort } from './reader'
import { loadLiveSource } from './source'
import {
  checkStateSize,
  consentStampOf,
  gateStateKey,
  mongoGateStateStore,
  readsConfigHash,
} from './state'
import { evaluateSteps, WAKE_NOTE } from './steps'
import { parseReadsGateBody } from './validate'
import { READS_DEFAULT_TIMEOUT_MS, READS_ERRORS_BEFORE_PAUSE } from './types'

import type { GatePauseDeps } from './auto-pause'
import type { LiveSource, SourceLoader } from './source'
import type { GateLastResult, GateOwnerRef, GateStateStore } from './state'
import type { ReadsPort, StepsEvaluation } from './steps'
import type { ReadsGate, ReadsReason } from './types'
import type { GateEvaluationResult } from '../types'

export type ReadsDeps = {
  port: ReadsPort
  store: GateStateStore
  loadSource: SourceLoader
  isMember: (userId: string, teamId: string) => Promise<boolean>
  /** True while the Trigger wakes a conversation only its owner can read. */
  destinationPrivate: (source: LiveSource) => Promise<boolean>
  pauseDeps: GatePauseDeps
  now: () => Date
  /** Replaces the gate's own time limit; tests use it to avoid waiting. */
  timeoutMs?: number
}

export const liveReadsDeps = (): ReadsDeps => ({
  port: liveReadsPort,
  store: mongoGateStateStore,
  loadSource: loadLiveSource,
  isMember: async (userId, teamId) => Boolean(await getTeamMembership(userId, teamId)),
  destinationPrivate: (live) =>
    liveDestinationPrivate(live.userId, live.teamId, live.targetSessionId),
  pauseDeps: liveGatePauseDeps,
  now: () => new Date(),
})

/**
 * The reasons that say the gate itself could not read. Only these count toward the pause: a switch
 * the server operator turned off, a Trigger already paused or a revoked consent are not errors.
 */
const COUNTED: ReadonlySet<ReadsReason> = new Set([
  'owner_consent_missing',
  'destination_shared',
  'invalid_gate',
  'team_missing',
  'target_not_accessible',
  'area_disabled',
  'read_failed',
  'timeout',
  'state_error',
  'state_too_large',
])

export type ReadsRunInput = {
  gate: ReadsGate
  ownerUserId: string
  source: 'trigger' | 'loop' | 'workflow'
  sourceId: string
  enabled: boolean
  deps: ReadsDeps
}

const finish = (
  startedAt: number,
  decision: 'pass' | 'skip',
  reason: ReadsReason,
  extra: Partial<GateEvaluationResult> = {},
): GateEvaluationResult => ({
  decision,
  kind: 'reads',
  reason,
  ...(decision === 'skip' && reason !== 'no_change' && reason !== 'baseline_recorded'
    ? { errored: true }
    : {}),
  durationMs: Date.now() - startedAt,
  ...extra,
})

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ReadsFailure('timeout'))
    }, ms)
  })

  try {
    return await Promise.race([work, limit])
  } finally {
    clearTimeout(timer)
  }
}

function reasonOf(error: unknown): ReadsReason {
  return error instanceof ReadsFailure ? error.reason : 'read_failed'
}

/** The gate as stored right now must still be the one this run started with, still allowed to run. */
async function standing(
  input: ReadsRunInput,
  started: ReadsGate,
): Promise<{ live: LiveSource } | { reason: ReadsReason }> {
  const { deps } = input
  const live = await deps.loadSource({ source: 'trigger', sourceId: input.sourceId })

  if (!live || live.userId !== input.ownerUserId) return { reason: 'source_inactive' }
  if (live.gate.ownerConsent?.revokedAt) return { reason: 'owner_consent_revoked' }
  if (live.gate.ownerConsent?.approvedBy !== live.userId) return { reason: 'owner_consent_missing' }
  if (
    consentStampOf(live.gate) !== consentStampOf(started) ||
    readsConfigHash(live.gate) !== readsConfigHash(started)
  )
    return { reason: 'source_inactive' }
  if (!(await deps.isMember(live.userId, live.teamId))) return { reason: 'team_missing' }
  if (!(await deps.destinationPrivate(live))) return { reason: 'destination_shared' }

  return { live }
}

export async function runReadsGate(input: ReadsRunInput): Promise<GateEvaluationResult> {
  const startedAt = Date.now()
  const { deps, ownerUserId, source, sourceId } = input

  if (!input.enabled) return finish(startedAt, 'skip', 'reads_gates_disabled')
  if (source !== 'trigger') return finish(startedAt, 'skip', 'unsupported_source')
  const live = await deps.loadSource({ source, sourceId })

  if (!live || live.userId !== ownerUserId) return finish(startedAt, 'skip', 'source_inactive')
  const ref: GateOwnerRef = { source, sourceId, userId: live.userId, teamId: live.teamId }
  const key = gateStateKey(source, sourceId)
  const { gate } = live
  const now = deps.now()

  if (gate.ownerConsent?.revokedAt) {
    await deps.store.discard(key).catch(() => undefined)

    return finish(startedAt, 'skip', 'owner_consent_revoked')
  }
  const consented = gate.ownerConsent?.approvedBy === live.userId

  let reason: ReadsReason | null = consented ? null : 'owner_consent_missing'
  let wake: { note: string } | null = null
  let nextSteps: StepsEvaluation | null = null
  let outcome: 'pass' | 'skip' = 'skip'
  let clean: ReadsReason = 'no_change'

  if (!reason) {
    try {
      parseReadsGateBody(gate as unknown as Record<string, unknown>)
    } catch {
      reason = 'invalid_gate'
    }
  }
  if (!reason && !tryAcquireGateSlot(config.mexericaScheduledGate.maxConcurrent)) reason = 'busy'
  else if (!reason) {
    try {
      const evaluated = await withTimeout(
        (async () => {
          if (!(await deps.isMember(live.userId, live.teamId)))
            throw new ReadsFailure('team_missing')
          if (!(await deps.destinationPrivate(live))) throw new ReadsFailure('destination_shared')
          const stored = await deps.store.load(key)
          const prev =
            stored?.configHash === readsConfigHash(gate) &&
            stored.consentStamp === consentStampOf(gate)
              ? stored.steps
              : undefined

          return await evaluateSteps(gate, prev, ref, deps.port, now)
        })(),
        deps.timeoutMs ?? gate.timeoutMs ?? READS_DEFAULT_TIMEOUT_MS,
      )

      if (!checkStateSize(evaluated.next)) reason = 'state_too_large'
      else {
        nextSteps = evaluated
        if (evaluated.outcome === 'match') {
          outcome = 'pass'
          clean = 'condition_met'
          wake = { note: WAKE_NOTE }
        } else if (evaluated.outcome === 'baseline') clean = 'baseline_recorded'
      }
    } catch (error) {
      reason = reasonOf(error)
    } finally {
      releaseGateSlot()
    }
  }

  if (reason || !nextSteps) {
    const why = reason ?? 'read_failed'
    const result = finish(startedAt, 'skip', why)

    if (COUNTED.has(why)) await countError(ref, deps, now, why)

    return result
  }
  const again = await standing(input, gate)

  if ('reason' in again) {
    if (again.reason === 'owner_consent_revoked' || again.reason === 'source_inactive')
      await deps.store.discard(key).catch(() => undefined)

    return finish(startedAt, 'skip', again.reason)
  }
  const last: GateLastResult = { at: now, decision: outcome, reason: clean }

  try {
    await deps.store.saveClean(
      ref,
      readsConfigHash(gate),
      consentStampOf(gate),
      nextSteps.next,
      last,
      now,
    )
  } catch {
    await countError(ref, deps, now, 'state_error')

    return finish(startedAt, 'skip', 'state_error')
  }
  const after = await standing(input, gate).catch(() => ({ reason: 'read_failed' as ReadsReason }))

  if ('reason' in after) {
    await deps.store.discard(key).catch(() => undefined)

    return finish(startedAt, 'skip', after.reason)
  }

  return finish(startedAt, outcome, clean, wake ? { wakeNote: wake.note } : {})
}

async function countError(ref: GateOwnerRef, deps: ReadsDeps, now: Date, reason: ReadsReason) {
  try {
    const { streak } = await deps.store.recordError(
      ref,
      { at: now, decision: 'skip', reason, errored: true },
      now,
    )

    if (streak >= READS_ERRORS_BEFORE_PAUSE)
      await pauseAfterErrors(ref, deps.store, now, deps.pauseDeps)
  } catch {
    // The skip already stands; a failed count only means the next error tries again.
  }
}
