// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MotionConfig, Reorder } from 'framer-motion'
import { useContext, useEffect, useId, useRef, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'
import { RailNamesContext } from '../../mexerica/berga/screen/rail/railNames'

import { sidebarShortcutPage } from './sidebar-shortcuts'
import { moveTab, pageBeside, setSidebarTabOrder } from './sidebar-tab-order'
import { SidebarPageTab } from './SidebarPageTab'
import { SIDEBAR_PAGES } from './swipe-gesture'
import { useSidebarTabOrder } from './useSidebarMode'
import { useSidebarShortcutHints } from './useSidebarShortcutHints'

import type { SidebarTabOrder } from './sidebar-tab-order'
import type { SidebarPage } from './swipe-gesture'
import type { KeyboardEvent, ReactNode } from 'react'

/**
 * Semantic mode switches, each with a visible count: unread Bots and Tasks, open questions on the Inbox.
 * Drag a tab (or Alt+Arrow) to reorder; the swipe pages and arrow keys follow the order.
 */
export function SidebarPageTabs({
  page,
  onPage,
  counts,
  orientation = 'horizontal',
  panels = true,
  shortcutsOnly = false,
  inboxLabel,
  bots,
}: {
  page: SidebarPage
  onPage: (page: SidebarPage) => void
  /** Bots, Tasks and Inbox, in page order. */
  counts: readonly [number, number, number]
  /** Vertical in the icon rail: the drag runs top to bottom and Alt+Up/Down move a tab. */
  orientation?: 'horizontal' | 'vertical'
  /** Whether the pages are on screen; with a scope shown instead, no tab is selected. */
  panels?: boolean
  shortcutsOnly?: boolean
  inboxLabel?: string
  /** Mexerica: what the Conversations tab wears in Berga's new screen. */
  bots?: { icon: ReactNode; mark: ReactNode }
}) {
  const vertical = orientation === 'vertical'
  const named = useContext(RailNamesContext)
  const labels = [t('Conversations'), t('Tasks'), inboxLabel ?? t('Inbox')]
  const order = useSidebarTabOrder()
  const showHints = useSidebarShortcutHints()

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const next = sidebarShortcutPage(event, order, isMac)

      if (next === undefined) return
      if (document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      onPage(next)
    }

    const unsubscribe = window.api?.onAppShortcut?.((action) => {
      const match = /^select-sidebar-tab-([1-3])$/.exec(action)

      if (!match || document.querySelector('[aria-modal="true"]')) return
      onPage(order[Number(match[1]) - 1])
    })

    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      unsubscribe?.()
    }
  }, [order, onPage])
  const bounds = useRef<HTMLDivElement>(null)
  const hintId = useId()
  // While a drag is in flight the bar previews the order; it is saved on drop.
  const [preview, setPreview] = useState<SidebarTabOrder | null>(null)
  const dropping = useRef<SidebarTabOrder | null>(null)
  const [announcement, setAnnouncement] = useState('')

  if (shortcutsOnly) return null
  const shown = preview ?? order
  const label = (id: SidebarPage) =>
    counts[id] > 0 ? `${labels[id]} · ${String(counts[id])}` : labels[id]
  const announce = (next: SidebarTabOrder, moved: SidebarPage) =>
    setAnnouncement(
      t('{tab} moved to position {position} of {total}', {
        tab: labels[moved],
        position: next.indexOf(moved) + 1,
        total: next.length,
      }),
    )
  const focus = (id: SidebarPage) =>
    document.getElementById(`sidebar-${SIDEBAR_PAGES[id]}-tab`)?.focus()

  const keyDown = (id: SidebarPage) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const keys: Record<string, number> = {
      [vertical ? 'ArrowUp' : 'ArrowLeft']: -1,
      [vertical ? 'ArrowDown' : 'ArrowRight']: 1,
      Home: -9,
      End: 9,
    }

    if (!Object.hasOwn(keys, event.key)) return
    const delta = keys[event.key]

    event.preventDefault()
    if (event.altKey) {
      const next = moveTab(order, id, delta)

      if (next === order) return
      setSidebarTabOrder(next)
      announce(next, id)
      // The button keeps its DOM node, but re-focus in case the move blurred it.
      requestAnimationFrame(() => focus(id))

      return
    }
    const next = pageBeside(order, id, delta)

    onPage(next)
    focus(next)
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="sidebar-page-indicators flex shrink-0 justify-center titlebar-no-drag"
        role="tablist"
        aria-label={labels.join(' / ')}
        aria-orientation={orientation}
        data-orientation={orientation}
      >
        <Reorder.Group
          ref={bounds}
          as="div"
          axis={vertical ? 'y' : 'x'}
          role="presentation"
          values={shown as SidebarPage[]}
          onReorder={(next: SidebarPage[]) => {
            api.sidebarAlignmentFeedback?.()
            dropping.current = next
            setPreview(next)
          }}
          className="sidebar-page-tabs"
        >
          {shown.map((id, index) => (
            <SidebarPageTab
              key={SIDEBAR_PAGES[id]}
              page={id}
              label={label(id)}
              caption={vertical && !named ? undefined : labels[id]}
              dress={id === 0 ? bots : undefined}
              shortcutHint={showHints ? String(index + 1) : undefined}
              tooltipSide={vertical ? 'right' : undefined}
              shortcut={`${isMac ? 'ctrl' : 'alt'}+${String(index + 1)}`}
              count={counts[id]}
              active={page === id}
              panel={panels}
              bounds={bounds}
              hintId={hintId}
              onSelect={() => onPage(id)}
              onKeyDown={keyDown(id)}
              onDrop={() => {
                const next = dropping.current

                dropping.current = null
                setPreview(null)
                if (!next) return
                setSidebarTabOrder(next)
                announce(next, id)
              }}
            />
          ))}
        </Reorder.Group>
        <span id={hintId} className="sr-only">
          {t('Press Alt and an arrow key to move this tab')}
        </span>
        <span role="status" aria-live="polite" className="sr-only">
          {announcement}
        </span>
      </div>
    </MotionConfig>
  )
}
