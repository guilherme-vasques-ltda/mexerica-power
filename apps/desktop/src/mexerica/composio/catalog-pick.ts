import type { PluginCategoryId } from './catalog-categories'

/** With the whole catalog at hand, each section shows this many services until its chip is picked. */
const SECTION_LIMIT = 6

/** A chip of the category filter: one of the grid's categories, or the services none takes. */
export type CategoryPick = PluginCategoryId | 'more'

/** What the category filter leaves on screen for the chip picked (`null` for all). */
export function categoryFilter<S>({
  indexed,
  picked,
  rest,
  inCategory,
}: {
  indexed: boolean
  picked: CategoryPick | null
  rest: readonly S[]
  inCategory: (id: PluginCategoryId) => readonly S[]
}) {
  const limit = indexed && picked === null ? SECTION_LIMIT : Infinity

  return {
    /** The services a section shows now, and how many more its chip would show. */
    shownIn: (id: CategoryPick) => {
      const list = id === 'more' ? rest : inCategory(id)

      return { services: list.slice(0, limit), more: Math.max(0, list.length - limit) }
    },
    /**
     * The sections the picked chip leaves, and whether "More services" stays; everything when
     * nothing is picked or the picked one has nothing left after a search.
     */
    pickFrom: <T extends { id: PluginCategoryId }>(list: readonly T[]) => {
      const present = picked === 'more' ? rest.length > 0 : list.some(({ id }) => id === picked)

      return picked === null || !present
        ? { sections: list, rest: true }
        : { sections: list.filter(({ id }) => id === picked), rest: picked === 'more' }
    },
  }
}
