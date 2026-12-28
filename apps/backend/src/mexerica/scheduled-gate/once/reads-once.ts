// One-time checks (MEP-1554): the closed list of reads (MEP-1574), compared once with where the data
// stood when the check was scheduled. The server's switch, the membership and the private
// conversation are checked at the moment of the read.
import { config } from '@/config'

import { releaseGateSlot, tryAcquireGateSlot } from '../concurrency'
import { liveDestinationPrivate } from '../reads/destination'
import { ReadsFailure, withTimeout } from '../reads/failure'
import { liveReadsPort } from '../reads/reader'
import { evaluateSteps } from '../reads/steps'
import { READS_DEFAULT_TIMEOUT_MS } from '../reads/types'

import type { ReadsGate, ReadsReason } from '../reads/types'
import type { GateEvaluationContext, GateEvaluationResult } from '../types'
import type { ScheduledCheck } from './store'

export async function runReadsOnce(
  row: ScheduledCheck,
  gate: ReadsGate,
  overrides: Pick<GateEvaluationContext, 'reads' | 'readsGatesEnabled'>,
): Promise<GateEvaluationResult> {
  const startedAt = Date.now()
  const finish = (decision: 'pass' | 'skip', reason: ReadsReason, errored = false) => ({
    decision,
    kind: 'reads' as const,
    reason,
    ...(errored ? { errored } : {}),
    durationMs: Date.now() - startedAt,
  })

  if (!(overrides.readsGatesEnabled ?? config.mexericaGateReads.enabled))
    return finish('skip', 'reads_gates_disabled', true)
  if (!tryAcquireGateSlot(config.mexericaScheduledGate.maxConcurrent))
    return finish('skip', 'busy', true)

  try {
    const work = (async () => {
      if (!(await liveDestinationPrivate(row.userId, row.teamId, row.sessionId)))
        throw new ReadsFailure('destination_shared')
      const owner = { userId: row.userId, teamId: row.teamId }
      const port = overrides.reads?.port ?? liveReadsPort

      return evaluateSteps(gate, row.baseline, owner, port, new Date())
    })()
    const { outcome } = await withTimeout(work, gate.timeoutMs ?? READS_DEFAULT_TIMEOUT_MS)

    return outcome === 'match' ? finish('pass', 'condition_met') : finish('skip', 'no_change')
  } catch (error) {
    return finish('skip', error instanceof ReadsFailure ? error.reason : 'read_failed', true)
  } finally {
    releaseGateSlot()
  }
}
