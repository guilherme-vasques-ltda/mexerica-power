// The New Tab's workspace rows, led by the Projects area only while the server offers it (MEP-625).
import { FolderKanban } from 'lucide-react'

import { t } from '../../i18n'
import { TEAM_WORKSPACE_NAV_ITEMS } from '../../lib/teamOverviewNav'

import { useProjectsAreaEnabled } from './queries'

export function useWorkspaceNavItems(teamId: string) {
  const area = useProjectsAreaEnabled(teamId)

  return area
    ? [
        { key: 'team.projects', label: t('Projects'), icon: FolderKanban },
        ...TEAM_WORKSPACE_NAV_ITEMS,
      ]
    : TEAM_WORKSPACE_NAV_ITEMS
}
