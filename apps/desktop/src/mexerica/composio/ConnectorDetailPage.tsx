import { AgendasPanel } from '../agendas/AgendasPanel'
import { OfficialMcpDetail } from '../official-mcp/OfficialMcpCards'
import { OttoPage } from '../otto/OttoPage'

import { CatalogReturn } from './CatalogConnections'
import { CatalogServiceDetail } from './CatalogGrid'

import type { CatalogGridState } from './use-catalog-grid'

/** The open connector's page, in the place of the list. */
export function ConnectorDetailPage({ grid }: { grid: CatalogGridState }) {
  const official = grid.official.detail

  return (
    <>
      {official ? (
        <OfficialMcpDetail state={grid.official} provider={official} />
      ) : grid.detail ? (
        <CatalogServiceDetail grid={grid} />
      ) : grid.otto.open && grid.otto.state ? (
        <OttoPage teamId={grid.otto.teamId} state={grid.otto.state} />
      ) : grid.agendas.open && grid.agendas.state ? (
        <div className="px-6 pb-8 pt-2 selectable">
          <AgendasPanel teamId={grid.agendas.teamId} state={grid.agendas.state} />
        </div>
      ) : null}
      {grid.enabled && <CatalogReturn teamId={grid.teamId} />}
    </>
  )
}
