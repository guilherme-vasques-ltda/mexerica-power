// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import { t } from '../../i18n'
import { AreaGate } from '../../mexerica/areas/AreaOff'
import { DRIVE_BROWSER, driveBrowserIntent } from '../../mexerica/drive/contract'

import type { NuphosDashboardsView } from '../../dashboards/NuphosDashboardsView'
import type { DrivePage } from '../../lib/teamOverviewNav'
import type { AutomationCalendarView } from '../../mexerica/calendar/AutomationCalendarView'
import type { ArchitectureView } from '../../views/ArchitectureView'
import type { ArtifactView } from '../../views/ArtifactView'
import type { AuditLogView } from '../../views/AuditLogView'
import type { DesignsView } from '../../views/DesignsView'
import type { DesktopView } from '../../views/DesktopView'
import type { TeamHomeView } from '../../views/TeamHomeView'
import type { TerminalView } from '../../views/TerminalView'
import type { ScopeRenderContext } from './context'
import type { ComponentProps } from 'react'

const fallback = <div className="h-full min-w-0 flex-1" />

const NuphosDashboardsInner = lazy(() =>
  import('../../dashboards/NuphosDashboardsView').then((m) => ({
    default: m.NuphosDashboardsView,
  })),
)
const DriveInner = lazy(() =>
  import('../../mexerica/drive/DriveView').then((m) => ({ default: m.DriveView })),
)

export function LazyDriveView({ ctx, page }: { ctx: ScopeRenderContext; page: DrivePage }) {
  const browseOnly = page === 'team.drive' && ctx.filter.startsWith(DRIVE_BROWSER)

  return (
    <Suspense fallback={fallback}>
      <DriveInner
        page={page}
        teamId={ctx.scope.teamId}
        userId={ctx.currentUserId}
        {...(browseOnly ? driveBrowserIntent(ctx.filter) : { documentId: ctx.filter })}
        browseOnly={browseOnly}
        onNavigate={(key, id) =>
          ctx.onSelectActive(
            key,
            browseOnly && key === 'team.drive' ? `${DRIVE_BROWSER}${id ?? ''}` : id,
          )
        }
        onOpenConversation={ctx.onOpenConversation}
      />
    </Suspense>
  )
}

const TeamHomeInner = lazy(() =>
  import('../../views/TeamHomeView').then((m) => ({ default: m.TeamHomeView })),
)
const ArchitectureInner = lazy(() =>
  import('../../views/ArchitectureView').then((m) => ({ default: m.ArchitectureView })),
)
const DesignsInner = lazy(() =>
  import('../../views/DesignsView').then((m) => ({ default: m.DesignsView })),
)
const TerminalInner = lazy(() =>
  import('../../views/TerminalView').then((m) => ({ default: m.TerminalView })),
)
const AutomationCalendarInner = lazy(() =>
  import('../../mexerica/calendar/AutomationCalendarView').then((m) => ({
    default: m.AutomationCalendarView,
  })),
)
const AuditLogInner = lazy(() =>
  import('../../views/AuditLogView').then((m) => ({ default: m.AuditLogView })),
)
const DesktopInner = lazy(() =>
  import('../../views/DesktopView').then((m) => ({ default: m.DesktopView })),
)
const ArtifactInner = lazy(() =>
  import('../../views/ArtifactView').then((m) => ({ default: m.ArtifactView })),
)

export function LazyNuphosDashboardsView(props: ComponentProps<typeof NuphosDashboardsView>) {
  return (
    <Suspense fallback={props.embedded ? null : fallback}>
      <NuphosDashboardsInner {...props} />
    </Suspense>
  )
}

export function LazyTeamHomeView(props: ComponentProps<typeof TeamHomeView>) {
  return (
    <Suspense fallback={fallback}>
      <TeamHomeInner {...props} />
    </Suspense>
  )
}

export function LazyArchitectureView(props: ComponentProps<typeof ArchitectureView>) {
  return (
    <Suspense fallback={fallback}>
      <ArchitectureInner {...props} />
    </Suspense>
  )
}

export function LazyDesignsView(props: ComponentProps<typeof DesignsView>) {
  return (
    <Suspense fallback={fallback}>
      <DesignsInner {...props} />
    </Suspense>
  )
}

export function LazyTerminalView(props: ComponentProps<typeof TerminalView>) {
  return (
    <Suspense fallback={fallback}>
      <TerminalInner {...props} />
    </Suspense>
  )
}

export function LazyAutomationCalendarView(props: ComponentProps<typeof AutomationCalendarView>) {
  return (
    <AreaGate userId={props.userId} area="agenda" name={t('Automation calendar')}>
      <Suspense fallback={fallback}>
        <AutomationCalendarInner {...props} />
      </Suspense>
    </AreaGate>
  )
}

export function LazyAuditLogView(props: ComponentProps<typeof AuditLogView>) {
  return (
    <Suspense fallback={fallback}>
      <AuditLogInner {...props} />
    </Suspense>
  )
}

export function LazyDesktopView(props: ComponentProps<typeof DesktopView>) {
  return (
    <Suspense fallback={fallback}>
      <DesktopInner {...props} />
    </Suspense>
  )
}

export function LazyArtifactView(props: ComponentProps<typeof ArtifactView>) {
  return (
    <Suspense fallback={fallback}>
      <ArtifactInner {...props} />
    </Suspense>
  )
}
