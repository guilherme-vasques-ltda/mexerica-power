import { subscribeTo } from '../../../../shared/mexerica/subscribe-to.ts'

/** The conversations shown with a composer that may call: a composer finds its own by the page. */
export const callable = new Map<string, string>()
const listeners = new Set<() => void>()

export const onScopeChange = subscribeTo(listeners)

export const scopesChanged = () => {
  for (const listener of listeners) listener()
}

const revealers = new Set<(sessionId: string) => void>()

/** A pane brings the conversation into view when its own panel covers it. */
export const onReveal = subscribeTo(revealers)

export const revealConversation = (sessionId: string) => {
  for (const reveal of revealers) reveal(sessionId)
}
