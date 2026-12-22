import { t } from '../../i18n/index.ts'

import type { PlanProgress, PlanStatus } from './plan.ts'
import type { WorkState } from './workModel.ts'

/** Where the bot is, for the strip above the composer. */
export function stepLabel(progress: PlanProgress): string {
  const { step, total, next } = progress

  if (step === null) return t('All steps done')
  if (next === null) return t('Step {step} of {total}', { step, total })

  return t('Step {step} of {total} · Next: {next}', { step, total, next })
}

/** What the plan came to, for the line under an answer and the head of the checklist. */
export function summaryLabel({ total, done, finished }: PlanProgress): string {
  if (finished) return total === 1 ? t('1 step done') : t('{total} steps done', { total })
  if (done === 0) return total === 1 ? t('1 step planned') : t('{total} steps planned', { total })

  return t('{done} of {total} steps done', { done, total })
}

export function statusLabel(status: PlanStatus): string {
  switch (status) {
    case 'completed':
      return t('Done')
    case 'in_progress':
      return t('In progress')
    case 'pending':
      return t('To do')
    case 'dropped':
      return t('Skipped')
  }
}

export function workStateLabel(state: WorkState): string {
  switch (state) {
    case 'working':
      return t('Working')
    case 'waiting':
      return t('Waiting for you')
    case 'paused':
      return t('Paused')
    case 'completed':
      return t('Completed')
  }
}
