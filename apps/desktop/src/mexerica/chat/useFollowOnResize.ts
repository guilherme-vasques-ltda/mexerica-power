// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import type { RefObject } from 'react'

/**
 * Keeps a transcript at its end when its own box changes size (a smaller window, a taller
 * composer), unless the reader went up into the history.
 */
export function useFollowOnResize(
  ref: RefObject<HTMLElement | null>,
  following: RefObject<boolean>,
  lockedToHistory: RefObject<boolean>,
) {
  useEffect(() => {
    const el = ref.current

    if (!el) return
    const sizes = new ResizeObserver(() => {
      if (following.current && !lockedToHistory.current) el.scrollTop = el.scrollHeight
    })

    sizes.observe(el)

    return () => sizes.disconnect()
  }, [following, lockedToHistory, ref])
}
