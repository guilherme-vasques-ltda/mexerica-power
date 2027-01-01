// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { SidebarHeaderBar, SidebarTeamSwitcher } from '../../components/sidebar/header'

import type { TopBarProps } from './TopBar'
import type { ReactNode } from 'react'

export type SidebarHeaderProps = TopBarProps & {
  collapsed: boolean
  onSearch?: () => void
  /** The area's title, and BERGA's row with the Bots, drawn first in the list card, above the search. */
  berga?: ReactNode
}

/** The header the list drew before the top bar: the 44px strip and the team switcher. */
export function SidebarOwnHeader({
  teamSegment,
  teamId: _teamId,
  onOpenComputers: _computers,
  onOpenSettings,
  onOpenMyPreferences: _preferences,
  onCreateTeam,
  onLogout,
  canGoBack = false,
  canGoForward = false,
  ...header
}: SidebarHeaderProps) {
  return (
    <>
      <SidebarHeaderBar {...header} canGoBack={canGoBack} canGoForward={canGoForward} />
      <SidebarTeamSwitcher
        loading={false}
        teamSegment={teamSegment}
        onOpenSettings={onOpenSettings}
        onCreateTeam={onCreateTeam}
        onLogout={onLogout}
      />
    </>
  )
}
