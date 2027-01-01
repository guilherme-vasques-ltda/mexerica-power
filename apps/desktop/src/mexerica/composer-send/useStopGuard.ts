import { useRef } from 'react'

import type { MouseEvent } from 'react'

const GUARD_MS = 3000

/**
 * Stop takes Send's place under the pointer, so the second half of a double click on Send would
 * stop what was just asked. That click is ignored until the pointer leaves the button. A key
 * press, which has no click count, always goes through.
 */
export function useStopGuard(onSubmit: () => void, onStop: () => void) {
  const until = useRef(0)
  const onPointerLeave = () => {
    until.current = 0
  }

  return {
    send: {
      onPointerLeave,
      onClick: (event: MouseEvent) => {
        if (event.detail > 0) until.current = Date.now() + GUARD_MS
        onSubmit()
      },
    },
    stop: {
      onPointerLeave,
      onClick: (event: MouseEvent) => {
        if (event.detail === 0 || Date.now() >= until.current) onStop()
      },
    },
  }
}
