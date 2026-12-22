import { useCallback, useEffect, useRef, useState } from 'react'

import { AskPanel } from './AskPanel'

import type {
  PanelAction,
  PanelView,
  ShowOnScreenPageApi,
} from '../../../shared/mexerica/show-on-screen'

/** The panel's page: shows what the app sends it and tells the main process how tall it is. */
export function AskPanelPage({ page }: { page: ShowOnScreenPageApi }) {
  const [view, setView] = useState<PanelView | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const act = useCallback((action: PanelAction) => void page.act(action), [page])

  useEffect(() => {
    let live = false
    const off = page.onView((next) => {
      live = true
      setView(next)
    })

    void page.view().then((next) => {
      if (!live && next) setView(next)
    })

    return off
  }, [page])

  const shown = view !== null

  useEffect(() => {
    if (!shown || !card.current) return
    const node = card.current
    const observer = new ResizeObserver(() => void page.resize(node.offsetHeight))

    observer.observe(node)

    return () => observer.disconnect()
  }, [page, shown])

  return (
    view && (
      <div ref={card} className="border border-line-control bg-surface-raised">
        <AskPanel view={view} act={act} />
      </div>
    )
  )
}
