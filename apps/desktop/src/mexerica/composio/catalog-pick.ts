import type { PluginCategoryId } from './catalog-categories'

/** A chip of the category filter: one of the grid's categories, or the services none takes. */
export type CategoryPick = PluginCategoryId | 'more'

/** What the category filter leaves on screen for the chip picked (`null` for all). */
export function categoryFilter<S>({
  picked,
  rest,
  inCategory,
}: {
  picked: CategoryPick | null
  rest: readonly S[]
  inCategory: (id: PluginCategoryId) => readonly S[]
}) {
  return {
    /** Every service a section shows: all of them, never a first few. */
    shownIn: (id: CategoryPick): readonly S[] => (id === 'more' ? rest : inCategory(id)),
    /**
     * The sections the picked chip leaves, and whether "More services" stays: everything when
     * nothing is picked; only the picked one otherwise, even when a search leaves it empty.
     */
    pickFrom: <T extends { id: PluginCategoryId }>(list: readonly T[]) =>
      picked === null
        ? { sections: list, rest: true }
        : { sections: list.filter(({ id }) => id === picked), rest: picked === 'more' },
  }
}
