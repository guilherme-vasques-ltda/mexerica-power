import { useEffect, useRef } from 'react'

import type { RefObject } from 'react'

/** The conflict notice leaves with the control that had the focus: hand it to the document. */
export function useFocusAfterConflict(
  conflict: boolean,
  field: RefObject<HTMLElement | null>,
  preview: RefObject<HTMLElement | null>,
) {
  const had = useRef(conflict)

  useEffect(() => {
    const resolved = had.current && !conflict

    had.current = conflict
    const active = document.activeElement

    // Focus the person has put somewhere else stays there.
    if (resolved && (!active || active === document.body || !active.isConnected))
      (field.current ?? preview.current)?.focus()
  }, [conflict, field, preview])
}
