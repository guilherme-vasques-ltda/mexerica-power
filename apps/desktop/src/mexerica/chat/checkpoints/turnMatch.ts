// Which kept rounds belong to which reply (MEP-1305). The app bound a round to the reply its turn
// wrote when it saw that turn end; a round goes only under that reply, and a reply takes one round
// at most. A reply whose turn this computer did not see end gets no card: its round stays on the
// conversation's page.
import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'

type Said = { id: string; role: 'user' | 'assistant' }
type ReplyOf = (turn: UndoTurn) => string | undefined

/** Each round's reply, left out wherever two rounds name the same reply. */
function soleReply(turns: UndoTurn[], replyOf: ReplyOf): ReplyOf {
  const count = new Map<string, number>()

  for (const turn of turns) {
    const reply = replyOf(turn)

    if (reply) count.set(reply, (count.get(reply) ?? 0) + 1)
  }

  return (turn) => {
    const reply = replyOf(turn)

    return reply && count.get(reply) === 1 ? reply : undefined
  }
}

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
  const sole = soleReply(turns, replyOf)

  for (let at = index; at >= 0 && messages[at]?.role === 'assistant'; at -= 1)
    block.add(messages[at]!.id)

  return turns.filter((turn) => block.has(sole(turn) ?? ''))
}

/** Whether some round has no reply of its own on screen, so only the page shows it. */
export function hasUnplaced(messages: Said[], turns: UndoTurn[], replyOf: ReplyOf) {
  const ids = new Set(messages.map((message) => message.id))
  const sole = soleReply(turns, replyOf)

  return turns.some((turn) => !ids.has(sole(turn) ?? ''))
}
