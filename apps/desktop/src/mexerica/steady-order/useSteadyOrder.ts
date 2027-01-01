import { useState } from 'react'

/** `ids` as `shown` had them, with the new ones after. */
export function steadyOrder(shown: readonly string[], ids: readonly string[]): string[] {
  return [...shown.filter((id) => ids.includes(id)), ...ids.filter((id) => !shown.includes(id))]
}

/**
 * The items in the order they had when `steady` began. A row that enters above the one under the
 * pointer, or moves past it, closes the submenu the person is reading.
 */
export function useSteadyOrder<T extends { id: string }>(items: readonly T[], steady: boolean) {
  const [shown, setShown] = useState<string[]>([])
  const ids = items.map(({ id }) => id)
  const order = steady ? steadyOrder(shown, ids) : ids

  if (order.length !== shown.length || order.some((id, index) => id !== shown[index]))
    setShown(order)

  return order.flatMap((id) => items.find((item) => item.id === id) ?? [])
}
