// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

/** The dock pane's width, so the toolbar can fold controls away as it narrows. */
export function usePaneWidth() {
  // A callback ref: the pane mounts only once its artifact has loaded.
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    if (!node) return
    const resize = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(Math.round(entry.contentRect.width))
    })

    resize.observe(node)

    return () => resize.disconnect()
  }, [node])

  return [setNode, width] as const
}
