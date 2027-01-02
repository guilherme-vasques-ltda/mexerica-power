import { useLayoutEffect, useRef } from 'react'

/**
 * The pill goes to the width of what it says in one movement. Its place takes the new width at
 * once, which is what the window hears of, and the pill moves inside it. With something to stop, it
 * keeps its width under the pointer for as long as everything fits, so Stop stays where it was seen.
 */
export function usePillWidth(stops: boolean) {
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
    }
    const seen = new ResizeObserver(fit)

    fit()
    seen.observe(words)

    return () => seen.disconnect()
  }, [])
  useLayoutEffect(() => {
    const words = row.current
    const pill = words?.parentElement

    if (!stops || !words || !pill) return
    const hold = () => {
      words.style.width = `${String(words.offsetWidth)}px`
    }
    const letGo = () => {
      words.style.width = ''
    }

    if (pill.matches(':hover')) hold()
    pill.addEventListener('pointerenter', hold)
    pill.addEventListener('pointerleave', letGo)

    return () => {
      pill.removeEventListener('pointerenter', hold)
      pill.removeEventListener('pointerleave', letGo)
      letGo()
    }
  }, [stops])
  useLayoutEffect(() => {
    const words = row.current

    if (words?.style.width && words.scrollWidth > words.clientWidth) words.style.width = ''
  })

  return { slot, row }
}
