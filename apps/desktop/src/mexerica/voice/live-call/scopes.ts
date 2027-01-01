/** The conversations shown with a composer that may call: a composer finds its own by the page. */
export const callable = new Map<string, string>()
const listeners = new Set<() => void>()

export const onScopeChange = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const scopesChanged = () => {
  for (const listener of listeners) listener()
}

const revealers = new Set<(sessionId: string) => void>()

/** A pane brings the conversation into view when its own panel covers it. */
export const onReveal = (reveal: (sessionId: string) => void) => {
  revealers.add(reveal)

  return () => {
    revealers.delete(reveal)
  }
}

export const revealConversation = (sessionId: string) => {
  for (const reveal of revealers) reveal(sessionId)
}
