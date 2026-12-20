import { toast } from '../../../components/ui/toast.ts'
import { t } from '../../../i18n/index.ts'

import {
  isTooManyRuns,
  isWorkflowConflict,
  isWorkflowDisabled,
  isWorkflowForbidden,
  isWorkflowInvalidSession,
  isWorkflowMissing,
  isWorkflowOpenRuns,
} from './client.ts'

/** Says in words why a workflow action failed; anything unexpected goes through toast.apiError. */
export function notifyWorkflowError(error: unknown, fallbackTitle: string): void {
  if (isTooManyRuns(error)) {
    toast.error(t('This workflow already has too many open runs. Finish or cancel one first.'))

    return
  }
  if (isWorkflowDisabled(error)) {
    toast.error(t('This workflow is off. Turn it on to start a run.'))

    return
  }
  if (isWorkflowOpenRuns(error)) {
    toast.error(t('This workflow still has open runs. Finish or cancel them first.'))

    return
  }
  if (isWorkflowInvalidSession(error)) {
    toast.error(t('Choose one of your Bot conversations in this project.'))

    return
  }
  if (isWorkflowConflict(error)) {
    toast.error(t('This run changed before your action. Try again.'))

    return
  }
  if (isWorkflowForbidden(error)) {
    toast.error(t('You cannot change workflows in this project.'))

    return
  }
  if (isWorkflowMissing(error)) {
    toast.error(t('This workflow is no longer available.'))

    return
  }
  toast.apiError(fallbackTitle, error)
}
