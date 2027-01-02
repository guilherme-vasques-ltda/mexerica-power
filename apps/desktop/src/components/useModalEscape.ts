// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isImeEscape } from '../lib/imeEscape'
import { useEffect } from 'react'

import type { RefObject } from 'react'

/** Toasts are non-modal alert dialogs and don't count. */
function topmostModal() {
  const dialogs = document.querySelectorAll(
    '[role="dialog"][aria-modal="true"], [role="alertdialog"]:not([aria-modal="false"])',
  )

  return dialogs.item(dialogs.length - 1) as Element | null
}

/** Whether a modal is open over `panel`, which then leaves Escape to it. */
export function modalOver(panel: Element | null) {
  const topmost = topmostModal()

  return topmost !== null && !topmost.contains(panel)
}

/** Escape closes the modal, but only while it is the topmost dialog. */
export function useModalEscape(
  open: boolean,
  onClose: (() => void) | undefined,
  panelRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open || !onClose) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || isImeEscape(e) || e.defaultPrevented) return
      // A modal opened over this one (a bind dialog, a confirm over Connectors) takes Escape for
      // itself; only the topmost layer closes.
      const topmost = topmostModal()

      if (topmost && panelRef.current && topmost !== panelRef.current) return
      e.preventDefault()
      onClose?.()
    }
    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose, panelRef])
}
