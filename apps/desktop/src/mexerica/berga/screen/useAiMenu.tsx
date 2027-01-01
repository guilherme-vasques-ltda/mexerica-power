import { useContext, useImperativeHandle } from 'react'

import { AiMenuRows } from './AiMenuRows'
import { BergaScreenContext } from './context'
import { useAfterClose } from './useAfterClose'

import type { RefObject } from 'react'

/** What Berga's new screen adds to the AI menu under the message box. */
export function useAiMenu({
  inComposer,
  setOpen,
  chipRef,
  chipAnchor,
  finalFocus,
}: {
  inComposer?: boolean
  setOpen: (open: boolean) => void
  chipRef: RefObject<HTMLElement | null>
  /** Given the chip's element, for what a row opens anchored to it. */
  chipAnchor?: RefObject<HTMLElement | null>
  finalFocus: () => boolean | HTMLElement
}) {
  const screen = useContext(BergaScreenContext)
  const after = useAfterClose()

  useImperativeHandle(chipAnchor, () => chipRef.current!)

  return {
    rows: (popover: boolean) =>
      screen &&
      inComposer && (
        <AiMenuRows
          popover={popover}
          onPick={(run) => {
            after.later(run)
            setOpen(false)
          }}
        />
      ),
    // A row that opens something returns focus to the chip first, not to the message box.
    finalFocus: () => (after.pending.current ? (chipRef.current ?? true) : finalFocus()),
    onOpenChangeComplete: after.onOpenChangeComplete,
  }
}
