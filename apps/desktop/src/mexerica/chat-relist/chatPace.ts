import { CALM_AFTER_MS, hearsChanges, REST_POLL_MS } from './listPace.ts'

// When each chat followed here last changed, was opened or came back on screen.
const changedAt = new Map<string, number>()

/** The server pushed a change of this chat; null, the push came or went for every chat. */
export function chatChanged(sessionId: string | null, now = Date.now()) {
  for (const id of sessionId === null ? changedAt.keys() : [sessionId])
    if (changedAt.has(id)) changedAt.set(id, now)
}

/**
 * Reads what an open chat shows beside its messages every `everyMs`, as before, until the function
 * returned runs. While the chat's changes are pushed and nothing happens in it, the reads rest:
 * the first change, `busy`, or losing the push brings the pace back at the next turn of the clock.
 */
export function pollChat(
  { teamId, sessionId }: { teamId: string; sessionId: string },
  read: () => void,
  everyMs: number,
  { busy = () => false }: { busy?: () => boolean } = {},
): () => void {
  let readAt = Date.now()

  changedAt.set(sessionId, readAt)
  const tick = () => {
    const now = Date.now()
    const calm = now - (changedAt.get(sessionId) ?? now) >= CALM_AFTER_MS

    if (hearsChanges(teamId) && calm && !busy() && now - readAt < REST_POLL_MS) return
    readAt = now
    read()
  }
  const timer = setInterval(tick, everyMs)

  return () => clearInterval(timer)
}
