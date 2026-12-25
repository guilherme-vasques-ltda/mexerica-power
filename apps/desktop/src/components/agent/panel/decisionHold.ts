const HOLD_MS = 1_000
let heldUntil = 0

export const decisionsHeld = () => performance.now() < heldUntil

/**
 * For a moment no approval or choice card (`data-decision-card`) takes an answer: a waiting card
 * (WaitingApproval) just came, moved or left, and a press still meant for one card must not answer
 * the card that is now in its place.
 */
export function holdDecisions() {
  heldUntil = performance.now() + HOLD_MS
  window.addEventListener('click', stopHeldClick, true)
}

function stopHeldClick(event: MouseEvent) {
  if (!decisionsHeld()) return window.removeEventListener('click', stopHeldClick, true)
  // The second click of a double one is never an answer of its own, on any button.
  if (event.detail < 2 && !(event.target as Element).closest('[data-decision-card]')) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
