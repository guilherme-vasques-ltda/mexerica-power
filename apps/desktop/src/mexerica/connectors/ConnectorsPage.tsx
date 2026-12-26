import { Settings2 } from 'lucide-react'
import {
  Suspense,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { Button } from '../../components/ui/button'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { ConnectorHeaderContext } from '../../views/cloud/connector-header'
import { PageCrumbs } from '../shell/PageCrumbs'
import '../plugins/plugins.css'

import { offerBackStep } from './back-step'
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

  const pane = host?.ws.workspaceStore
  // A saved connection's own page is a step of the tab's history; Back leaves that one first.
  const pageBack =
    tab?.active === 'team.integrations' && !tab.connectorDetail
      ? (header?.parent?.back ?? header?.back)
      : undefined

  useEffect(() => (pane && pageBack ? offerBackStep(pane, pageBack) : undefined), [pane, pageBack])

  if (!host || !tab) return null
  const shown: ConnectorsDialogState = {
    detail: tab.connectorDetail ?? null,
    // The page is the list to add from; an old link to the add window lands on it.
    addIntegrationOpen: false,
  }
  const { detail } = shown
  const subpage = detail ? detail.name : header?.back ? header.title : null
  const goHome = () => {
    if (detail) update({ detail: null })
    header?.back?.()
  }
  // A connection managed from its connector's page goes back there first.
  const parent = !detail
    ? header?.parent
    : header?.back
      ? { title: header.title, back: () => update({ detail: null }) }
      : undefined

  return (
    <ConnectorsPageLayout
      subpage={subpage}
      parent={parent}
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
  const scroller = useRef<HTMLDivElement>(null)
  const listTop = useRef(0)
  const onList = subpage === null

  useLayoutEffect(() => {
    const top = onList ? listTop.current : 0

    if (scroller.current) scroller.current.scrollTop = top
  }, [onList, subpage])

  return (
    <div
      ref={scroller}
      onScroll={(event) => {
        if (onList) listTop.current = event.currentTarget.scrollTop
      }}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <main className={onList ? 'plugins-page connectors-list' : 'plugins-page'}>
        {subpage ? (
          <PageCrumbs
            home={t('Back to list')}
            trail={[
              ...(parent ? [{ label: parent.title, go: parent.back }] : []),
              { label: subpage },
            ]}
            onHome={onHome}
          />
        ) : (
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{t('Connectors')}</h1>
              <p className="mt-2 text-secondary">
                {t('Connect Nuphos to your code, data, cloud, and everyday tools.')}
              </p>
            </div>
            {onManage && (
              <Button variant="secondary" onClick={onManage}>
                <Settings2 aria-hidden size={15} />
                {t('Manage connections')}
              </Button>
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
