import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { DeviceAppsPage } from '../device-apps/DeviceAppsPage'
import { DEVICE_APPS_PAGE } from '../device-apps/page'
import { MarketplacePage } from '../marketplace/MarketplacePage'
import { PluginsPage } from '../plugins/PluginsPage'

import { CATALOG_TABS } from './tabs'
import './catalog-hub.css'

import type { CatalogTab } from './tabs'
import type { KeyboardEvent, ReactNode } from 'react'

const label = (tab: CatalogTab) =>
  tab === 'team.integrations'
    ? t('Connectors')
    : tab === 'team.plugins'
      ? t('Plugins')
      : tab === DEVICE_APPS_PAGE
        ? t('Device apps')
        : t('Marketplace')

const tabId = (tab: CatalogTab) => `catalog-tab-${tab}`
const panelId = (tab: CatalogTab) => `catalog-panel-${tab}`

/**
 * Connectors, Plugins, Device apps and Marketplace as tabs of one place. Each keeps its own page key and
 * address, so old links and Back work as before. A tab opened once stays mounted while hidden,
 * so its search, filter and scroll are there when the person comes back.
 */
export function CatalogHub({
  teamId,
  userId,
  active,
  connectors,
  onSelect,
  onSelectPage,
  onOpenConversation,
  onManageSkills,
}: {
  teamId: string
  userId: string
  active: CatalogTab
  /** The Connectors page, which acts on the workspace around it. */
  connectors: ReactNode
  onSelect: (tab: CatalogTab) => void
  /** Goes to a page outside the Catalog. */
  onSelectPage: (page: string) => void
  onOpenConversation: (sessionId: string) => void
  onManageSkills: () => void
}) {
  const [visited, setVisited] = useState<readonly CatalogTab[]>([active])
  const buttons = useRef(new Map<CatalogTab, HTMLButtonElement>())

  if (!visited.includes(active)) setVisited([...visited, active])

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const at = CATALOG_TABS.indexOf(active)
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key]
    const next =
      event.key === 'Home'
        ? CATALOG_TABS[0]
        : event.key === 'End'
          ? CATALOG_TABS.at(-1)
          : step && CATALOG_TABS[(at + step + CATALOG_TABS.length) % CATALOG_TABS.length]

    if (!next) return
    event.preventDefault()
    buttons.current.get(next)?.focus()
    if (next !== active) onSelect(next)
  }
  const page = (tab: CatalogTab) =>
    tab === 'team.integrations' ? (
      connectors
    ) : tab === 'team.plugins' ? (
      <PluginsPage teamId={teamId} userId={userId} onSelectPage={onSelectPage} />
    ) : tab === DEVICE_APPS_PAGE ? (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <main className="plugins-page">
          <DeviceAppsPage teamId={teamId} page />
        </main>
      </div>
    ) : (
      <MarketplacePage
        teamId={teamId}
        userId={userId}
        onOpenConversation={onOpenConversation}
        onManageSkills={onManageSkills}
      />
    )

  return (
    <div className="catalog-hub">
      <div
        className="catalog-hub-tabs"
        role="tablist"
        aria-label={t('Catalog')}
        onKeyDown={onKeyDown}
      >
        {CATALOG_TABS.map((tab) => (
          <button
            key={tab}
            ref={(node) => {
              if (node) buttons.current.set(tab, node)
              else buttons.current.delete(tab)
            }}
            type="button"
            role="tab"
            id={tabId(tab)}
            aria-controls={visited.includes(tab) ? panelId(tab) : undefined}
            aria-selected={active === tab}
            tabIndex={active === tab ? 0 : -1}
            onClick={() => {
              if (tab !== active) onSelect(tab)
            }}
          >
            {label(tab)}
          </button>
        ))}
      </div>
      {CATALOG_TABS.filter((tab) => visited.includes(tab)).map((tab) => (
        <div
          key={tab}
          role="tabpanel"
          id={panelId(tab)}
          aria-labelledby={tabId(tab)}
          hidden={active !== tab}
          className="catalog-hub-page"
        >
          {page(tab)}
        </div>
      ))}
    </div>
  )
}
