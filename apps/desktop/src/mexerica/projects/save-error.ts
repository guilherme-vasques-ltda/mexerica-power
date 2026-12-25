import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { ProjectError } from './client'

/** Says why a save failed; a project changed elsewhere is never written over. */
export function projectSaveFailed(error: unknown) {
  if (error instanceof ProjectError && error.status === 409)
    toast.error(
      t('Someone else changed this project. Open it again to see the changes before saving.'),
    )
  else
    toast.apiError(t('Could not save the project'), error, {
      fallback: t('Try again in a moment.'),
    })
}
