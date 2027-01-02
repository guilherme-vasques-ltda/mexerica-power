// Which kept round belongs to which reply (MEP-1305, MEP-1488). The server stores the round's key
// on the reply its run wrote, and nowhere else. A reply takes a round only when its key is on that
// reply alone and names exactly one round this computer kept; otherwise the reply gets no card,
// and the round stays on the conversation's page.
import { turnKeyOf } from './turnPart.ts'

import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'

type Said = { id: string; role: 'user' | 'assistant'; parts: readonly unknown[] }

/** The round of each reply that has one: its key on it alone, naming one round, one id on screen. */
function placed(messages: Said[], turns: UndoTurn[]): Map<string, UndoTurn> {
  const ids = new Map<string, number>()
  const owner = new Map<string, string | null>()

  for (const message of messages) {
    const key = message.role === 'assistant' ? turnKeyOf(message) : undefined

    ids.set(message.id, (ids.get(message.id) ?? 0) + 1)
    if (key) owner.set(key, owner.has(key) ? null : message.id)
  }
  const rounds = new Map<string, UndoTurn>()

  for (const [key, id] of owner) {
    const named = turns.filter((turn) => turn.turnKey === key)

    if (id && ids.get(id) === 1 && named.length === 1 && !named[0]?.overlapped)
      rounds.set(id, named[0]!)
  }

  return rounds
}

/** The round whose card goes under this reply: the one its own stored key names. */
export function turnsOfReply(messages: Said[], messageId: string, turns: UndoTurn[]): UndoTurn[] {
  const round = turns.length > 0 ? placed(messages, turns).get(messageId) : undefined

  return round ? [round] : []
}

/** Whether some round has no reply of its own on screen, so only the page shows it. */
export function hasUnplaced(messages: Said[], turns: UndoTurn[]) {
  const shown = new Set([...placed(messages, turns).values()])

  return turns.some((turn) => !shown.has(turn))
}
