import { measureElement, observeElementRect, useVirtualizer } from '@tanstack/react-virtual'
import { useLayoutEffect, useState } from 'react'

import type { RefObject } from 'react'

export function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let at = node?.parentElement ?? null; at; at = at.parentElement) {
    if (/(auto|scroll)/u.test(getComputedStyle(at).overflowY)) return at
  }

  return null
}

/**
 * The rows in view of a list that scrolls with what is around it, such as the body of a dialog.
 * `margin` is where the list starts inside that scroller.
 */
export function useVirtualRows(
  list: RefObject<HTMLElement | null>,
  options: {
    count: number
    getItemKey: (index: number) => string
    estimateSize: (index: number) => number
    enabled?: boolean
  },
) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [margin, setMargin] = useState(0)

  useLayoutEffect(() => {
    const parent = scrollParent(list.current)

    setScroller(parent)
    if (parent && list.current) {
      setMargin(
        list.current.getBoundingClientRect().top -
          parent.getBoundingClientRect().top +
          parent.scrollTop,
      )
    }
  }, [list])
  const virtualizer = useVirtualizer({
    ...options,
    getScrollElement: () => scroller,
    scrollMargin: margin,
    overscan: 6,
    // Hidden with its page, such as a tab of the Catalog, a list measures zero. Its rows keep the
    // sizes they had, so they are there at once when the page shows again.
    observeElementRect: (instance, resize) =>
      observeElementRect(instance, (rect) => {
        if (rect.height > 0) resize(rect)
      }),
    measureElement: (row, entry, instance) => {
      const size = measureElement(row, entry, instance)
      const index = instance.indexFromElement(row)

      return (
        size ||
        (instance.itemSizeCache.get(options.getItemKey(index)) ?? options.estimateSize(index))
      )
    },
  })

  return { virtualizer, margin }
}
