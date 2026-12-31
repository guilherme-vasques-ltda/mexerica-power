/**
 * After a save the dialog closes and the event's block moves, so the focus follows it; with the
 * block out of sight it goes to the title of the period. Two frames let the dialog hand back first.
 */
export function focusSaved(key: string) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const block = [...document.querySelectorAll<HTMLElement>('[data-event-key]')].find(
        (element) => element.dataset.eventKey === key && element.checkVisibility(),
      )

      ;(block ?? document.querySelector<HTMLElement>('[data-period-title]'))?.focus()
    }),
  )
}
