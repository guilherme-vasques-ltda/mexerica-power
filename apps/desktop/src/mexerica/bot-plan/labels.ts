import { t } from '../../i18n/index.ts'
import { clockLabel } from '../clock-format/preference.ts'

import type { PlanProgress, PlanStatus, StepCheck } from './plan.ts'
import type { WorkState } from './workModel.ts'

/** Where the bot is, for the strip above the composer. */
export function stepLabel(progress: PlanProgress): string {
  const { step, total, next, partial } = progress

  if (partial) return t('Partial checklist')

  if (step === null) return t('All steps done')
  if (next === null) return t('Step {step} of {total}', { step, total })

  return t('Step {step} of {total} · Next: {next}', { step, total, next })
}

/** What the plan came to, for the line under an answer and the head of the checklist. */
export function summaryLabel({ total, done, finished, partial }: PlanProgress): string {
  if (partial) return t('Partial checklist')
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

/** Who vouches for a finished step. */
export function voucherLabel(checked: StepCheck | undefined): string {
  return checked ? t('The app checked') : t('The Bot says')
}

/** What the app saw for a finished step, or that it saw nothing. */
export function voucherDetail(checked: StepCheck | undefined): string {
  if (!checked) return t('The Bot says it did this. The app saw no proof of it.')
  const today = new Date(checked.at).toDateString() === new Date().toDateString()
  const time = clockLabel(checked.at, today ? undefined : { day: 'numeric', month: 'short' })

  return checked.kind === 'command'
    ? t('The app saw this command finish without errors ({time}).', { time })
    : t('The app saw this file being saved ({time}).', { time })
}
