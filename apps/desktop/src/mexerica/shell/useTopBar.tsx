import { useContext, useLayoutEffect, useRef } from 'react'

import { SidebarHeaderBar, SidebarTeamSwitcher } from '../../components/sidebar/header'

import { TopBar } from './TopBar'
import { TopBarSlotContext } from './topBarSlot'

import type { TopBarProps } from './TopBar'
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
 * The sidebar's header: handed to the window's top bar when there is one,
 * otherwise drawn at the top of the list as before (the old 44px strip and the
 * team switcher under it). Returns what the list should draw, if anything.
 */
export function useSidebarHeader(props: TopBarProps & { collapsed: boolean }): ReactNode {
  const topBar = useTopBar(<TopBar {...props} />)

  if (topBar) return null
  const {
    teamSegment,
    onOpenComputers,
    onOpenSettings,
    onOpenMyPreferences,
    onCreateTeam,
    canGoBack = false,
    canGoForward = false,
    ...header
  } = props

  return (
    <>
      <SidebarHeaderBar {...header} canGoBack={canGoBack} canGoForward={canGoForward} />
      <SidebarTeamSwitcher
        loading={false}
        teamSegment={teamSegment}
        onOpenComputers={onOpenComputers}
        onOpenSettings={onOpenSettings}
        onOpenMyPreferences={onOpenMyPreferences}
        onCreateTeam={onCreateTeam}
      />
    </>
  )
}
