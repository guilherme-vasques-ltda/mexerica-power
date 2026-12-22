// Workflows (MEP-1627): what the apps read about a repair. Its details belong to its owner; the rest
// of the project sees only how far each action got.
import { APPLIED_PHASES } from './types'

import type { RunStatus } from '../policy'
import type { WorkflowRun } from '../store'
import type { RepairDecision, RepairPreview, RepairStep } from './types'

const iso = (date: Date | null | undefined) => date?.toISOString() ?? null

const presentPreview = (preview: RepairPreview) => ({
  version: preview.version,
  name: preview.name,
  failures: preview.failures,
  stoppedAt: iso(preview.stoppedAt),
  lastGoodRunAt: iso(preview.lastGoodRunAt),
})

const presentStep = (step: RepairStep, mine: boolean) => ({
  stageKey: step.stageKey,
  action: step.action,
  phase: step.phase,
  preview: mine && step.preview ? presentPreview(step.preview) : null,
  approvedAt: iso(step.approvedAt),
  proofAt: iso(step.proofAt),
  undoneAt: iso(step.undoneAt),
})

/** What its owner may answer now. */
function choices(status: RunStatus, steps: RepairStep[], stageKey?: string): RepairDecision[] {
  const step = steps.find((row) => row.stageKey === stageKey)

  if (status !== 'waiting_approval' || !step) return []
  if (step.phase === 'awaiting') return ['approve', 'reject']

  return steps.some((row) => APPLIED_PHASES.includes(row.phase)) ? ['undo', 'keep'] : []
}

export const isRepairPrivate = (run: WorkflowRun, viewerId: string): boolean =>
  run.repair !== undefined && run.repair.ownerUserId !== viewerId

export function repairView(run: WorkflowRun, viewerId: string) {
  if (!run.repair) return null
  const { steps } = run.repair
  const mine = !isRepairPrivate(run, viewerId)
  const stageKey = run.definitionSnapshot.stages[run.stageIndex]?.key

  return {
    mine,
    steps: steps.map((step) => presentStep(step, mine)),
    choices: mine ? choices(run.status, steps, stageKey) : [],
  }
}
