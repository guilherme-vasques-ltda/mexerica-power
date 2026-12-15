import { getConversationBySessionId } from '@/lib/agent/db'
import { getTeamMembership } from '@/lib/identity'
import { userSessions } from '@/lib/identity/sessions'
import { parseObjectId } from '@/lib/objectid'

import { catalogAuthorizedRevisions } from './owner-call-state'
import { ownerCatalogDispatch } from './owner-dispatch'

import type { DiscoveryAudience } from './presentation'
import type { CatalogProxyRequest } from './owner-dispatch'
import type { OwnerBoundTurn } from './runtime-catalog'

type Client = {
  signInId: string
  actorId: string
  teamId: string
  sessionId: string
  turnId: string
}

export function createOwnerCatalogTurn(
  client: Client,
  proxy?: CatalogProxyRequest,
): OwnerBoundTurn {
  const { signInId, actorId, teamId, sessionId, turnId } = client
  const live = async (audience: DiscoveryAudience) => {
    if (
      audience.sessionId !== sessionId ||
      audience.teamId !== teamId ||
      audience.actorId !== actorId ||
      audience.turnId !== turnId
    )
      return false
    const [conversation, signIn, membership] = await Promise.all([
      getConversationBySessionId(sessionId),
      userSessions().findOne(
        {
          _id: parseObjectId(signInId, 'authSessionId'),
          userId: actorId,
          expiresAt: { $gt: new Date() },
        },
        { projection: { _id: 1 } },
      ),
      getTeamMembership(actorId, teamId),
    ])

    return (
      Boolean(signIn) &&
      (membership?.role === 'EDITOR' || membership?.role === 'ADMINISTRATOR') &&
      conversation?.teamId === teamId &&
      conversation.userId === actorId &&
      !conversation.archivedAt &&
      conversation.agentRuntime === 'antigravity' &&
      conversation.claudeCodePreviewContext?.activeTurnKey === turnId &&
      conversation.claudeCodePreviewContext.activeTurnOrigin === 'user'
    )
  }

  return {
    turnId,
    live,
    revisions: catalogAuthorizedRevisions,
    dispatch: (audience, request) => ownerCatalogDispatch(audience, request, signInId, proxy),
  }
}

export function ownerCatalogTurn(
  args: {
    sessionId: string
    userId: string
    teamId: string
    actorUserId?: string
    catalogSignInId?: string
    humanTurn?: boolean
    origin: string
    resume?: unknown
    channelTurn?: boolean
    slackThread?: unknown
    queued?: unknown
    direct?: boolean
  },
  turnId: string | undefined,
) {
  if (
    !turnId ||
    !args.catalogSignInId ||
    !args.humanTurn ||
    args.origin !== 'user' ||
    args.actorUserId !== args.userId ||
    args.resume ||
    args.channelTurn ||
    args.slackThread ||
    (args.queued && !args.direct)
  )
    return

  return createOwnerCatalogTurn({
    signInId: args.catalogSignInId,
    teamId: args.teamId,
    actorId: args.userId,
    sessionId: args.sessionId,
    turnId,
  })
}
