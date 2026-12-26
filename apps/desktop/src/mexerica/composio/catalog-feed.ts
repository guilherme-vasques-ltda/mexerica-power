import { inView } from './browse-card'
import { nativeSlugs } from './catalog-dedupe'
import { queryCatalogSlugs, isQueryCatalogCard } from './contract'

import type { CardView } from './browse-card'
import type { PluginCategoryId } from './catalog-categories'
import type { CategoryPick } from './catalog-pick'
import type { CatalogConnection } from './contract'
import type { useCatalogSource } from './use-catalog-source'
import type { PersonalConnector } from '../../views/settings/personalCredentials'
import type { CatalogCategory } from '../../views/addIntegrationCatalog'

type Source = ReturnType<typeof useCatalogSource>
type Flags = (slug: string) => { connected: boolean; shared: boolean }
type Filed = { slug: string; category: PluginCategoryId | null }
type Visible = CatalogCategory & { personalItems: PersonalConnector[] }

const unique = (slugs: readonly string[]) => [...new Set(slugs)]

/** What a paging server reads for the grid: the picked category, the tab's services, the order. */
export function remoteQuery({
  order,
  notReady,
  picked,
  view,
  connections,
  team,
}: {
  order: readonly { id: string }[]
  notReady: ReadonlySet<string>
  picked: CategoryPick | null
  view: CardView
  connections: readonly CatalogConnection[]
  team: readonly { toolkit: string }[]
}) {
  const views = {
    all: undefined,
    connected: unique([...connections, ...team].map(({ toolkit }) => toolkit)),
    shared: unique(team.map(({ toolkit }) => toolkit)),
  }

  return {
    category: picked ?? undefined,
    order: order.map(({ id }) => id),
    hide: [...nativeSlugs(notReady), ...queryCatalogSlugs],
    only: views[view],
    views,
  }
}

/**
 * How many services each category holds and which sections the list has reached, whether the
 * server pages the catalog (its counts, plus the read-only cards kept here) or sent it whole.
 */
export function catalogFeed<S extends Filed>({
  source,
  services,
  flags,
  allIn,
  allRest,
  order,
  picked,
}: {
  source: Source
  services: readonly S[]
  flags: Flags
  allIn: (id: string) => readonly S[]
  allRest: readonly S[]
  order: readonly { id: PluginCategoryId; title: string }[]
  picked: CategoryPick | null
}) {
  const ids: CategoryPick[] = [...order.map(({ id }) => id), 'more']
  const placed = new Set<string | null>(order.map(({ id }) => id))
  const placeOf = (category: string | null | undefined): CategoryPick =>
    category && placed.has(category) ? (category as PluginCategoryId) : 'more'
  const inViewCount = (list: readonly S[], view: CardView) =>
    list.filter(({ slug }) => inView(flags(slug), view)).length
  const countIn = (id: CategoryPick, view: CardView): number => {
    const loaded = inViewCount(id === 'more' ? allRest : allIn(id), view)

    if (!source.paging) return loaded
    const own = services.filter(
      ({ slug, category }) =>
        (isQueryCatalogCard(slug) || source.local.some((service) => service.slug === slug)) &&
        placeOf(category) === id,
    )

    // Partial counts can omit a category. Every loaded service still counts once.
    return Math.max(loaded, (source.serverCount(view, id) ?? 0) + inViewCount(own, view))
  }
  const last = source.all.at(-1)
  const frontier = last ? ids.indexOf(placeOf(last.category)) : -1

  return {
    countIn,
    /** Whether the list has come to a section: always, unless a paging server is still sending. */
    reached: (id: CategoryPick) =>
      !source.paging || picked !== null || !source.stream.hasNext || ids.indexOf(id) <= frontier,
    /** The grid's categories, ours and the native ones, and the picked one even when empty. */
    categories: (visible: readonly Visible[]) =>
      order.flatMap(({ id, title }): (Omit<Visible, 'id'> & { id: PluginCategoryId })[] => {
        const shown = visible.find((category) => category.id === id)

        if (shown) return [{ ...shown, id }]

        const kept = allIn(id).length > 0 || countIn(id, 'all') > 0 || id === picked

        return kept ? [{ id, title, items: [], personalItems: [] }] : []
      }),
  }
}
