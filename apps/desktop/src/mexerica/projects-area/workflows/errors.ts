import { toast } from '../../../components/ui/toast.ts'
import { t } from '../../../i18n/index.ts'

import {
  isAutomationNotStopped,
  isConfirmationOff,
  isConfirmationRequestInvalid,
  isConfirmationSourceInvalid,
  isRepairBusy,
  isRepairChanged,
  isRepairConversationShared,
  isRepairNotOwner,
  isRepairOff,
  isTooManyRuns,
  isWorkflowConflict,
  isWorkflowCreatorGone,
  isWorkflowDisabled,
  isWorkflowForbidden,
  isWorkflowInvalidSession,
  isWorkflowMissing,
  isWorkflowOpenRuns,
  isWorkflowRepeatCheckRequired,
} from './client.ts'

function repairProblem(error: unknown): string | null {
  if (isRepairChanged(error))
    return t('The automation changed. Review what is shown and decide again.')
  if (isRepairNotOwner(error)) return t('Only the person who created this workflow can do this.')
  if (isRepairConversationShared(error))
    return t(
      'Other people can read the conversation of this workflow. Create the workflow in a conversation only you can read.',
    )
  if (isRepairOff(error)) return t('Repairs are turned off on this server.')
  if (isRepairBusy(error)) return t('The repair is still being checked. Try again in a moment.')
  if (isAutomationNotStopped(error)) return t('This automation is no longer stopped.')

  return null
}

/** Says in words why a workflow action failed; anything unexpected goes through toast.apiError. */
export function notifyWorkflowError(
  error: unknown,
  fallbackTitle: string,
  typedInput = false,
): void {
  const repair = repairProblem(error)

  if (repair) {
    toast.error(repair)

    return
  }
  if (isConfirmationSourceInvalid(error)) {
    toast.error(fallbackTitle, t('Check the webhook, event and timeout'))

    return
  }
  if (isConfirmationRequestInvalid(error)) {
    toast.error(fallbackTitle, t('Check the request and try again.'))

    return
  }
  if (isConfirmationOff(error)) {
    toast.error(fallbackTitle)

    return
  }
  if (isTooManyRuns(error)) {
    toast.error(
      t(
        'This workflow already has too many open runs, counting the ones that wait for you. Finish or cancel one first.',
      ),
    )

    return
  }
  if (isWorkflowDisabled(error)) {
    toast.error(t('This workflow is off. Turn it on to start a run.'))

    return
  }
  if (isWorkflowCreatorGone(error)) {
    toast.error(
      t(
        'This workflow cannot start: the person who created it lost access to this project, or its Bot conversation left the project. Create another workflow.',
      ),
    )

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
  if (isWorkflowRepeatCheckRequired(error)) {
    toast.error(t('Check before repeating'))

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
  toast.apiError(
    fallbackTitle,
    error,
    typedInput ? { fallback: t('Check your connection and try again.') } : undefined,
  )
}
