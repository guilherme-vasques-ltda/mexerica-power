import { useEffect } from 'react'

import { isImeEscape } from '../../lib/imeEscape'

import type { RefObject } from 'react'

/** While an answer is on the way, Escape inside the dialog stops it; the next one closes. */
export function useEscapeCancels(inside: RefObject<HTMLElement | null>, cancel?: () => void) {
  useEffect(() => {
    if (!cancel) return
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || isImeEscape(event) || event.defaultPrevented) return
      const dialog = inside.current?.closest('[role="dialog"]')

      if (event.target !== document.body && !dialog?.contains(event.target as Node)) return
      event.preventDefault()
      cancel?.()
    }
    document.addEventListener('keydown', onKey, true)

    return () => document.removeEventListener('keydown', onKey, true)
  }, [inside, cancel])
}
