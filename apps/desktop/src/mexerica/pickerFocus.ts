// Keyboard focus and scrolling inside MexeriquinhaPicker's list of choices.
import type React from 'react'

/** Moves focus between choices: left and right step, up and down go to the nearest one a row away. */
export function moveFocus(event: React.KeyboardEvent<HTMLElement>, list: HTMLElement | null) {
  const choices = [
    ...(list?.querySelectorAll<HTMLButtonElement>('[data-mexeriquinha-choice]') ?? []),
  ]
  const from = choices.indexOf(event.target as HTMLButtonElement)

  if (from < 0) return
  let to: number | undefined

  if (event.key === 'ArrowRight') to = from + 1
  else if (event.key === 'ArrowLeft') to = from - 1
  else if (event.key === 'Home') to = 0
  else if (event.key === 'End') to = choices.length - 1
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    to = rowAway(choices, from, event.key === 'ArrowDown' ? 1 : -1)
  if (to === undefined) return
  event.preventDefault()
  choices[Math.min(Math.max(to, 0), choices.length - 1)]?.focus()
}

/** A hidden choice's category heading stays above it when the list brings it into view. */
const HEADING_ROOM = 24

/**
 * How far `box` scrolls to show `item`: nothing when all of it shows, else to near the list's
 * top, where it is seen even when a page around the list shows only its first rows.
 */
export function scrollToShow(box: HTMLElement, item: HTMLElement): number {
  const outer = box.getBoundingClientRect()
  const inner = item.getBoundingClientRect()

  if (inner.top >= outer.top && inner.bottom <= outer.bottom) return 0

  return inner.top - outer.top - HEADING_ROOM
}

/** The choice in the next row (or the previous) closest to this one's column. */
function rowAway(choices: HTMLElement[], from: number, direction: 1 | -1): number {
  const here = choices[from].getBoundingClientRect()
  let best: { index: number; top: number; gap: number } | undefined

  choices.forEach((choice, index) => {
    const box = choice.getBoundingClientRect()
    const beyond = direction === 1 ? box.top > here.top + 2 : box.top < here.top - 2

    if (!beyond) return
    const gap = Math.abs(box.left - here.left)
    const nearer = best && (direction === 1 ? box.top < best.top : box.top > best.top)
    const sameRow = best && Math.abs(box.top - best.top) <= 2

    if (!best || nearer || (sameRow && gap < best.gap)) best = { index, top: box.top, gap }
  })

  // Without layout (or past the last row) a row is one step.
  return best?.index ?? from + direction
}
