import clsx from 'clsx'
import { useContext, useLayoutEffect, useRef } from 'react'

import { ListSearchField } from './ListSearchField'
import { SidebarOwnHeader } from './SidebarOwnHeader'
import { TopBar } from './TopBar'
import { TopBarSlotContext } from './topBarSlot'

import type { SidebarHeaderProps } from './SidebarOwnHeader'
import type { ReactNode } from 'react'

/** Whether this component sits under the window's top bar. */
export function useHasTopBar(): boolean {
  return useContext(TopBarSlotContext) !== null
}

/**
 * Hands `node` to the window's top bar, the same way the active pane hands over
 * its sidebar. Only a caller in the active pane passes `active`: a component
 * every pane renders (the no-team sidebar) would otherwise let an inactive pane
 * overwrite the active pane's bar. Returns whether there is a top bar; outside
 * a workspace there is none, and the caller draws its own header as before.
 */
export function useTopBar(node: ReactNode, active = true): boolean {
  const slot = useContext(TopBarSlotContext)
  // Whether this caller holds the bar; only then does unmounting release it.
  const shownRef = useRef(false)

  useLayoutEffect(() => {
    if (!slot) return
    // Going inactive releases nothing: the pane taking over shows its own bar,
    // possibly earlier in this same commit, and a release would clear it.
    shownRef.current = active
    if (active) slot.show(node)
  })
  useLayoutEffect(
    () => () => {
      if (shownRef.current) slot?.release()
      shownRef.current = false
    },
    [slot],
  )

  return slot !== null
}

/**
 * The sidebar's header: handed to the window's top bar when there is one, and
 * the list card then starts with its search field; otherwise drawn at the top
 * of the list as before (the old 44px strip, with its search button, and the
 * team switcher under it). BERGA's row, when there is one, comes first in the list card, above
 * the search field. Returns what the list should draw.
 */
export function useSidebarHeader(props: SidebarHeaderProps): ReactNode {
  const { onSearch, berga, ...bar } = props
  const topBar = useTopBar(<TopBar {...bar} />)

  return topBar ? (
    <>
      {berga}
      <div className={clsx('flex-shrink-0', onSearch && 'px-2.5 pt-2.5 pb-1.5')}>
        {onSearch && <ListSearchField onSearch={onSearch} />}
      </div>
    </>
  ) : (
    <>
      <SidebarOwnHeader {...bar} onSearch={onSearch} />
      {berga}
    </>
  )
}
