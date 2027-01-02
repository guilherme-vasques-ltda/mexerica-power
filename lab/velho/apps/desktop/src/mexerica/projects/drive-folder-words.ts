import { t } from '../../i18n'

import type { ProjectDraft } from './contract'

/** Who opens the folder, whoever sees the project. */
export function whoOpens({ visibility }: Pick<ProjectDraft, 'visibility'>, own: boolean) {
  if (own)
    return visibility === 'private'
      ? t('Only you open this folder.')
      : t('Only you open this folder, even with the project shared.')

  return visibility === 'team'
    ? t('Everyone in the team opens this folder.')
    : t('Everyone in the team opens this folder, even people who do not see the project.')
}

export const noFolderForMembers = () =>
  t('Drive cannot keep a folder for only some people, so this project gets none of its own.')

/** Whether creating this project also makes its folder: nobody chose another, or none. */
export const makesFolder = ({ driveFolder, visibility }: ProjectDraft) =>
  driveFolder === undefined && visibility !== 'members'

export function newFolderNote(draft: ProjectDraft, offered: boolean) {
  if (draft.driveFolder) return t('Everyone in the team opens this folder.')
  if (!offered || draft.driveFolder === null) return t('The project starts without a folder.')
  if (draft.visibility === 'members') return noFolderForMembers()

  return draft.visibility === 'private'
    ? t('Created with the project. Only you open it.')
    : t('Created with the project. Everyone in the team opens it.')
}
