import { t } from '../../../i18n'
import { leaveProjectPage } from '../../projects/project-page'
import { useProjectManagementEnabled, useProjectsAreaEnabled } from '../../projects/queries'

/** Where the Home crumb of a project's page goes: the management list, the Projects area or Tasks. */
export function useProjectHome(teamId: string) {
  const listed = useProjectManagementEnabled(teamId)
  const area = useProjectsAreaEnabled(teamId) || listed

  return {
    home: area ? t('Projects') : t('Tasks'),
    goHome: () => leaveProjectPage(teamId, area, listed),
  }
}
