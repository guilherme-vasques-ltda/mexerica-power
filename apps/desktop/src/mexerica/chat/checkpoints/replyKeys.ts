// Which reply each round of a conversation wrote (MEP-1305). When a turn ends, the server names
// its key and the reply it opened has the id of its stream. That pair is only noted, for the
// conversation whose stream it came on in this app. It binds a round once this account's own rounds
// of that conversation, read from this computer, hold exactly one round with that key: the first
// pair of a round wins, a reply binds one round at most, and a bound pair never moves. Kept so a
// reply still finds its round after the app opens again.
import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'

const STORE = 'mexerica.turnUndo.replies'
const MOST = 500
const WAITING = 50

type Pair = { turnKey: string; replyId: string }
type Bound = [sessionId: string, checkpointId: string, replyId: string]

const waiting = new Map<string, Pair[]>()
let bound: Bound[] | null = null

const text = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 200

function load(): Bound[] {
  if (bound) return bound
  bound = []
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(STORE) ?? '[]')

    if (Array.isArray(saved))
      for (const entry of saved)
        if (Array.isArray(entry) && entry.length === 3 && entry.every(text))
          bound.push(entry as Bound)
  } catch {
    // Nothing saved yet, or it was not readable: replies before now get no card.
  }

  return bound
}

/** Notes that, in this conversation, the turn with this key ended on the stream of this reply. */
export function noteTurnReply(sessionId: string, turnKey: unknown, replyId: string) {
  if (!text(sessionId) || !text(turnKey) || !text(replyId)) return
  const pairs = waiting.get(sessionId) ?? []

  if (pairs.some((pair) => pair.turnKey === turnKey)) return
  waiting.set(sessionId, [...pairs, { turnKey, replyId }].slice(-WAITING))
}

/** Binds the noted pairs of a conversation to its rounds, as this computer just read them. */
export function bindTurnReplies(sessionId: string, turns: UndoTurn[]) {
  const pairs = waiting.get(sessionId)

  if (!pairs) return
  const all = load()
  const mine = all.filter(([session]) => session === sessionId)
  const left: Pair[] = []
  const before = all.length

  for (const pair of pairs) {
    const rounds = turns.filter((turn) => turn.turnKey === pair.turnKey)
    const round = rounds[0]

    if (!round) left.push(pair)
    else if (
      rounds.length === 1 &&
      !mine.some(([, id, reply]) => id === round.checkpointId || reply === pair.replyId)
    ) {
      const entry: Bound = [sessionId, round.checkpointId, pair.replyId]

      all.push(entry)
      mine.push(entry)
    }
  }
  if (left.length > 0) waiting.set(sessionId, left)
  else waiting.delete(sessionId)
  if (all.length === before) return
  all.splice(0, Math.max(0, all.length - MOST))
  try {
    globalThis.localStorage?.setItem(STORE, JSON.stringify(all))
  } catch {
    // No room to save: the card still shows until the app closes.
  }
}

/** The reply each round of this conversation wrote, when this app saw its turn end. */
export const repliesOf =
  (sessionId: string) =>
  (turn: UndoTurn): string | undefined =>
    load().find(([session, id]) => session === sessionId && id === turn.checkpointId)?.[2]
