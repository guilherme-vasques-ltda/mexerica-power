import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { PluginCategoryId } from './catalog-categories'
import type { CatalogGridState, CategoryPick } from './use-catalog-grid'

type Section = {
  id: PluginCategoryId
  title: string
  items: readonly unknown[]
  personalItems: readonly unknown[]
}

/**
 * The category filter over the Connectors grid, each chip with how many connectors it holds.
 * Shown only with the whole catalog at hand, so the counts are the real ones.
 */
export function CategoryChips({
  grid,
  sections,
}: {
  grid: CatalogGridState
  sections: readonly Section[]
}) {
  if (!grid.indexed) return null
  const chips: { id: CategoryPick; title: string; count: number }[] = [
    ...sections.map(({ id, title, items, personalItems }) => ({
      id,
      title,
      count: items.length + personalItems.length + grid.inCategory(id).length,
    })),
    ...(grid.rest.length > 0
      ? [{ id: 'more' as const, title: t('More services'), count: grid.rest.length }]
      : []),
  ].filter(({ count }) => count > 0)
  const total = chips.reduce((sum, { count }) => sum + count, 0)
  const current = chips.some(({ id }) => id === grid.picked) ? grid.picked : null

  if (chips.length < 2) return null

  return (
    <div role="group" aria-label={t('Categories')} className="flex flex-wrap gap-1.5">
      {[{ id: null, title: t('All'), count: total }, ...chips].map(({ id, title, count }) => (
        <Button
          key={id ?? 'all'}
          type="button"
          size="sm"
          variant={current === id ? 'secondary' : 'ghost'}
          aria-pressed={current === id}
          onClick={() => grid.pick(id)}
        >
          {title}
          <span className="ml-1.5 text-[11px] tabular-nums text-tertiary">{count}</span>
        </Button>
      ))}
    </div>
  )
}
