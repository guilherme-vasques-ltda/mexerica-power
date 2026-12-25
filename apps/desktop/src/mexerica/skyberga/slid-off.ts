// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PointerEvent } from 'react'

/** Whether the pointer is off where the button was on the screen when it was pressed. */
export type SlidOff = (event: PointerEvent) => boolean

/**
 * The panel shrinks under a still pointer when a notice above goes away, and takes the button
 * with it. Only the hand moving off counts, so this is measured on the screen, from the press.
 */
export function slidOffFrom(press: PointerEvent): SlidOff {
  const box = press.currentTarget.getBoundingClientRect()
  const x = press.screenX - press.clientX
  const y = press.screenY - press.clientY

  return ({ screenX, screenY }) =>
    screenX < box.left + x ||
    screenX > box.right + x ||
    screenY < box.top + y ||
    screenY > box.bottom + y
}
