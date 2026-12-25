import { atlasError, parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { ProjectError } from './client'

/**
 * A project the server does not find, in the app's language: deleted and never shown to this person
 * read the same. Only for a request about the project itself, because the server gives this code to
 * a note that is gone too.
 */
export function projectGone(error: unknown): unknown {
  const { code } = parseAtlasError(error)

  return code === 'project_not_found'
    ? atlasError({ code, message: t('This project is no longer available.') })
    : error
}

/** Says why a save failed; a project changed elsewhere is never written over. */
export function projectSaveFailed(error: unknown) {
  if (error instanceof ProjectError && error.status === 409)
    toast.error(
      t('Someone else changed this project. Open it again to see the changes before saving.'),
    )
  else
    toast.apiError(t('Could not save the project'), projectGone(error), {
      fallback: t('Try again in a moment.'),
    })
}
