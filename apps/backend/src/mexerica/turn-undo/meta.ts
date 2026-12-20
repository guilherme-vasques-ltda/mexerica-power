// Names the round a prompt starts on a person's computer (MEP-1305). The app there keeps the
// round's files and strips the key before the agent sees it; nothing is stored on the server.
import { mexericaTurnUndoEnabled } from '@/config/mexerica-turn-undo'

export const TURN_META = 'ai.mexerica/turn'

export type TurnUndoContext = {
  teamId: string
  sessionId: string
  turnKey: string
  owner: string
}

/** The round a chat turn starts, as the runtime's turn arguments name it. */
export function turnUndoContext(args: {
  teamId: string
  conversationId: string
  turnKey?: string
  userId: string
  conversationOwnerUserId?: string
}): Partial<TurnUndoContext> {
  return {
    teamId: args.teamId,
    sessionId: args.conversationId,
    turnKey: args.turnKey,
    owner: args.conversationOwnerUserId ?? args.userId,
  }
}

export function turnUndoMeta(
  turn: Partial<TurnUndoContext> | undefined,
  enabled = mexericaTurnUndoEnabled(),
): Record<string, unknown> {
  if (!enabled || !turn) return {}
  const { teamId, sessionId, turnKey, owner } = turn

  if (!teamId || !sessionId || !turnKey || !owner) return {}

  return { [TURN_META]: { v: 1, teamId, sessionId, turnKey, owner } }
}

export const turnUndoCapabilities = () => ({ turnUndo: mexericaTurnUndoEnabled() ? 1 : 0 })
