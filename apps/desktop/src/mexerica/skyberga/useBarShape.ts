// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useState } from 'react'

/** With nobody using it, the bar becomes the face and the state after this long. */
export const BAR_SHRINK_MS = 5000

/**
 * Small, in full, or open with the conversation. `moment` names what the person should see
 * happen, such as a pause: when it changes the bar shows itself in full again.
 */
export function useBarShape(
  attention: boolean,
  moment: string,
  /** Counts what was dictated or came back unsent: the box it fills has to be on the page. */
  dictated: number,
  /** Only at rest: what she is doing stays in view for as long as she does it. */
  rests: boolean,
  shrinkMs = BAR_SHRINK_MS,
) {
  const [open, setOpen] = useState(false)
  const [over, setOver] = useState(false)
  const [awake, setAwake] = useState(true)
  const [seen, setSeen] = useState(moment)
  const [heard, setHeard] = useState(dictated)
  const small = rests && !open && !over && !attention && !awake

  if (seen !== moment) {
    setSeen(moment)
    setAwake(true)
  }
  if (heard !== dictated) {
    setHeard(dictated)
    setOpen(true)
  }
  useEffect(() => {
    if (!awake || open || over || attention || !rests) return
    const timer = setTimeout(() => setAwake(false), shrinkMs)

    return () => clearTimeout(timer)
  }, [awake, open, over, attention, rests, moment, shrinkMs])

  return {
    open,
    small,
    setOpen: useCallback((next: boolean) => {
      setOpen(next)
      setAwake(true)
    }, []),
    hover: {
      onPointerOver: () => {
        setOver(true)
        setAwake(true)
      },
      onPointerLeave: () => setOver(false),
    },
  }
}
