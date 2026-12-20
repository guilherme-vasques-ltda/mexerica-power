import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import { isDeliverableConflict, isDeliverableForbidden, isDeliverableMissing } from './client'

/** Says in words why a change failed; a conflict goes to `onConflict`, which offers a reload. */
export function reportDeliverableError(error: unknown, title: string, onConflict: () => void) {
  if (isDeliverableConflict(error)) onConflict()
  else if (isDeliverableForbidden(error)) toast.error(t('You cannot change this deliverable.'))
  else if (isDeliverableMissing(error)) toast.error(t('This deliverable is no longer available.'))
  else toast.apiError(title, error)
}
