import { Plug } from 'lucide-react'
import { Suspense, lazy, useCallback, useContext, useState } from 'react'

import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { ConnectorHeaderContext } from '../../views/cloud/connector-header'
import { PageCrumbs } from '../shell/PageCrumbs'
import '../plugins/plugins.css'

import { ConnectorsPageFrame, ConnectorsPageHost } from './host'
import { connectorsPageChange } from './page-state'

import type { ConnectorsDialogState } from '../../app/workspace/store/connectorsDialog'
import type { ConnectorHeader } from '../../views/cloud/connector-header'
import type { ReactNode } from 'react'

const ConnectorsContent = lazy(() =>
  import('../../app/workspace/ConnectorsDialogContent').then((m) => ({
    default: m.ConnectorsDialogContent,
  })),
)

const stay = () => {
  // A page has nothing to close before it opens Settings or a chat.
}

/**
 * Connectors in the main area, like Plugins: the title, a line of what it is and
 * Manage connections on top, then the catalog. A connector's detail and the
 * catalog's own subpages open in its place, with the trail back to the list.
 */
export function ConnectorsPage() {
  const host = useContext(ConnectorsPageHost)
  const { tabId } = useWorkspaceTab()
  const tab = host?.ws.tabs.find((item) => item.id === tabId)
  const [header, setHeader] = useState<ConnectorHeader | null>(null)
  const [filter, setFilter] = useState('')
  const updateTab = host?.ws.updateTab
  const current = tab ?? null
  const update = useCallback(
    (patch: Partial<ConnectorsDialogState>) => {
      if (!updateTab || !current) return
      const { history, apply } = connectorsPageChange(current, patch)

      updateTab(tabId, apply, { history })
    },
    [current, tabId, updateTab],
  )

  if (!host || !tab) return null
  const shown: ConnectorsDialogState = {
    detail: tab.connectorDetail ?? null,
    addIntegrationOpen: tab.addIntegrationOpen ?? false,
  }
  const { detail } = shown
  const subpage = detail ? detail.name : header?.back ? header.title : null
  const goHome = () => {
    if (detail) update({ detail: null })
    else header?.back?.()
  }

  return (
    <ConnectorsPageLayout
      subpage={subpage}
      parent={detail ? undefined : header?.parent}
      onHome={goHome}
      onManage={header?.manage}
    >
      <ConnectorHeaderContext.Provider value={setHeader}>
        <Suspense
          fallback={
            <p role="status" className="px-6 text-sm text-secondary">
              {t('Loading…')}
            </p>
          }
        >
          <ConnectorsContent
            ws={host.ws}
            user={host.user}
            teamId={tab.scope.teamId}
            shown={shown}
            close={stay}
            updateDialog={update}
            filter={filter}
            onFilterChange={setFilter}
          />
        </Suspense>
      </ConnectorHeaderContext.Provider>
    </ConnectorsPageLayout>
  )
}

/** The page around the catalog: its header on the list, the trail back on a subpage. */
export function ConnectorsPageLayout({
  subpage,
  parent,
  onHome,
  onManage,
  children,
}: {
  subpage: string | null
  /** The page the subpage was opened from, shown between Connectors and it. */
  parent?: { title: string; back: () => void }
  onHome: () => void
  onManage?: () => void
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <main className="plugins-page">
        {subpage ? (
          <PageCrumbs
            home={t('Connectors')}
            trail={[
              ...(parent ? [{ label: parent.title, go: parent.back }] : []),
              { label: subpage },
            ]}
            onHome={onHome}
          />
        ) : (
          <header className="flex items-start justify-between gap-4">
            <div>
              <h1 className="flex items-center gap-2 text-2xl font-semibold">
                <Plug aria-hidden size={24} />
                {t('Connectors')}
              </h1>
              <p className="mt-2 text-secondary">
                {t('Connect Nuphos to your code, data, cloud, and everyday tools.')}
              </p>
            </div>
            {onManage && (
              <button className="plugin-button primary" onClick={onManage}>
                {t('Manage connections')}
              </button>
            )}
          </header>
        )}
        <div className="-mx-6 -mt-6 flex min-h-0 flex-col">
          <ConnectorsPageFrame.Provider value>{children}</ConnectorsPageFrame.Provider>
        </div>
      </main>
    </div>
  )
}
