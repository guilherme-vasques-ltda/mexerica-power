import { repairPhase, repairStepOf } from './repair.ts'

import type {
  WorkflowCancelledStage,
  WorkflowRepairPhase,
  WorkflowRun,
  WorkflowStage,
} from './model.ts'

export type StageState =
  | 'done'
  | 'queued'
  | 'current'
  | 'waiting'
  | 'pending'
  | 'failed'
  | 'stopped'
  | 'skipped'
  | 'set_aside'
  | 'confirmed'
  | WorkflowCancelledStage
  | `repair_${WorkflowRepairPhase}`

/** The state of each stage of a run, from its status and current stage index. */
export function stageStates(
  stages: readonly WorkflowStage[],
  run: Pick<
    WorkflowRun,
    'status' | 'stageIndex' | 'cancelledStage' | 'repair' | 'failure' | 'setAside'
  >,
): StageState[] {
  return stages.map((stage, index): StageState => {
    const step = run.status === 'paused' ? undefined : repairStepOf(run, stage.key)
    const phase = step && repairPhase(step, run.status)

    if (phase) return `repair_${phase}`

    const aside = run.setAside?.find((row) => row.stageKey === stage.key)

    if (aside) return aside.choice === 'skip' ? 'set_aside' : 'confirmed'
    if (run.failure && index === run.stageIndex) return 'failed'
    if (run.status === 'completed') return 'done'
    if (run.status === 'cancelled') {
      if (index < run.stageIndex) return 'done'
      if (index > run.stageIndex) return 'skipped'

      return run.cancelledStage ?? 'stopped'
    }
    if (run.status === 'failed') {
      if (index < run.stageIndex) return 'done'

      return index === run.stageIndex ? 'failed' : 'pending'
    }
    if (index < run.stageIndex) return 'done'
    if (index > run.stageIndex) return 'pending'
    if (run.status === 'queued') return 'queued'
    if (run.status === 'waiting_approval' && stage.kind === 'human_approval') return 'waiting'

    return 'current'
  })
}
