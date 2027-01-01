import clsx from 'clsx'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { CategorySlot } from '../catalog-hub/category-slot'
import { scrollParent } from '../virtual-rows/useVirtualRows'
import { readConnectedPlaces, saveConnectedPlaces } from './catalog-index-store'
import { catalogOverview, distinguishRoutes } from './catalog-overview'
import { CatalogToolbar } from './CatalogToolbar'
import { useHeaderHeight } from './use-header-height'
import type { ReactNode } from 'react'

import { Button } from '../../components/ui/button'

import { t } from '../../i18n'

import { inView, sortCards } from './browse-card'
import { fromOrigin } from './card-source'
import { categoryIcon } from './category-icons'
import { CatalogGrid } from './CatalogGrid'
import { CatalogNotice } from './CatalogNotice'
import { CatalogRows, Title } from './CatalogRows'
import { serviceCards } from './service-cards'
import { accountsUnread } from './use-catalog'
import { ConnectorsPageFrame } from '../connectors/host'
import { agendasCards } from '../agendas/use-agendas-card'
import { boxAccountsCards } from '../box-accounts/use-box-accounts-card'
import { ottoCards } from '../otto/use-otto-card'
import { inboxCards } from '../personal-inbox/use-inbox-card'
import { todoistCards } from '../todoist/use-todoist-card'
import { mintlifySearchCards } from '../mintlify-search/use-mintlify-search-card'
import { OfficialMcpDialogs } from '../official-mcp/OfficialMcpCards'
import { officialMcpCards } from '../official-mcp/use-official-mcp-cards'

import type { BrowseCard, CardView } from './browse-card'
import type { CategoryPick, PluginCategoryId } from './catalog-categories'
import type { CatalogBlock } from './CatalogRows'
import type { CatalogGridState } from './use-catalog-grid'

/** A category of the grid with the cards the app has for it: native ones and the member's own. */
export type BrowseSection = { id: PluginCategoryId; title: string; cards: BrowseCard[] }

export function ConnectorBrowse({
  grid,
  sections,
  query,
  search,
  onClear,
  onAddOwn,
  onManage,
}: {
  grid: CatalogGridState
  sections: readonly BrowseSection[]
  /** The search typed, to say nothing matches it when nothing is left to list. */
  query: string
  search?: ReactNode
  onClear?: () => void
  /** Adds a connector of the person's own, offered once at the end of the list. */
  onAddOwn?: () => void
  /** Opens the full list of connections, offered on the Connected and Shared tabs. */
  onManage?: () => void
}) {
  const slot = useContext(CategorySlot)
  const desktop = slot !== undefined
  const [measure, style] = useHeaderHeight<HTMLElement>()
  const frame = useRef<HTMLDivElement>(null)
  const selection = [grid.view, grid.picked, grid.origin, grid.sort, query].join('|')
  const previous = useRef(selection)

  useLayoutEffect(() => {
    if (previous.current !== selection && frame.current) {
      const parent = scrollParent(frame.current)

      if (parent) parent.scrollTop = 0
    }
    previous.current = selection
  }, [selection])
  // The Connectors page offers Manage connections at its top instead.
  const manage = useContext(ConnectorsPageFrame) ? undefined : onManage
  const own = (id: CategoryPick, view: CardView) =>
    [
      ...(sections.find((section) => section.id === id)?.cards ?? []),
      ...(id === 'more' ? [] : officialMcpCards(grid.official, id, grid.withAccounts)),
      ...(id === 'more' ? [] : agendasCards(grid.agendas, id, grid.withAccounts)),
      ...(id === 'more' ? [] : ottoCards(grid.otto, id)),
      ...(id === 'more' ? [] : todoistCards(grid.todoist, id, grid.withAccounts)),
      ...(id === 'more' ? [] : inboxCards(grid.inbox, id)),
      ...(id === 'more' ? [] : boxAccountsCards(grid.boxAccounts, id)),
      ...(id === 'more' ? [] : mintlifySearchCards(grid.mintlify, id)),
    ].filter(
      (card) =>
        inView(card, view) &&
        (fromOrigin(card.source, grid.origin) || (card.plugins && grid.origin === 'plugins')),
    )
  // Every catalog service comes through Mexerica Plugins, so one origin keeps all of them or none.
  const plugins = grid.origin !== 'native'
  const services = (id: CategoryPick, view: CardView) => (plugins ? grid.servicesIn(id, view) : [])
  const count = (id: CategoryPick, view: CardView) =>
    own(id, view).length + services(id, view).length
  const categories: { id: CategoryPick; title: string }[] = [
    ...sections.map(({ id, title }) => ({ id, title })),
    ...(services('more', 'all').length > 0 || grid.picked === 'more'
      ? [{ id: 'more' as const, title: t('More services') }]
      : []),
  ]
  const total = (view: CardView) => categories.reduce((sum, { id }) => sum + count(id, view), 0)
  const listed = categories
    .map((category) => ({ ...category, count: count(category.id, grid.view) }))
    .filter((category) => category.count > 0 || category.id === grid.picked)
  const current = listed.some(({ id }) => id === grid.picked) ? grid.picked : null
  const shown = [...sections, { id: 'more' as const, title: t('More services') }].filter(
    ({ id }) => grid.picked === null || id === grid.picked,
  )
  const grouped = shown.flatMap(({ id, title }): CatalogBlock[] => {
    const cards = sortCards(
      [...own(id, grid.view), ...serviceCards(grid, services(id, grid.view))],
      grid.sort,
    )

    return cards.length > 0 ? [{ id, title, cards }] : []
  })
  const results = desktop ? distinguishRoutes(grouped) : grouped
  const places = useMemo(() => readConnectedPlaces(grid.teamId), [grid.teamId])
  const every = grid.origin === 'all'
  const overview =
    desktop && !query && !current && grid.view === 'all' && !grid.list
      ? catalogOverview(
          results.flatMap((block) => block.cards),
          total('connected'),
          () => grid.setView('connected'),
          grid.sort,
          grid.arriving && every ? places : [],
        )
      : null
  const top =
    overview && every && grid.allRead ? overview.apps.map(({ key }) => key).join('|') : null

  useEffect(() => {
    if (top !== null) saveConnectedPlaces(grid.teamId, top ? top.split('|') : [])
  }, [grid.teamId, top])
  const blocks = overview?.blocks ?? results
  const unread = grid.view !== 'all' && !grid.accountsKnown
  const notices = [
    ...(grid.unchecked
      ? [t('Some connectors could not be checked right now. The ones listed still work.')]
      : []),
    ...(grid.accountsFailed ? [accountsUnread()] : []),
  ]
  const loading = plugins && (grid.searching || (unread && notices.length === 0))
  const nothing = !overview?.apps.length && blocks.length === 0 && !loading && notices.length === 0
  const categoriesNav = (
    <div className="border-t border-line-control/70 pt-4">
      <div>
        <p className="mb-1.5 px-2 text-[11.5px] font-medium text-tertiary">{t('Categories')}</p>
        <div role="group" aria-label={t('Categories')} className="flex flex-col gap-0.5">
          {[{ id: null, title: t('All'), count: total(grid.view) }, ...listed].map(
            ({ id, title, count: n }) => {
              const Icon = categoryIcon(id)

              return (
                <button
                  key={id ?? 'all'}
                  type="button"
                  aria-pressed={current === id}
                  onClick={() => grid.pick(id)}
                  className={clsx(
                    'flex min-h-9 min-w-0 items-center gap-2 rounded-lg px-2 text-start text-[13px] transition-colors',
                    current === id
                      ? 'bg-state-hover font-medium text-main'
                      : 'text-secondary hover:bg-state-hover hover:text-main',
                  )}
                >
                  <Icon aria-hidden className="h-3.5 w-3.5 flex-none" strokeWidth={2} />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{title}</span>
                  {grid.complete && !unread && (
                    <span className="text-[11px] tabular-nums text-tertiary">{n}</span>
                  )}
                </button>
              )
            },
          )}
        </div>
      </div>
    </div>
  )

  return (
    <div ref={frame} style={style} className="pt-1">
      <CatalogToolbar
        grid={grid}
        measure={measure}
        search={search}
        clear={query ? onClear : undefined}
        manage={manage}
        total={total}
      />
      <div className="flex items-start gap-6">
        {slot
          ? createPortal(categoriesNav, slot)
          : !desktop && (
              <aside
                aria-label={t('Categories')}
                className="sticky top-[var(--connectors-header,0px)] max-h-[60vh] w-48 max-w-[32%] overflow-y-auto"
              >
                {categoriesNav}
              </aside>
            )}
        <div className="min-w-0 flex-1 space-y-6" data-layout={grid.list ? 'list' : 'grid'}>
          <CatalogNotice texts={notices} retry={grid.recheck} />
          {overview && overview.apps.length > 0 && (
            <section data-category="connected" aria-busy={grid.arriving}>
              <Title title={t('Connected apps')} action={overview.action} />
              <div className="catalog-connected">{overview.apps.map(({ node }) => node)}</div>
            </section>
          )}
          <CatalogRows list={grid.list} blocks={blocks} loading={loading} />
          {plugins && <CatalogGrid grid={grid} />}
          <OfficialMcpDialogs state={grid.official} />
          {nothing && (
            <div
              role="status"
              className="flex min-h-44 flex-col items-center justify-center gap-3 text-[12.5px] text-tertiary"
            >
              {query ? t('No connectors match “{query}”.', { query }) : t('Nothing here yet')}
              {(grid.origin !== 'all' || current || query || grid.view !== 'all') && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    grid.setOrigin('all')
                    grid.pick(null)
                    grid.setView('all')
                    onClear?.()
                  }}
                >
                  {t('Clear filter')}
                </Button>
              )}
            </div>
          )}
          {onAddOwn && !loading && (
            <p className="pt-2 text-[12.5px] text-secondary">
              {t('Can’t find it?')}{' '}
              <button
                type="button"
                onClick={onAddOwn}
                className="rounded-sm text-main underline decoration-tertiary underline-offset-2 transition-colors hover:decoration-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                {t('Add your own MCP server')}
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
