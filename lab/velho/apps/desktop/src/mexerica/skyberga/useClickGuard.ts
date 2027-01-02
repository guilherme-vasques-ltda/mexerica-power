// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useLayoutEffect, useRef } from 'react'

/** A click counts only this long after what it answers came to the page. */
export const CLICK_GUARD_MS = 500

/** Tells whether `shown`, what a button is about now, has been on the page long enough for a click. */
export function useClickGuard(shown: string, now: () => number = Date.now) {
  const since = useRef<{ shown: string; at: number } | null>(null)

  useLayoutEffect(() => {
    since.current = { shown, at: now() }
  }, [shown, now])

  return useCallback(
    () => since.current?.shown === shown && now() - since.current.at >= CLICK_GUARD_MS,
    [shown, now],
  )
}
