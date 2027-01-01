import { useRef } from 'react'

/**
 * Runs what a menu row opens only once the menu has closed and handed focus back, so a dialog or
 * popover opened from it returns focus to the menu's button.
 */
export function useAfterClose() {
  const pending = useRef<() => void>(undefined)

  return {
    pending,
    later: (run: (() => void) | undefined) => {
      pending.current = run
    },
    onOpenChangeComplete: (open: boolean) => {
      if (open) return
      const run = pending.current

      pending.current = undefined
      // The menu hands focus back just after it closes: what opens next must find it on the button.
      if (run) setTimeout(run)
    },
  }
}
