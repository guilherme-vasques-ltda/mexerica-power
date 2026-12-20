// Which kept rounds belong to which reply (MEP-1305). A round carries its turn's key, and the app
// noted which reply that turn wrote when it ended; a round goes only under that reply. A reply
// whose turn this computer did not see end gets no card: its round stays on the conversation's page.
import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'

type Said = { id: string; role: 'user' | 'assistant' }
type ReplyOf = (turnKey: string) => string | undefined

/** The rounds whose card goes under this reply: the last one before the next message of a person. */
export function turnsOfReply(
  messages: Said[],
  messageId: string,
  turns: UndoTurn[],
  replyOf: ReplyOf,
): UndoTurn[] {
  const index = messages.findIndex((message) => message.id === messageId)

  if (index < 0 || messages[index]?.role !== 'assistant' || turns.length === 0) return []
  if (messages[index + 1]?.role === 'assistant') return []
  const block = new Set<string>()

  for (let at = index; at >= 0 && messages[at]?.role === 'assistant'; at -= 1)
    block.add(messages[at]!.id)

  return turns.filter((turn) => block.has(replyOf(turn.turnKey) ?? ''))
}

/** Whether some round has no reply of its own on screen, so only the page shows it. */
export function hasUnplaced(messages: Said[], turns: UndoTurn[], replyOf: ReplyOf) {
  const ids = new Set(messages.map((message) => message.id))

  return turns.some((turn) => !ids.has(replyOf(turn.turnKey) ?? ''))
}
