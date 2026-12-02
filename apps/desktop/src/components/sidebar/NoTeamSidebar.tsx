// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { AppRail } from '../../mexerica/shell/AppRail'
import { TopBar } from '../../mexerica/shell/TopBar'
import { useTopBar } from '../../mexerica/shell/useTopBar'

import { SidebarTeamSwitcher } from './header'
import { storedSidebarWidth } from './state'

import type { SidebarProps } from './types'

type Props = Pick<
  SidebarProps,
  | 'user'
  | 'onLogout'
  | 'onCreateTeam'
  | 'pendingInvitations'
  | 'onAcceptInvitation'
  | 'onRejectInvitation'
> & { loading: boolean }

/**
 * The sidebar before any team is open: teams loading, the backend unreachable,
 * or only invitations. Its icon rail has Settings (Help alone: the rest is a
 * team's), the invitations and the account, and nothing of a team, so no
 * team-scoped request can start without one.
 */
export function NoTeamSidebar({ loading, onCreateTeam, ...account }: Props) {
  // The window's top bar shows the loading switcher (or "Create or join team") and the logo.
  // Every pane draws this sidebar; only the active one fills the bar.
  const active = useWorkspacePane()?.active ?? true
  const topBar = useTopBar(
    <TopBar teamLoading={loading} showCreateTeam onCreateTeam={onCreateTeam} />,
    active,
  )

  // Under the top bar the list column is the same card the team's list sits in
  // (`.list-card`), empty: one sheet inset above and below it, on the canvas.
  if (topBar) {
    return (
      <>
        <AppRail {...account} />
        <div
          style={{ width: storedSidebarWidth() }}
          className="sidebar-surface relative flex-shrink-0"
        >
          <aside className="list-card absolute inset-x-0 flex flex-col" />
        </div>
      </>
    )
  }

  return (
    <>
      <AppRail {...account} />
      <aside
        style={{ width: storedSidebarWidth() }}
        className="sidebar-surface flex flex-shrink-0 flex-col"
      >
        <div className="titlebar-drag desk-titlebar-row flex-shrink-0" />
        <SidebarTeamSwitcher loading={loading} onCreateTeam={onCreateTeam} />
        <div className="flex-1" />
      </aside>
    </>
  )
}
