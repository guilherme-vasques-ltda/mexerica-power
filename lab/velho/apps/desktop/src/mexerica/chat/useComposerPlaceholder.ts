import { useCallback, useEffect, useRef, useState } from 'react'

import { cssDurationMs } from '../../lib/motion'

export function useComposerPlaceholder(initial: string) {
  const placeholderRef = useRef<HTMLSpanElement>(null)
  const timerRef = useRef<number | null>(null)
  const displayedRef = useRef(initial)
  const [displayedPlaceholder, setDisplayedPlaceholder] = useState(initial)

  const swapPlaceholder = useCallback((next: string) => {
    if (displayedRef.current === next) return
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }

    const el = placeholderRef.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (!el || reduced) {
      displayedRef.current = next
      setDisplayedPlaceholder(next)

      return
    }

    const dur = cssDurationMs('--text-swap-dur', 150)

    el.classList.add('is-exit')
    timerRef.current = window.setTimeout(() => {
      displayedRef.current = next
      setDisplayedPlaceholder(next)
      el.classList.remove('is-exit')
      el.classList.add('is-enter-start')
      el.getBoundingClientRect() // force the reflow that starts the enter transition
      el.classList.remove('is-enter-start')
      timerRef.current = null
    }, dur)
  }, [])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  return { displayedPlaceholder, placeholderRef, swapPlaceholder }
}
