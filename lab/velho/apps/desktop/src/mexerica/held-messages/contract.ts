// Held messages (MEP-1558): webhook deliveries the server kept from waking a Bot because they read
// like a planted order. Read defensively: a row this app does not understand is left out.

export type HeldMessage = {
  id: string
  sessionId: string
  automation: string
  /** The part that looks like an order. */
  excerpt: string
  /** The message as the Bot would get it. */
  text: string
  state: 'held' | 'read'
  heldAt: string
}

export type HeldDecision = { action: 'run' | 'read' } | { action: 'edit' | 'reply'; text: string }

/** What the server takes in one message, and in a reply to it. */
export const HELD_TEXT_MAX = 4_000
export const HELD_REPLY_MAX = 1_000

/** The server announces it holds messages; one that does not is never asked for them. */
export const announcesHeldMessages = (value: unknown) =>
  (value as { heldMessages?: unknown } | null)?.heldMessages === 1

export function parseHeldMessages(value: unknown): HeldMessage[] {
  const rows = (value as { messages?: unknown } | null)?.messages

  if (!Array.isArray(rows)) return []

  return rows.flatMap((entry: unknown) => {
    const row = entry as Record<string, unknown> | null
    const { id, sessionId, triggerName, excerpt, text, state, heldAt } = row ?? {}

    if (
      typeof id !== 'string' ||
      typeof sessionId !== 'string' ||
      typeof triggerName !== 'string' ||
      typeof excerpt !== 'string' ||
      typeof text !== 'string' ||
      typeof heldAt !== 'string' ||
      (state !== 'held' && state !== 'read')
    )
      return []

    return [{ id, sessionId, automation: triggerName, excerpt, text, state, heldAt }]
  })
}

export const waitingMessages = (rows: readonly HeldMessage[]) =>
  rows.filter((row) => row.state === 'held')
