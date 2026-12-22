import type { WorkflowCancelledStage, WorkflowRun, WorkflowStage } from './model.ts'

export type StageState =
  | 'done'
  | 'current'
  | 'waiting'
  | 'pending'
  | 'failed'
  | 'stopped'
  | 'skipped'
  | WorkflowCancelledStage

/** The state of each stage of a run, from its status and current stage index. */
export function stageStates(
  stages: readonly WorkflowStage[],
  run: Pick<WorkflowRun, 'status' | 'stageIndex' | 'cancelledStage'>,
): StageState[] {
  return stages.map((stage, index) => {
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
    if (run.status === 'waiting_approval' && stage.kind === 'human_approval') return 'waiting'

    return 'current'
  })
}
