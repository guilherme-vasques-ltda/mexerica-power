import { useEffect, useState } from 'react'

import type { RefObject } from 'react'

/** Whether a scroll box has content below what it shows, so a footer draws its line
 *  only while something scrolls under it. */
export function useMoreBelow(open: boolean, ref: RefObject<HTMLElement | null>): boolean {
  const [moreBelow, setMoreBelow] = useState(false)

  useEffect(() => {
    const box = ref.current

    if (!open || !box) return
    const measure = () => setMoreBelow(box.scrollHeight - box.scrollTop - box.clientHeight > 1)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)

    observer?.observe(box)
    for (const child of Array.from(box.children)) observer?.observe(child)
    box.addEventListener('scroll', measure, { passive: true })
    measure()

    return () => {
      observer?.disconnect()
      box.removeEventListener('scroll', measure)
    }
  }, [open, ref])

  return moreBelow
}
