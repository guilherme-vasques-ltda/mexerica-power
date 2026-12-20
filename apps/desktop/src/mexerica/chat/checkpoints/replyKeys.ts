// Which reply each turn wrote (MEP-1305). When a turn ends, the server names its key, the one the
// round kept on this computer carries; the reply the turn opened has the id of its stream. Kept
// here so a reply still finds its round after the app opens again.
const STORE = 'mexerica.turnUndo.replies'
const MOST = 500

let replies: Map<string, string> | null = null

function load(): Map<string, string> {
  if (replies) return replies
  replies = new Map()
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(STORE) ?? '[]')

    if (Array.isArray(saved))
      for (const pair of saved)
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string')
          replies.set(pair[0], pair[1])
  } catch {
    // Nothing saved yet, or it was not readable: replies before now get no card.
  }

  return replies
}

/** Notes that the turn with this key wrote the reply with this id. */
export function rememberTurnReply(turnKey: unknown, replyId: string) {
  if (typeof turnKey !== 'string' || !turnKey || turnKey.length > 200 || !replyId) return
  const map = load()

  if (map.get(turnKey) === replyId) return
  map.delete(turnKey)
  map.set(turnKey, replyId)
  for (const oldest of map.keys()) {
    if (map.size <= MOST) break
    map.delete(oldest)
  }
  try {
    globalThis.localStorage?.setItem(STORE, JSON.stringify([...map]))
  } catch {
    // No room to save: the card still shows until the app closes.
  }
}

/** The id of the reply the turn with this key wrote, when this computer saw it end. */
export const replyOfTurn = (turnKey: string) => load().get(turnKey)
