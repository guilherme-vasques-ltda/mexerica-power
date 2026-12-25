import { useVirtualizer } from '@tanstack/react-virtual'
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
  })

  return { virtualizer, margin }
}
