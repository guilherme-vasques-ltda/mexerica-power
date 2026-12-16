// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useState } from 'react'

import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'

import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

const LazyTeamConnectorsDialog = lazy(() =>
  import('./ConnectorsDialogContent').then((m) => ({ default: m.TeamConnectorsDialog })),
)

/**
 * Connectors, as a dialog over whatever the pane shows: the list, or one
 * connector's detail after Manage, with a back arrow to the list. Escape, the
 * close button or a click outside close it and leave the page where it was.
 */
export function ConnectorsDialog({ ws, user }: { ws: WorkspaceController; user: UserInfo }) {
  const teamId = ws.scope?.teamId
  const open = ws.connectorsDialog !== null
  const [everOpened, setEverOpened] = useState(open)

  if (open && !everOpened) setEverOpened(true)
  if (!teamId || !everOpened) return null

  return (
    <PanelErrorBoundary
      panel="connectors-dialog"
      variant="modal"
      resetKey={`${teamId}:${String(open)}`}
      onClose={() => ws.workspaceActions.setConnectorsDialog(null)}
    >
      <Suspense fallback={null}>
        <LazyTeamConnectorsDialog ws={ws} user={user} teamId={teamId} />
      </Suspense>
    </PanelErrorBoundary>
  )
}
