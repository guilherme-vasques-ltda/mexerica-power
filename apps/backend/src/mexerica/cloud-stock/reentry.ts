import { AppError } from '@/lib/errors'

import { admit } from './operator'
import { hasReentryWipe } from './reentry-proof'
import { stockMachines } from './store'

import type { Operator } from './operator'
import type { ReentryIsolationProof } from './store'

export type ReentryWipeEvidence = Pick<
  ReentryIsolationProof,
  'machineId' | 'generation' | 'method' | 'reference'
>
export type VerifyReentryWipe = (evidence: ReentryIsolationProof) => Promise<boolean>

export async function confirmReentryWipe(
  operator: Operator,
  machineId: string,
  evidence: ReentryWipeEvidence,
  verify: VerifyReentryWipe,
  now: Date,
) {
  await admit(operator, 'stock.machine.reentry.wipe', now)
  const machine = await stockMachines().findOne({ _id: machineId })

  if (!machine) throw new AppError(404, 'not_found', 'Machine not found')
  if (!machine.reentryRequired || !Number.isSafeInteger(machine.reentryGeneration))
    throw new AppError(409, 'reentry_not_required', 'This machine is not awaiting re-entry')
  if (
    evidence.machineId !== machineId ||
    evidence.generation !== machine.reentryGeneration ||
    evidence.method !== 'wiped' ||
    !/^[\w-]{1,64}$/.test(evidence.reference)
  )
    throw new AppError(
      409,
      'reentry_evidence_mismatch',
      'The wipe evidence does not match this install',
    )
  const proof: ReentryIsolationProof = {
    ...evidence,
    operatorId: operator.id,
    at: now,
  }

  if (machine.reentryIsolation) {
    if (
      machine.reentryIsolation.machineId === proof.machineId &&
      machine.reentryIsolation.generation === proof.generation &&
      machine.reentryIsolation.method === proof.method &&
      machine.reentryIsolation.reference === proof.reference
    )
      return
    throw new AppError(409, 'reentry_evidence_recorded', 'Wipe evidence is already recorded')
  }
  if (!(await verify(proof)))
    throw new AppError(409, 'isolation_unproven', 'The computer wipe is not confirmed')
  const saved = await stockMachines().updateOne(
    {
      _id: machineId,
      generation: machine.generation,
      reentryRequired: true,
      reentryGeneration: machine.reentryGeneration,
      reentryIsolation: { $exists: false },
    },
    { $set: { reentryIsolation: proof } },
  )

  if (!saved.matchedCount) throw new AppError(409, 'machine_changed', 'Machine changed meanwhile')
}
