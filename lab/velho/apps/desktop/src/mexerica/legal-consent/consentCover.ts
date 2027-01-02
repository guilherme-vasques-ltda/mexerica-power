/** Marks the screen while it covers an open workspace. */
export const COVER_ATTR = 'data-legal-consent-cover'
let covering = false

export const coverOpen = () => covering

export function setCoverOpen(open: boolean): void {
  covering = open
}

/** Whether a key pressed while the screen covers an open workspace must not reach it. */
export function keyBlockedByConsent(event: KeyboardEvent, covered: boolean): boolean {
  if (!covered) return false
  if (event.metaKey || event.ctrlKey || event.altKey) return true
  const target = event.target as Element | null

  // The document reader and the account menu open over the screen and close with Escape.
  if (target?.closest?.('[role="dialog"], [role="menu"]')) return false

  return event.key === 'Escape' || !target?.closest?.(`[${COVER_ATTR}]`)
}

// Registered before the workspace loads, so it runs before the workspace's own window handlers.
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (event) => {
      if (keyBlockedByConsent(event, covering)) event.stopImmediatePropagation()
    },
    true,
  )
}
