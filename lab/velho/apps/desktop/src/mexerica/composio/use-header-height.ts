import { useEffect, useState } from 'react'

import type { CSSProperties } from 'react'

/**
 * The height of a header that sticks to the top of the Connectors list, as the
 * `--connectors-header` variable, so the category list beside the cards sticks right under it.
 */
export function useHeaderHeight<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    if (!node) return
    const measure = () => setHeight(node.offsetHeight)

    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)

    observer.observe(node)

    return () => observer.disconnect()
  }, [node])

  return [setNode, { '--connectors-header': `${String(height)}px` } as CSSProperties] as const
}

/** The Connectors title, description and search, held at the top while the list scrolls. */
export const STICKY_HEADER =
  'sticky top-0 z-10 -mx-6 mb-2 bg-surface-sheet px-6 pb-3 pt-1 [&>p]:mb-0'
