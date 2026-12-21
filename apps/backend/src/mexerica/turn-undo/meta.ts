// Names the round a prompt starts on a person's computer (MEP-1305). The app there keeps the
// round's files and strips the key before the agent sees it. The key is the run's own
// (`reply-key.ts`), stored on its reply alone (MEP-1488).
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
  undoKey?: string
  userId: string
  conversationOwnerUserId?: string
}): Partial<TurnUndoContext> {
  return {
    teamId: args.teamId,
    sessionId: args.conversationId,
    turnKey: args.undoKey,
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

/** 2: each round's key is the server's, stored on its reply (MEP-1488). 1 named it by the request. */
export const turnUndoCapabilities = () => ({ turnUndo: mexericaTurnUndoEnabled() ? 2 : 0 })
