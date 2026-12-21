// Mexerica (MEP-1574, slice 7): "Test the check". It reads the same steps the real run reads and says
// what would happen, but it never wakes the Bot, never starts a turn, never counts an error, never
// pauses anything and never writes the state. The result carries that as fixed zeros.
import { config } from '@/config'

import { releaseGateSlot, tryAcquireGateSlot } from '../concurrency'

import { ReadsFailure } from './failure'
import { gateStateKey, readsConfigHash } from './state'
import { evaluateSteps, wakeNoteFor } from './steps'
import { READS_DEFAULT_TIMEOUT_MS } from './types'

import type { ReadsDeps } from './runner'
import type { ReadsGateBody } from './validate'
import type { ReadsReason, TaskStatus } from './types'

export type ReadsTestStep = { matched: boolean; count?: number; status?: TaskStatus }

export type ReadsTestResult = {
  decision: 'pass' | 'skip'
  reason: ReadsReason
  /** True only for a pass: the Bot would be woken by a real run. */
  wouldWake: boolean
  wakeNote?: string
  steps: ReadsTestStep[]
  /** A test never spends tokens, starts a turn or writes state; these say so on purpose. */
  tokens: 0
  turnsStarted: 0
  stateWritten: false
}

const result = (
  decision: 'pass' | 'skip',
  reason: ReadsReason,
  extra: Partial<ReadsTestResult> = {},
): ReadsTestResult => ({
  decision,
  reason,
  wouldWake: decision === 'pass',
  steps: [],
  tokens: 0,
  turnsStarted: 0,
  stateWritten: false,
  ...extra,
})

export type ReadsTestInput = {
  gate: ReadsGateBody
  userId: string
  teamId: string
  /** The Trigger or Loop being edited, so the test compares with what its real runs saw. */
  source?: { source: 'trigger' | 'loop'; sourceId: string }
  enabled: boolean
  deps: ReadsDeps
}

export async function testReadsGate(input: ReadsTestInput): Promise<ReadsTestResult> {
  const { gate, userId, teamId, deps } = input

  if (!input.enabled) return result('skip', 'reads_gates_disabled')
  if (!tryAcquireGateSlot(config.mexericaScheduledGate.maxConcurrent)) return result('skip', 'busy')
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    const work = (async () => {
      if (!(await deps.isMember(userId, teamId))) throw new ReadsFailure('team_missing')
      const stored = input.source
        ? await deps.store.load(gateStateKey(input.source.source, input.source.sourceId))
        : null
      const prev = stored?.configHash === readsConfigHash(gate) ? stored.steps : undefined

      return await evaluateSteps(gate, prev, { userId, teamId }, deps.port, deps.now())
    })()
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => {
          reject(new ReadsFailure('timeout'))
        },
        deps.timeoutMs ?? gate.timeoutMs ?? READS_DEFAULT_TIMEOUT_MS,
      )
    })
    const evaluated = await Promise.race([work, limit])
    const steps = evaluated.outcomes.map(({ matched, count, status }) => ({
      matched,
      ...(count !== undefined ? { count } : {}),
      ...(status !== undefined ? { status } : {}),
    }))

    if (evaluated.outcome === 'baseline') return result('skip', 'baseline_recorded', { steps })
    if (evaluated.outcome === 'no_match') return result('skip', 'no_change', { steps })

    return result('pass', 'condition_met', {
      steps,
      wakeNote: wakeNoteFor(gate, evaluated.outcomes),
    })
  } catch (error) {
    return result('skip', error instanceof ReadsFailure ? error.reason : 'read_failed')
  } finally {
    clearTimeout(timer)
    releaseGateSlot()
  }
}
