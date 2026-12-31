import { AgendasPanel } from '../agendas/AgendasPanel'
import { BoxAccountsPage } from '../box-accounts/BoxAccountsPage'
import { CalendlyScreen } from '../calendly/CalendlyPage'
import { MintlifySearchPage } from '../mintlify-search/MintlifySearchPage'
import { OfficialMcpDialogs } from '../official-mcp/OfficialMcpCards'
import { OfficialMcpDetail } from '../official-mcp/OfficialMcpDetail'
import { OttoPage } from '../otto/OttoPage'
import { PersonalInboxPage } from '../personal-inbox/PersonalInboxPage'
import { TodoistScreen } from '../todoist/TodoistPage'

import { nativeKeyOf, offersBothWays } from './catalog-dedupe'
import { CatalogReturn } from './CatalogConnections'
import { CatalogServiceDetail } from './CatalogGrid'
import { PluginAccounts } from './PluginAccounts'

import type { CatalogGridState } from './use-catalog-grid'

/** The open connector's page, in the place of the list. */
export function ConnectorDetailPage({ grid }: { grid: CatalogGridState }) {
  const official = grid.official.detail

  return (
    <>
      {official ? (
        <>
          <OfficialMcpDetail state={grid.official} provider={official} />
          {nativeKeyOf(official.id) && (
            <div className="px-6 pb-8">
              <PluginAccounts
                teamId={grid.teamId}
                slug={official.id}
                name={official.name}
                offer={offersBothWays(official.id)}
              />
            </div>
          )}
          <OfficialMcpDialogs state={grid.official} />
        </>
      ) : grid.detail ? (
        <CatalogServiceDetail grid={grid} />
      ) : grid.otto.open && grid.otto.state ? (
        <OttoPage teamId={grid.otto.teamId} state={grid.otto.state} />
      ) : grid.todoist.open ? (
        <TodoistScreen teamId={grid.todoist.teamId} onOpenPlugin={grid.openTodoistPlugin} />
      ) : grid.inbox.open ? (
        <PersonalInboxPage teamId={grid.inbox.teamId} />
      ) : grid.boxAccounts.open && grid.boxAccounts.state ? (
        <BoxAccountsPage teamId={grid.boxAccounts.teamId} state={grid.boxAccounts.state} />
      ) : grid.mintlify.open ? (
        <MintlifySearchPage added={grid.mintlify.added} problem={grid.mintlify.problem} />
      ) : grid.agendas.calendly ? (
        <>
          <CalendlyScreen teamId={grid.agendas.teamId} />
          <div className="px-6 pb-8">
            <PluginAccounts teamId={grid.teamId} slug="calendly" name="Calendly" offer={false} />
          </div>
        </>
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
