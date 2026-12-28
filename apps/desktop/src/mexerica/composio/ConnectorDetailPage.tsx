import { t } from '../../i18n'
import { AgendasPanel } from '../agendas/AgendasPanel'
import { BoxAccountsPage } from '../box-accounts/BoxAccountsPage'
import { CalendlyScreen } from '../calendly/CalendlyPage'
import { MintlifySearchPage } from '../mintlify-search/MintlifySearchPage'
import { OfficialMcpDialogs } from '../official-mcp/OfficialMcpCards'
import { OfficialMcpDetail } from '../official-mcp/OfficialMcpDetail'
import { OttoPage } from '../otto/OttoPage'
import { TodoistScreen } from '../todoist/TodoistPage'

import { CatalogConnectionList, CatalogReturn } from './CatalogConnections'
import { CatalogServiceDetail } from './CatalogGrid'
import { GoogleCatalogAccounts } from './CatalogPersonal'
import { useCatalogConnections } from './use-catalog'

import type { CatalogGridState } from './use-catalog-grid'

/** The Calendly accounts connected through Mexerica Plugins, managed from Calendly's page. */
function CalendlyPluginAccounts({ grid }: { grid: CatalogGridState }) {
  const rows = (useCatalogConnections(grid.teamId, grid.enabled) ?? []).filter(
    ({ toolkit }) => toolkit === 'calendly',
  )

  if (!grid.caps || rows.length === 0) return null

  return (
    <section className="space-y-2 px-6 pb-8">
      <h3 className="text-[13px] font-medium text-main">{t('Mexerica Plugins')}</h3>
      <CatalogConnectionList teamId={grid.teamId} capabilities={grid.caps} rows={rows} />
    </section>
  )
}

/** The open connector's page, in the place of the list. */
export function ConnectorDetailPage({ grid }: { grid: CatalogGridState }) {
  const official = grid.official.detail

  return (
    <>
      {official ? (
        <>
          <OfficialMcpDetail state={grid.official} provider={official} />
          {official.id === 'googlesheets' && grid.enabled && (
            <section className="px-6 pb-8">
              <GoogleCatalogAccounts teamId={grid.teamId} provider="googlesheets" />
            </section>
          )}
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
      ) : grid.mintlify.open ? (
        <MintlifySearchPage added={grid.mintlify.added} problem={grid.mintlify.problem} />
      ) : grid.agendas.calendly ? (
        <>
          <CalendlyScreen teamId={grid.agendas.teamId} />
          <CalendlyPluginAccounts grid={grid} />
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
