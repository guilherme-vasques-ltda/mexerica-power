// Whether the address the web page lives at still lets this browser in. A gate in front of it may
// ask people to sign in again while the page is open. Only the page (web/) ever reports it: in the
// Desktop it never ends.
const listeners = new Set<() => void>()
let ended = false

export const pageAccess = {
  ended: () => ended,
  report: (next: boolean) => {
    if (ended === next) return
    ended = next
    for (const listener of listeners) listener()
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },
}

/** The request was turned away before Mexerica saw it. Otherwise it reads as a lost connection. */
export class PageAccessError extends TypeError {
  constructor() {
    super('Failed to fetch')
  }
}

export function turnedAway(error: unknown): boolean {
  if (error instanceof PageAccessError) return true

  return error instanceof Error && error.cause !== undefined && turnedAway(error.cause)
}
