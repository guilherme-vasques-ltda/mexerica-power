import type { TeamSession } from './team-openab-runtime'

export type ClaudeCodeAutonomousContext = {
  teamId: string
  conversationId: string
  /** Execution principal of the session — the latest interactive turn's actor. */
  userId: string
  /** Durable conversation owner; owner-scoped checks must use this. */
  conversationOwnerUserId: string
  locale: string
  /** Mexerica: the runtime that started the turn. */
  provider?: string
  handedOffTurnKey?: string
  handoffAdoptionId?: string
  /** Its connection dropped and came back here, so a call it asks about may have an open card. */
  reattached?: true
}

export function autonomousContext(session: TeamSession): ClaudeCodeAutonomousContext {
  return {
    teamId: session.teamId,
    conversationId: session.conversationId,
    userId: session.userId,
    conversationOwnerUserId: session.conversationOwnerUserId ?? session.userId,
    locale: session.locale,
    ...(session.endpoint.provider ? { provider: session.endpoint.provider } : {}),
    ...(session.turnKey ? { handedOffTurnKey: session.turnKey } : {}),
    ...(session.handoffAdoptionId ? { handoffAdoptionId: session.handoffAdoptionId } : {}),
    ...(session.reattached ? { reattached: true } : {}),
  }
}
