// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowLeft } from 'lucide-react'
import { Suspense, lazy, useCallback, useState } from 'react'

import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { ConnectorHeaderContext } from '../../views/cloud/connector-header'

import { connectorsDialogFor } from './store/connectorsDialog'

import type { ConnectorsDialogState } from './store/connectorsDialog'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'
import type { ConnectorHeader } from '../../views/cloud/connector-header'

const LazyConnectorsContent = lazy(() =>
  import('./ConnectorsDialogContent').then((m) => ({ default: m.ConnectorsDialogContent })),
)

/**
 * Connectors, as a dialog over whatever the pane shows: the list, or one
 * connector's detail after Manage, with a back arrow to the list. Escape, the
 * close button or a click outside close it and leave the page where it was.
 */
export function ConnectorsDialog({ ws, user }: { ws: WorkspaceController; user: UserInfo }) {
  const teamId = ws.scope?.teamId

  return teamId ? <TeamConnectorsDialog key={teamId} ws={ws} user={user} teamId={teamId} /> : null
}

function TeamConnectorsDialog({
  ws,
  user,
  teamId,
}: {
  ws: WorkspaceController
  user: UserInfo
  teamId: string
}) {
  const { connectorsDialog, workspaceActions, workspaceStore } = ws
  const open = connectorsDialog !== null
  const [catalogHeader, setCatalogHeader] = useState<ConnectorHeader | null>(null)
  const [shown, setShown] = useState(() => connectorsDialog ?? connectorsDialogFor())
  const [filter, setFilter] = useState('')
  const [wasOpen, setWasOpen] = useState(open)

  if (connectorsDialog && connectorsDialog !== shown) setShown(connectorsDialog)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setFilter('')
  }

  const close = useCallback(() => workspaceActions.setConnectorsDialog(null), [workspaceActions])
  const updateDialog = useCallback(
    (patch: Partial<ConnectorsDialogState>) => {
      const current = workspaceStore.getState().connectorsDialog

      if (current) workspaceActions.setConnectorsDialog({ ...current, ...patch })
    },
    [workspaceActions, workspaceStore],
  )
  const { detail } = shown
  const title = detail?.name ?? catalogHeader?.title ?? t('Connectors')

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      width={920}
      fillHeight
      focusFirstControl={false}
      headerInset="wide"
      titleHidden
      headerDivider="scroll"
      scrollResetKey={detail ? JSON.stringify(detail) : title}
      headerLeading={
        detail || catalogHeader?.back ? (
          <button
            type="button"
            aria-label={t('Back')}
            onClick={() => (detail ? updateDialog({ detail: null }) : catalogHeader?.back?.())}
            className="relative top-0.5 -ml-2 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-main"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        ) : undefined
      }
    >
      <ConnectorHeaderContext.Provider value={setCatalogHeader}>
        <Suspense
          fallback={
            <div className="px-6 pb-4">
              <h2 className="text-xl font-semibold text-main">{title}</h2>
              <p role="status" className="mt-2 text-sm text-secondary">
                {t('Loading…')}
              </p>
            </div>
          }
        >
          <LazyConnectorsContent
            ws={ws}
            user={user}
            teamId={teamId}
            shown={shown}
            close={close}
            updateDialog={updateDialog}
            filter={filter}
            onFilterChange={setFilter}
          />
        </Suspense>
      </ConnectorHeaderContext.Provider>
    </Modal>
  )
}
