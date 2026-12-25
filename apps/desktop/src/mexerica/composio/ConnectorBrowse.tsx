import clsx from 'clsx'
import { useContext } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { CARD_VIEWS, inView, sortCards } from './browse-card'
import { fromOrigin } from './card-source'
import { FIRST_LOOK, popularCards } from './catalog-popular'
import { categoryIcon } from './category-icons'
import { CatalogGrid } from './CatalogGrid'
import { CatalogRows } from './CatalogRows'
import { serviceCards } from './service-cards'
import { ConnectorsPageFrame } from '../connectors/host'
import { agendasCards } from '../agendas/use-agendas-card'
import { boxAccountsCards } from '../box-accounts/use-box-accounts-card'
import { ottoCards } from '../otto/use-otto-card'
import { todoistCards } from '../todoist/use-todoist-card'
import { mintlifySearchCards } from '../mintlify-search/use-mintlify-search-card'
import { OfficialMcpDialogs } from '../official-mcp/OfficialMcpCards'
import { officialMcpCards } from '../official-mcp/use-official-mcp-cards'

import type { BrowseCard, CardSort, CardView } from './browse-card'
import type { PluginCategoryId } from './catalog-categories'
import type { CatalogBlock } from './CatalogRows'
import type { CatalogGridState, CategoryPick } from './use-catalog-grid'

/** A category of the grid with the cards the app has for it: native ones and the member's own. */
export type BrowseSection = { id: PluginCategoryId; title: string; cards: BrowseCard[] }

const viewLabel = (view: CardView) =>
  view === 'all' ? t('All') : view === 'connected' ? t('Connected|tab') : t('Shared|tab')

/**
 * The Connectors grid: tabs over it, its categories one under another in three columns, and a side
 * list on the right to sort the cards and pick one category, each with how many cards it holds.
 */
export function ConnectorBrowse({
  grid,
  sections,
  query,
  onAddOwn,
  onManage,
}: {
  grid: CatalogGridState
  sections: readonly BrowseSection[]
  /** The search typed, to say nothing matches it when nothing is left to list. */
  query: string
  /** Adds a connector of the person's own, offered once at the end of the list. */
  onAddOwn?: () => void
  /** Opens the full list of connections, offered on the Connected and Shared tabs. */
  onManage?: () => void
}) {
  // The Connectors page offers Manage connections at its top instead.
  const manage = useContext(ConnectorsPageFrame) ? undefined : onManage
  const own = (id: CategoryPick, view: CardView) =>
    [
      ...(sections.find((section) => section.id === id)?.cards ?? []),
      ...(id === 'more' ? [] : officialMcpCards(grid.official, id, grid.withAccounts)),
      ...(id === 'more' ? [] : agendasCards(grid.agendas, id, grid.withAccounts)),
      ...(id === 'more' ? [] : ottoCards(grid.otto, id)),
      ...(id === 'more' ? [] : todoistCards(grid.todoist, id, grid.withAccounts)),
      ...(id === 'more' ? [] : boxAccountsCards(grid.boxAccounts, id)),
      ...(id === 'more' ? [] : mintlifySearchCards(grid.mintlify, id)),
    ].filter((card) => inView(card, view) && fromOrigin(card.source, grid.origin))
  // Every catalog service comes through Mexerica Plugins, so one origin keeps all of them or none.
  const plugins = grid.origin !== 'native'
  const more = plugins && grid.stream.hasNext
  const servicesIn = (id: CategoryPick, view: CardView) => (plugins ? grid.countIn(id, view) : 0)
  const count = (id: CategoryPick, view: CardView) => own(id, view).length + servicesIn(id, view)
  const categories: { id: CategoryPick; title: string }[] = [
    ...sections.map(({ id, title }) => ({ id, title })),
    ...(servicesIn('more', 'all') > 0 || grid.picked === 'more'
      ? [{ id: 'more' as const, title: t('More services') }]
      : []),
  ]
  const total = (view: CardView) => categories.reduce((sum, { id }) => sum + count(id, view), 0)
  const listed = categories
    .map((category) => ({ ...category, count: count(category.id, grid.view) }))
    .filter((category) => category.count > 0 || category.id === grid.picked)
  const current = listed.some(({ id }) => id === grid.picked) ? grid.picked : null
  const picked = grid.pickFrom(sections)
  const firstLook = grid.firstLook && grid.picked === null && grid.view === 'all'
  const popular = firstLook
    ? popularCards([
        ...sections.flatMap(({ id }) => own(id, 'all')),
        ...(plugins ? serviceCards(grid, grid.popular) : []),
      ])
    : []
  const blocks: CatalogBlock[] = [
    ...(popular.length > 0
      ? [{ id: 'popular' as const, title: t('Popular'), cards: popular }]
      : []),
    ...[
      ...picked.sections,
      ...(picked.rest ? [{ id: 'more' as const, title: t('More services') }] : []),
    ].flatMap(({ id, title }) => {
      if (plugins && !grid.reached(id)) return []
      const cards = sortCards(
        [...own(id, grid.view), ...(plugins ? serviceCards(grid, grid.shownIn(id)) : [])],
        grid.sort,
      )
      const total = count(id, grid.view)
      const shown = firstLook ? cards.slice(0, FIRST_LOOK) : cards
      const action =
        firstLook && total > shown.length
          ? { label: t('See all ({n})', { n: total }), onClick: () => grid.pick(id) }
          : undefined

      return shown.length > 0 ? [{ id, title, cards: shown, action }] : []
    }),
  ]
  const nothing = blocks.length === 0 && !more

  return (
    <div className="pt-1">
      <div className="mb-5 flex items-center gap-1.5">
        <div role="tablist" aria-label={t('Connectors')} className="flex gap-1.5">
          {CARD_VIEWS.map((view) => (
            <button
              key={view}
              type="button"
              role="tab"
              aria-selected={grid.view === view}
              onClick={() => grid.setView(view)}
              className={clsx(
                'flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors',
                grid.view === view
                  ? 'bg-state-selected text-main'
                  : 'text-secondary hover:bg-state-hover hover:text-main',
              )}
            >
              {viewLabel(view)}
              <span className="text-[11px] tabular-nums text-tertiary">{total(view)}</span>
            </button>
          ))}
        </div>
        {manage && grid.view !== 'all' && (
          <button
            type="button"
            onClick={manage}
            className="ml-auto rounded-md px-2 text-[12.5px] text-secondary transition-colors hover:text-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
          >
            {t('Manage connections')}
          </button>
        )}
      </div>
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1 space-y-6">
          {grid.unchecked && (
            <div className="plugin-notice" role="status">
              <p>
                {t('Some connectors could not be checked right now. The ones listed still work.')}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-2"
                onClick={grid.recheck}
              >
                {t('Retry')}
              </Button>
            </div>
          )}
          <CatalogRows blocks={blocks} more={more} onNear={grid.stream.fetchNext} />
          {plugins && <CatalogGrid grid={grid} />}
          <OfficialMcpDialogs state={grid.official} />
          {nothing && (
            <div
              role="status"
              className="flex min-h-44 flex-col items-center justify-center gap-3 text-[12.5px] text-tertiary"
            >
              {plugins && grid.searching
                ? t('Loading…')
                : query
                  ? t('No connectors match “{query}”.', { query })
                  : t('Nothing here yet')}
              {grid.origin !== 'all' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => grid.setOrigin('all')}
                >
                  {t('Clear filter')}
                </Button>
              )}
            </div>
          )}
          {onAddOwn && !more && (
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
        <aside
          aria-label={t('Categories')}
          className="sticky top-[var(--connectors-header,0px)] flex max-h-[calc(100vh-14rem-var(--connectors-header,0px))] w-52 flex-none flex-col gap-5 overflow-y-auto scrollbar-thin pb-2"
        >
          <div>
            <p className="mb-1.5 px-2 text-[11.5px] font-medium text-tertiary">{t('Sort')}</p>
            <AppSelect
              size="sm"
              ariaLabel={t('Sort')}
              value={grid.sort}
              onValueChange={(value) => grid.setSort(value as CardSort)}
              options={[
                { value: 'default', label: t('Default') },
                { value: 'name', label: t('Name (A–Z)') },
                { value: 'connected', label: t('Connected first') },
              ]}
              className="w-full"
              triggerClassName="w-full"
            />
          </div>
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
                        'flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors',
                        current === id
                          ? 'bg-state-selected font-medium text-main'
                          : 'text-secondary hover:bg-state-hover hover:text-main',
                      )}
                    >
                      <Icon aria-hidden className="h-3.5 w-3.5 flex-none" strokeWidth={2} />
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                      {grid.complete && (
                        <span className="text-[11px] tabular-nums text-tertiary">{n}</span>
                      )}
                    </button>
                  )
                },
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
