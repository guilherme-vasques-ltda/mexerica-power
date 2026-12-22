// Whether a starting turn is the person's own (MEP-716), stamped as
// `activeTurnHuman` for the memory guard, apart from the turn's origin.
type StampedTurn = {
  humanTurn?: boolean
  signedIn?: boolean
  queued?: { id: string; chat?: { signedIn?: true } }
}

/**
 * Whether a starting turn is the person's own, for the memory guard: sent from
 * the signed-in app now, or an app send that waited in the queue carrying the
 * proof the server recorded when it took it, and nothing else in the turn.
 */
export function personsOwnTurn(turn: StampedTurn, incomingIds: readonly string[]): boolean {
  if (turn.humanTurn !== true) return false
  if (turn.signedIn === true) return true

  return (
    turn.queued?.chat?.signedIn === true &&
    incomingIds.length === 1 &&
    incomingIds[0] === turn.queued.id
  )
}

/**
 * The inputs of the turn a resume takes up again: the last messages a person or another
 * conversation sent, whatever was stored after them.
 */
export function resumedInputs<M extends { role: string }>(messages: readonly M[]): M[] {
  const end = messages.findLastIndex((message) => message.role === 'user') + 1
  const start = messages.slice(0, end).findLastIndex((message) => message.role !== 'user') + 1

  return messages.slice(start, end)
}
