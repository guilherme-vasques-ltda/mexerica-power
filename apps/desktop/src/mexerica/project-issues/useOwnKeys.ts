// Whether a key pressed now belongs to this area. The chat and every other screen keep their own.
import { useEffect, useRef } from 'react'

import type { RefObject } from 'react'

const FLOATING = '[role="dialog"], [role="menu"], [role="listbox"], [aria-modal="true"]'
const AREA = '[data-issues-area]'

export function useOwnKeys(root: RefObject<HTMLElement | null>) {
  /** Where the person last pressed: with no focus anywhere, that says which screen they are on. */
  const elsewhere = useRef(false)

  useEffect(() => {
    const onPress = (event: Event) => {
      const target = event.target as Element
      const area = root.current

      if (!area || target.closest(FLOATING)) return
      elsewhere.current = !(area.closest(AREA) ?? area).contains(target)
    }

    document.addEventListener('pointerdown', onPress, true)

    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [root])

  return (target: HTMLElement) => {
    const area = root.current
    const shown = area?.checkVisibility?.() ?? true

    if (!area || !shown || area.closest('[inert], [hidden]')) return false
    if (target === document.body) return !elsewhere.current

    return area.contains(target) || target === area.closest(AREA)
  }
}
