/**
 * After a save the dialog closes and the event's block moves, so the focus follows it; with the
 * block out of sight it goes to the title of the period. Two frames let the dialog hand back first.
 * With `from`, the block that had the focus, it is only followed while nobody took the focus on.
 */
export function focusSaved(key: string, from?: HTMLElement) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const now = document.activeElement
      const left = from && now && now !== document.body && now !== from

      if (left || (from && now === from && from.isConnected)) return
      const block = [...document.querySelectorAll<HTMLElement>('[data-event-key]')].find(
        (element) => element.dataset.eventKey === key && element.checkVisibility(),
      )

      ;(block ?? document.querySelector<HTMLElement>('[data-period-title]'))?.focus()
    }),
  )
}

/** A change to the store may redraw the focused block somewhere else, or take it away. */
export function keepFocus() {
  const block = document.activeElement as HTMLElement | null
  const key = block?.dataset?.eventKey

  if (block && key) focusSaved(key, block)
}
