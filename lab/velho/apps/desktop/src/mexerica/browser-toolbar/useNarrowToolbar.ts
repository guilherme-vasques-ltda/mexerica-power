import { useCallback, useState } from 'react'

/** Under this width the whole toolbar no longer fits beside a usable address. */
const NARROW = 400
/** The side panel of the smallest window: Reload leaves too, so the address stays readable. */
const TINY = 280

/** Whether the measured bar is too narrow for every button. */
export function useNarrowToolbar() {
  const [width, setWidth] = useState(NARROW)
  const ref = useCallback((bar: HTMLElement | null) => {
    if (!bar || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const { width } = bar.getBoundingClientRect()

      // Zero while the tab is hidden: keep what we had.
      if (width > 0) setWidth(width)
    }

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(bar)

    return () => observer.disconnect()
  }, [])

  return { ref, narrow: width < NARROW, tiny: width < TINY }
}
