// Repairs (MEP-1627) in words: how far the change of a repair stage got and what it means. "On" and
// "fixed" are different: only a run after the change proves it.
import { t } from '../../../i18n/index.ts'

import type {
  WorkflowRepairPhase,
  WorkflowRepairStep,
  WorkflowRun,
  WorkflowStage,
} from './model.ts'

export const repairsAutomation = (stages: readonly WorkflowStage[]): boolean =>
  stages.some((stage) => stage.kind === 'repair_action')

/** The phase to show: a cancelled run stops waiting, but what it changed stays. */
export function repairPhase(
  step: WorkflowRepairStep,
  status: WorkflowRun['status'],
): WorkflowRepairPhase | undefined {
  if (status !== 'cancelled') return step.phase
  if (step.phase === 'awaiting') return undefined

  return step.phase === 'watching' ? 'unconfirmed' : step.phase
}

export function repairStepOf(run: Pick<WorkflowRun, 'repair'>, stageKey: string | undefined) {
  return run.repair?.steps.find((step) => step.stageKey === stageKey)
}

export function repairPhaseLabel(phase: WorkflowRepairPhase): string {
  switch (phase) {
    case 'awaiting':
      return t('Waiting for approval')
    case 'refused':
      return t('Not approved')
    case 'executing':
      return t('In progress')
    case 'uncertain':
      return t('Uncertain result')
    case 'watching':
      return t('On, waiting for the next run')
    case 'confirmed':
      return t('Fixed')
    case 'unconfirmed':
      return t('Not proved')
    case 'broken':
      return t('Still failing')
    case 'failed':
      return t('Failed')
    case 'unavailable':
      return t('No longer needed')
    case 'undoing':
      return t('Undoing…')
    case 'undone':
      return t('Undone')
    case 'undo_blocked':
    case 'undo_failed':
      return t('Not undone')
  }
}

/** One sentence about the automation as it is now. */
export function repairPhaseText(phase: WorkflowRepairPhase): string {
  switch (phase) {
    case 'awaiting':
      return t(
        'Turning it on does not mean it is fixed: the next run shows that. You can turn it off again, but what a run sends or changes cannot be taken back.',
      )
    case 'refused':
      return t('The change was not approved. The automation stays off.')
    case 'executing':
      return t('Turning the automation on…')
    case 'uncertain':
      return t('Checking whether the automation turned on. Nothing is repeated on its own.')
    case 'watching':
      return t('The automation is on. The next run shows whether it is fixed.')
    case 'confirmed':
      return t('The automation ran to the end after it was turned on.')
    case 'unconfirmed':
      return t('No run finished after it was turned on, so nothing proves it is fixed.')
    case 'broken':
      return t('The automation is on, but it failed again.')
    case 'failed':
      return t('The automation could not be turned on.')
    case 'unavailable':
      return t('The automation is already on, changed or no longer exists.')
    case 'undoing':
      return t('Turning the automation off…')
    case 'undone':
      return t(
        'The automation is off again. What its runs sent or changed meanwhile was not taken back.',
      )
    case 'undo_blocked':
      return t('Someone changed the automation after this repair, so it was not turned off.')
    case 'undo_failed':
      return t('The automation could not be turned off and may still be on.')
  }
}
