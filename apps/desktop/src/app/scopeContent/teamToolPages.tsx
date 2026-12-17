// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Archive,
  CalendarDays,
  ChartLine,
  ClipboardList,
  HeartPulse,
  Inbox,
  Network,
  Palette,
  ScrollText,
  Users,
} from 'lucide-react'

import { dashboardsPageTitle } from '../../dashboards/view/pageTitle'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { DRIVE_NAV_ITEMS } from '../../lib/teamOverviewNav'
import { toAbsoluteAtlasUrl } from '../../lib/webBaseUrl'
import { AreaGate } from '../../mexerica/areas/AreaOff'
import { BERGA_TOWER_PAGE } from '../../mexerica/berga/page'
import { renderBergaTower } from '../../mexerica/berga/TowerPage'
import { renderMexericaTeamPage } from '../../mexerica/team-pages'
import { ArchivedChatsView } from '../../views/ArchivedChatsView'
import { BrowserView } from '../../views/BrowserView'
import { InboxView } from '../../views/InboxView'
import { MonitoringView } from '../../views/MonitoringView'
import { PlansView } from '../../views/PlansView'
import { RuntimeFilesView } from '../../views/RuntimeFilesView'
import { TeamMembersView } from '../../views/TeamMembersView'

import { renderTeamHomePage } from './teamHomePage'
import {
  LazyArchitectureView,
  LazyArtifactView,
  LazyAuditLogView,
  LazyAutomationCalendarView,
  LazyDesignsView,
  LazyDesktopView,
  LazyDriveView,
  LazyNuphosDashboardsView,
  LazyTerminalView,
} from './TeamToolLazyViews'

import type { ScopeRenderContext } from './context'
import type { ReactNode } from 'react'

// eslint-disable-next-line sonarjs/function-return-type
export function renderTeamToolPages(ctx: ScopeRenderContext): ReactNode | undefined {
  const {
    scope,
    active,
    currentUserId,
    filter,
    onFilterChange,
    refreshKey,
    architectureDetail,
    setArchitectureDetail,
    designDetail,
    setDesignDetail,
    nuphosDashboard,
    nuphosDashboards,
    restoredTitle,
    setNuphosDashboard,
    onCount,
    onLoading,
    onOpenAgentChat,
    onOpenConversation,
    renderPage,
  } = ctx

  if (scope.kind !== 'team') return undefined
  const mexerica = renderMexericaTeamPage(ctx)

  if (mexerica) return mexerica
  if (active === 'team.home') return renderTeamHomePage(ctx)

  const drive = DRIVE_NAV_ITEMS.find((item) => item.key === active)

  if (drive) return <LazyDriveView ctx={ctx} page={drive.key} />
  if (active === BERGA_TOWER_PAGE) return renderBergaTower(ctx)

  if (active === 'team.schedule') {
    return renderPage(
      'team.schedule',
      t('Automation calendar'),
      <CalendarDays className="size-3.5 text-tertiary" strokeWidth={1.8} />,
      <AreaGate userId={currentUserId} area="agenda" name={t('Automation calendar')}>
        <LazyAutomationCalendarView
          key={JSON.stringify([scope.teamId, currentUserId])}
          teamId={scope.teamId}
          userId={currentUserId}
          onOpenConversation={onOpenConversation}
        />
      </AreaGate>,
    )
  }

  if (active === 'team.files') {
    return (
      <RuntimeFilesView
        key={filter}
        teamId={scope.teamId}
        filePath={filter}
        onOpenConversation={onOpenConversation}
      />
    )
  }

  if (active === 'team.artifact') {
    return (
      <LazyArtifactView
        key={filter}
        teamId={scope.teamId}
        artifactId={filter}
        onAskAgent={(prompt) => ctx.openInChat(prompt, { mode: 'text' })}
        onOpenDesign={(designId) =>
          ctx.onOpenNodeLink(
            toAbsoluteAtlasUrl(
              pageLocationForNavigation(
                emptyNavigation(scope, 'team.designs', {
                  designDetail: { designId, designName: 'Design' },
                }),
              ).href,
            ),
          )
        }
      />
    )
  }

  if (active === 'team.terminal') return <LazyTerminalView teamId={scope.teamId} filter={filter} />

  if (active === 'team.desktop') {
    return <LazyDesktopView teamId={scope.teamId} filter={filter} onFilterChange={onFilterChange} />
  }

  if (active === 'team.browser') {
    return (
      <BrowserView
        teamId={scope.teamId}
        url={ctx.browserUrl}
        onNavigate={ctx.onBrowserNavigate}
        onComment={(text, filePaths) => ctx.openInChat(text, { mode: 'text', filePaths })}
      />
    )
  }

  if (active === 'team.members') {
    return renderPage(
      'team.members',
      t('Members'),
      <Users className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <TeamMembersView
        teamId={scope.teamId}
        currentUserId={currentUserId}
        filter={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
      />,
    )
  }
  if (active === 'team.archived-chats') {
    return renderPage(
      'team.archived-chats',
      t('Archived'),
      <Archive className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <ArchivedChatsView
        teamId={scope.teamId}
        filter={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
        onOpenConversation={onOpenConversation}
      />,
    )
  }
  if (active === 'team.inbox') {
    return renderPage(
      'team.inbox',
      t('Inbox'),
      <Inbox className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <InboxView
        teamId={scope.teamId}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
        onOpenConversation={onOpenConversation}
      />,
    )
  }
  if (active === 'team.plans') {
    return renderPage(
      'team.plans',
      t('Plans'),
      <ClipboardList className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <PlansView teamId={scope.teamId} filter={filter} onOpenInChat={ctx.onOpenPlanInChat} />,
    )
  }
  if (active === 'team.audit') {
    return renderPage(
      'team.audit',
      t('Audit log'),
      <ScrollText className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <LazyAuditLogView
        teamId={scope.teamId}
        refreshKey={refreshKey}
        filter={filter}
        onCount={onCount}
        onLoading={onLoading}
        onOpenConversation={ctx.onOpenAuditConversation}
      />,
    )
  }
  if (active === 'team.dashboards') {
    return renderPage(
      'team.dashboards',
      dashboardsPageTitle({ nuphosDashboard, nuphosDashboards, restoredTitle }),
      <ChartLine className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <LazyNuphosDashboardsView
        teamId={scope.teamId}
        refreshKey={refreshKey}
        filter={filter}
        onCount={onCount}
        onLoading={onLoading}
        onOpenAgentChat={onOpenAgentChat}
        onOpenConversation={onOpenConversation}
        openDashboardId={nuphosDashboard?.dashboardId ?? null}
        viewRange={nuphosDashboard?.viewRange}
        onDashboardOpened={setNuphosDashboard}
        onDashboardsChange={ctx.setNuphosDashboards}
      />,
    )
  }
  const visualProps = {
    teamId: scope.teamId,
    refreshKey,
    filter,
    onCount,
    onLoading,
    onOpenAgentChat: (text: string, options?: { send?: boolean; draftTask?: boolean }) =>
      options?.draftTask || options?.send
        ? onOpenAgentChat(text, { send: !options.draftTask })
        : ctx.openInChat(text, { mode: 'text' }),
  }

  if (active === 'team.architecture') {
    return renderPage(
      'team.architecture',
      t('Architecture'),
      <Network className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <LazyArchitectureView
        {...visualProps}
        focus={architectureDetail?.focus}
        openDiagramId={architectureDetail?.diagramId ?? null}
        onOpenDiagram={(id, name) => setArchitectureDetail({ diagramId: id, diagramName: name })}
        onCloseDiagram={() => setArchitectureDetail(null)}
        onRenameDiagram={(name) => {
          if (architectureDetail)
            setArchitectureDetail({ ...architectureDetail, diagramName: name })
        }}
        onOpenUrl={ctx.onOpenNodeLink}
      />,
    )
  }
  if (active === 'team.designs') {
    return renderPage(
      'team.designs',
      t('Designs'),
      <Palette className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <LazyDesignsView
        {...visualProps}
        approval={designDetail?.approval}
        openDesignId={designDetail?.designId ?? null}
        openDesignName={designDetail?.designName ?? null}
        onOpenDesign={(id, name) => setDesignDetail({ designId: id, designName: name })}
        onCloseDesign={() => setDesignDetail(null)}
        onRenameDesign={(name) => {
          if (designDetail) setDesignDetail({ ...designDetail, designName: name })
        }}
      />,
    )
  }
  if (active === 'team.monitoring') {
    return renderPage(
      'team.monitoring',
      t('Monitoring'),
      <HeartPulse className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <MonitoringView
        teamId={scope.teamId}
        filter={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
        onOpenAgentChat={onOpenAgentChat}
        onOpenConnectors={() => ctx.onSelectActive('team.integrations')}
      />,
    )
  }

  return undefined
}
