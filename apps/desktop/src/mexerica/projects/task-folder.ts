import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { localProjectFolder } from './client'
import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders'
import { openProjectPage } from './project-page'

import type { ServerProject } from './contract'

/**
 * Where a new task of the project works on this computer, or null after saying why it cannot:
 * a chosen folder that moved sends the person to the project's page to choose it again.
 */
export async function projectFolderForTask(
  teamId: string,
  project: Pick<ServerProject, 'id' | 'folder'>,
): Promise<string | null> {
  try {
    return await localProjectFolder(teamId, project.folder, project.id)
  } catch (error) {
    if ((error as { status?: unknown } | null)?.status === FOLDER_MOVED) {
      toast.error(t('This project’s folder moved on this computer. Choose it again.'))
      openProjectPage(teamId, project.id)
    } else toast.apiError(t('Could not open the project'), error)

    return null
  }
}
