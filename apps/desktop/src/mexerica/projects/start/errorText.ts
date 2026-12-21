import { t } from '../../../i18n'

import type { StartErrorKind } from '../../../../shared/mexerica/project-start'

export function startErrorText(kind: StartErrorKind | undefined) {
  if (kind === 'auth')
    return t(
      "The folder is ready on this computer. Your GitHub account can't create repositories here. Create it on GitHub and use Clone by link.",
    )
  if (kind === 'exists')
    return t('The folder is ready on this computer. A repository with this name already exists.')

  return t(
    "The folder is ready on this computer, but GitHub didn't answer. Publish it to GitHub from Folders later.",
  )
}

export function publishErrorText(error: { code?: string; files?: string[] }) {
  if (error.code === 'secret-files')
    return t(
      'Some files look like secrets and were not saved: {files}. Add them to .gitignore and try again.',
      { files: (error.files ?? []).join(', ') },
    )
  if (error.code === 'has-origin') return t('This folder already sends to another place.')
  if (error.code === 'unavailable')
    return t('This folder is in the middle of a Git operation. Finish it and try again.')
  if (error.code === 'auth')
    return t(
      "Your GitHub account can't create repositories here. Create it on GitHub and use Clone by link.",
    )
  if (error.code === 'exists') return t('A repository with this name already exists.')
  if (error.code === 'network')
    return t("GitHub didn't answer. Check your connection and try again.")

  return t("Couldn't publish this folder. Try again.")
}
