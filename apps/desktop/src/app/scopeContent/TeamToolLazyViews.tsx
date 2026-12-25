// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import { t } from '../../i18n'
import { AreaGate } from '../../mexerica/areas/AreaOff'
import { DRIVE_BROWSER, driveBrowserIntent } from '../../mexerica/drive/contract'

import { fallback } from './teamLazyPages'

import type { NuphosDashboardsView } from '../../dashboards/NuphosDashboardsView'
import type { DrivePage } from '../../lib/teamOverviewNav'
import type { AutomationCalendarView } from '../../mexerica/calendar/AutomationCalendarView'
import type { ScopeRenderContext } from './context'
import type { ComponentProps } from 'react'

const NuphosDashboardsInner = lazy(() =>
  import('../../dashboards/NuphosDashboardsView').then((m) => ({
    default: m.NuphosDashboardsView,
  })),
)
const DriveInner = lazy(() =>
  import('../../mexerica/drive/DriveView').then((m) => ({ default: m.DriveView })),
)

export function LazyDriveView({ ctx, page }: { ctx: ScopeRenderContext; page: DrivePage }) {
  const rail = page === 'team.drive' && ctx.filter.startsWith(DRIVE_BROWSER)

  return (
    <Suspense fallback={fallback}>
      <DriveInner
        page={page}
        teamId={ctx.scope.teamId}
        userId={ctx.currentUserId}
        {...(rail ? driveBrowserIntent(ctx.filter) : { documentId: ctx.filter })}
        rail={rail}
        onNavigate={(key, id) =>
          ctx.onSelectActive(key, rail && key === 'team.drive' ? `${DRIVE_BROWSER}${id ?? ''}` : id)
        }
        onOpenConversation={ctx.onOpenConversation}
      />
    </Suspense>
  )
}

const AutomationCalendarInner = lazy(() =>
  import('../../mexerica/calendar/AutomationCalendarView').then((m) => ({
    default: m.AutomationCalendarView,
  })),
)

export function LazyNuphosDashboardsView(props: ComponentProps<typeof NuphosDashboardsView>) {
  return (
    <Suspense fallback={props.embedded ? null : fallback}>
      <NuphosDashboardsInner {...props} />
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
