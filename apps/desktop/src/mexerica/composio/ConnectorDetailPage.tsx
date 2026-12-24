import { AgendasPanel } from '../agendas/AgendasPanel'
import { BoxAccountsPage } from '../box-accounts/BoxAccountsPage'
import { CalendlyScreen } from '../calendly/CalendlyPage'
import { OfficialMcpDialogs } from '../official-mcp/OfficialMcpCards'
import { OfficialMcpDetail } from '../official-mcp/OfficialMcpDetail'
import { OttoPage } from '../otto/OttoPage'
import { TodoistScreen } from '../todoist/TodoistPage'

import { CatalogReturn } from './CatalogConnections'
import { CatalogServiceDetail } from './CatalogGrid'

import type { CatalogGridState } from './use-catalog-grid'

/** The open connector's page, in the place of the list. */
export function ConnectorDetailPage({ grid }: { grid: CatalogGridState }) {
  const official = grid.official.detail

  return (
    <>
      {official ? (
        <>
          <OfficialMcpDetail state={grid.official} provider={official} />
          <OfficialMcpDialogs state={grid.official} />
        </>
      ) : grid.detail ? (
        <CatalogServiceDetail grid={grid} />
      ) : grid.otto.open && grid.otto.state ? (
        <OttoPage teamId={grid.otto.teamId} state={grid.otto.state} />
      ) : grid.todoist.open ? (
        <TodoistScreen teamId={grid.todoist.teamId} onOpenPlugin={grid.openTodoistPlugin} />
      ) : grid.boxAccounts.open && grid.boxAccounts.state ? (
        <BoxAccountsPage teamId={grid.boxAccounts.teamId} state={grid.boxAccounts.state} />
      ) : grid.agendas.calendly ? (
        <CalendlyScreen teamId={grid.agendas.teamId} />
      ) : grid.agendas.open && grid.agendas.state ? (
        <AgendasPanel
          teamId={grid.agendas.teamId}
          state={grid.agendas.state}
          onOpenCalendly={() => grid.agendas.setCalendly(true)}
        />
      ) : null}
      {grid.enabled && <CatalogReturn teamId={grid.teamId} />}
    </>
  )
}
