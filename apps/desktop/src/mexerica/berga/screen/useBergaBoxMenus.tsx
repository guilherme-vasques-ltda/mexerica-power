import { useContext, useRef } from 'react'

import { BoxMenuItems } from './BoxMenuItems'
import { BergaScreenContext } from './context'
import { useAfterClose } from './useAfterClose'

import type { ReactNode } from 'react'

/** What Berga's new screen changes around the message box; nothing in any other chat. */
export function useBergaBoxMenus(aiMenu: boolean) {
  const screen = useContext(BergaScreenContext)
  const chip = useRef<HTMLElement>(null)
  const after = useAfterClose()

  return {
    /** Set when the box's secondary controls live in the AI menu, anchored to its chip. */
    aiAnchor: screen && aiMenu ? chip : undefined,
    plusItems: (items: ReactNode) =>
      screen ? (
        <>
          {items}
          <BoxMenuItems onPick={after.later} />
        </>
      ) : (
        items
      ),
    plusClosed: screen ? after.onOpenChangeComplete : undefined,
  }
}
