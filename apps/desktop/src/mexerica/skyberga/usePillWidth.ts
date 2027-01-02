import { useLayoutEffect, useRef } from 'react'

/** Where the pill before this one was, so the next goes on from there. */
let last = ''

/**
 * The pill goes to the width of what it says in one movement. Its place takes the new width at
 * once, which is what the window hears of, and the pill moves inside it.
 */
export function usePillWidth() {
  const slot = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const words = row.current
    const place = slot.current
    const pill = place?.firstElementChild as HTMLElement | null | undefined

    if (!words || !place || !pill || typeof ResizeObserver === 'undefined') return
    const fit = () => {
      const { borderLeftWidth, borderRightWidth } = getComputedStyle(pill)
      const width = `${String(Math.ceil(words.offsetWidth + parseFloat(borderLeftWidth) + parseFloat(borderRightWidth)))}px`

      if (place.style.width === width) return
      place.style.width = width
      pill.style.width = width
      last = width
    }
    const seen = new ResizeObserver(fit)

    pill.style.width = last
    pill.getBoundingClientRect()
    fit()
    seen.observe(words)

    return () => seen.disconnect()
  }, [])

  return { slot, row }
}
