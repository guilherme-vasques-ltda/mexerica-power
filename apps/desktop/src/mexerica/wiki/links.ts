export type Link<T> = { id: string; revision: T }
export type Item<T> = Link<T> & {
  title: string
  caption: string
  updatedAt: string
  references: Link<T>[]
  reviewable: boolean
}

export function matches(text: string, query: string) {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

  return fold(text).includes(fold(query.trim()))
}

export function reverseLinks<T>(items: Item<T>[]) {
  const result = new Map<string, Item<T>[]>()

  for (const item of items) {
    for (const id of new Set(item.references.map((ref) => ref.id))) {
      if (id !== item.id) result.set(id, [...(result.get(id) ?? []), item])
    }
  }

  return result
}

export function needsReview<T>(item: Item<T>, items: Item<T>[]) {
  return item.references.some((ref) =>
    items.some(
      (target) => target.reviewable && target.id === ref.id && target.revision !== ref.revision,
    ),
  )
}
