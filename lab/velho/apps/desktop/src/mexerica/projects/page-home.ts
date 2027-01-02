import { leaveProjectPage } from './project-page'
import { useProjectManagementEnabled, useProjectsAreaEnabled } from './queries'

/** Where a project's pages lead back to: the management list, the Projects area or Tasks. */
export function useProjectPageHome(teamId: string) {
  const listed = useProjectManagementEnabled(teamId)
  const area = useProjectsAreaEnabled(teamId) || listed

  return { area, listed, onClose: () => leaveProjectPage(teamId, area, listed) }
}
