import type { ConnectorsDialogState } from '../../app/workspace/store/connectorsDialog'
import type { WorkspaceTabState } from '../../app/workspaceTabState'
import type { ConnectorDetailRef } from '../../lib/app-routes/types'

const sameConnector = (a: ConnectorDetailRef | null, b: ConnectorDetailRef | null) =>
  a?.provider === b?.provider && a?.connectorId === b?.connectorId

/**
 * A change of the Connectors page as a change of its tab. Opening or leaving a
 * connector is a step Back returns from; its name arriving or the add list
 * opening rewrites the step it is on.
 */
export function connectorsPageChange(
  tab: Pick<WorkspaceTabState, 'connectorDetail'>,
  patch: Partial<ConnectorsDialogState>,
): { history: 'record' | 'replace'; apply: (tab: WorkspaceTabState) => WorkspaceTabState } {
  const detail = patch.detail === undefined ? undefined : patch.detail
  const moves = detail !== undefined && !sameConnector(tab.connectorDetail ?? null, detail)

  return {
    history: moves ? 'record' : 'replace',
    apply: (current) => ({
      ...current,
      ...(detail === undefined ? {} : { connectorDetail: detail }),
      ...(patch.addIntegrationOpen === undefined
        ? {}
        : { addIntegrationOpen: patch.addIntegrationOpen }),
    }),
  }
}
