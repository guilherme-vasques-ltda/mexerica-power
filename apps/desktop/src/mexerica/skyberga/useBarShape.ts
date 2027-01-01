// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import type { PointerEvent } from 'react'

/** With nobody using it, the bar becomes the face and the state after this long. */
export const BAR_SHRINK_MS = 5000
/** Small with a Point button, the bar waits this long under the pointer before it grows. */
export const BAR_GROW_MS = 350

/**
 * Small, in full, or open with the conversation. `moment` names what the person should see
 * happen, such as a pause: when it changes the bar shows itself in full again.
 */
export function useBarShape(
  attention: boolean,
  moment: string,
  /** Counts what was dictated: the box it fills has to be on the page. */
  dictated: number,
  /** The small bar has a Point button, which must not move away from the click. */
  pointable = false,
  shrinkMs = BAR_SHRINK_MS,
) {
  const [open, setOpen] = useState(false)
  const [over, setOver] = useState(false)
  const [awake, setAwake] = useState(true)
  const [seen, setSeen] = useState(moment)
  const [heard, setHeard] = useState(dictated)
  const growing = useRef<ReturnType<typeof setTimeout>>(undefined)
  const small = !open && !over && !attention && !awake

  if (seen !== moment) {
    setSeen(moment)
    setAwake(true)
  }
  if (heard !== dictated) {
    setHeard(dictated)
    setOpen(true)
  }
  useEffect(() => {
    if (!awake || open || over || attention) return
    const timer = setTimeout(() => setAwake(false), shrinkMs)

    return () => clearTimeout(timer)
  }, [awake, open, over, attention, moment, shrinkMs])

  useEffect(() => () => clearTimeout(growing.current), [])

  function grow() {
    setOver(true)
    setAwake(true)
  }

  return {
    open,
    small,
    setOpen: useCallback((next: boolean) => {
      setOpen(next)
      setAwake(true)
    }, []),
    hover: {
      onPointerOver: ({ target }: PointerEvent) => {
        clearTimeout(growing.current)
        if (!small || !pointable) grow()
        else if (!(target as Element).closest('[data-bar-point]'))
          growing.current = setTimeout(grow, BAR_GROW_MS)
      },
      onPointerLeave: () => {
        clearTimeout(growing.current)
        setOver(false)
      },
    },
  }
}
