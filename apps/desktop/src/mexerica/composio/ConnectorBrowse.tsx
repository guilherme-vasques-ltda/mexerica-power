import clsx from 'clsx'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { CARD_VIEWS, inView, sortCards } from './browse-card'
import { CATALOG_GRID } from './catalog-card'
import { categoryIcon } from './category-icons'
import { CatalogGrid, ShowMore } from './CatalogGrid'
import { serviceCards } from './service-cards'
import { OfficialMcpDialogs } from '../official-mcp/OfficialMcpCards'
import { officialMcpCards } from '../official-mcp/use-official-mcp-cards'

import type { BrowseCard, CardSort, CardView } from './browse-card'
import type { PluginCategoryId } from './catalog-categories'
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
}: {
  grid: CatalogGridState
  sections: readonly BrowseSection[]
  /** The search typed, to say nothing matches it when nothing is left to list. */
  query: string
}) {
  const own = (id: PluginCategoryId, view: CardView) =>
    [
      ...(sections.find((section) => section.id === id)?.cards ?? []),
      ...officialMcpCards(grid.official, id),
    ].filter((card) => inView(card, view))
  const pluginCount = (list: readonly { slug: string }[], view: CardView) =>
    list.filter(({ slug }) => inView(grid.flags(slug), view)).length
  const count = (id: CategoryPick, view: CardView) =>
    id === 'more'
      ? pluginCount(grid.allRest, view)
      : own(id, view).length + pluginCount(grid.allIn(id), view)
  const categories: { id: CategoryPick; title: string }[] = [
    ...sections.map(({ id, title }) => ({ id, title })),
    ...(grid.allRest.length > 0 ? [{ id: 'more' as const, title: t('More services') }] : []),
  ]
  const total = (view: CardView) => categories.reduce((sum, { id }) => sum + count(id, view), 0)
  const listed = categories
    .map((category) => ({ ...category, count: count(category.id, grid.view) }))
    .filter((category) => category.count > 0)
  const current = listed.some(({ id }) => id === grid.picked) ? grid.picked : null
  const picked = grid.pickFrom(sections)
  const shown = picked.sections.flatMap((section) => {
    const plugins = grid.shownIn(section.id)
    const cards = sortCards(
      [...own(section.id, grid.view), ...serviceCards(grid, plugins.services)],
      grid.sort,
    )

    return cards.length > 0 ? [{ ...section, cards, more: plugins.more }] : []
  })
  const nothing = shown.length === 0 && (!picked.rest || grid.rest.length === 0)

  return (
    <div className="pt-1">
      <div role="tablist" aria-label={t('Connectors')} className="mb-5 flex gap-1.5">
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
      <div className="flex items-start gap-6">
        <div className="@container min-w-0 flex-1 space-y-8">
          {shown.map((section) => (
            <section key={section.id} data-category={section.id}>
              <h2 className="mb-3 text-[13px] font-medium text-main">{section.title}</h2>
              <div className={CATALOG_GRID}>
                {section.cards.map(({ node }) => node)}
                <ShowMore grid={grid} id={section.id} more={section.more} />
              </div>
            </section>
          ))}
          <CatalogGrid grid={grid} showRest={picked.rest} />
          <OfficialMcpDialogs state={grid.official} />
          {nothing && (
            <div
              role="status"
              className="flex min-h-44 items-center justify-center text-[12.5px] text-tertiary"
            >
              {grid.searching
                ? t('Loading…')
                : query
                  ? t('No connectors match “{query}”.', { query })
                  : t('Nothing here yet')}
            </div>
          )}
        </div>
        <aside
          aria-label={t('Categories')}
          className="sticky top-0 flex max-h-[calc(100vh-14rem)] w-52 flex-none flex-col gap-5 overflow-y-auto scrollbar-thin pb-2"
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
                      {grid.indexed && (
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
