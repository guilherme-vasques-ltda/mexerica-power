// Which kept rounds belong to which reply (MEP-1305). The server never tells the app the key of a
// round, so a round goes to the person's message sent last before it started, give or take the
// clocks of this computer and the server.
import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'

type Said = { id: string; role: 'user' | 'assistant'; createdAt?: number }

/** How far this computer's clock may be from the server's. */
export const CLOCK_SLACK_MS = 30_000

/** The index of the person's message a round answers, or -1 before any. */
function askedBy(messages: Said[], startedAt: number) {
  let found = -1

  messages.forEach((message, index) => {
    if (message.role === 'user' && (message.createdAt ?? Infinity) <= startedAt + CLOCK_SLACK_MS)
      found = index
  })

  return found
}

/** The rounds whose card goes under this reply: it must be the last reply before the next ask. */
export function turnsOfReply(messages: Said[], messageId: string, turns: UndoTurn[]): UndoTurn[] {
  const index = messages.findIndex((message) => message.id === messageId)

  if (index < 0 || messages[index]?.role !== 'assistant' || turns.length === 0) return []
  if (messages[index + 1]?.role === 'assistant') return []
  let asker = index

  while (asker >= 0 && messages[asker]?.role !== 'user') asker -= 1
  if (asker < 0) return []

  return turns.filter((turn) => askedBy(messages, turn.startedAt) === asker)
}
