// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChartNoAxesColumn } from 'lucide-react'

import { t } from '../../i18n'

import { LazyTeamHomeView } from './teamLazyPages'
import { LazyNuphosDashboardsView } from './TeamToolLazyViews'

import type { ScopeRenderContext } from './context'

export function renderTeamHomePage(ctx: ScopeRenderContext) {
  return ctx.renderPage(
    'team.home',
    t('Stats'),
    <ChartNoAxesColumn className="size-3.5 text-tertiary" strokeWidth={1.8} />,
    <LazyTeamHomeView
      customBoardOpen={Boolean(ctx.nuphosDashboard)}
      customBoards={
        <LazyNuphosDashboardsView
          embedded
          teamId={ctx.scope.teamId}
          refreshKey={ctx.refreshKey}
          filter=""
          onCount={ctx.onCount}
          onLoading={ctx.onLoading}
          onOpenAgentChat={ctx.onOpenAgentChat}
          onOpenConversation={ctx.onOpenConversation}
          openDashboardId={ctx.nuphosDashboard?.dashboardId ?? null}
          viewRange={ctx.nuphosDashboard?.viewRange}
          onDashboardOpened={ctx.setNuphosDashboard}
          onDashboardsChange={ctx.setNuphosDashboards}
        />
      }
      teamId={ctx.scope.teamId}
      refreshKey={ctx.refreshKey}
      isTeamAdmin={ctx.isTeamAdmin}
      onOpenConversation={ctx.onOpenConversation}
      onOpenLink={ctx.onOpenNodeLink}
    />,
  )
}
