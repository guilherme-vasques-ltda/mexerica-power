// Which live conversation a Gmail review request is about (MEP-805): the owner's own,
// in a team they belong to, never archived. Anything else reads as not found.
import { getReadableConversation } from '@/lib/agent/db'
import { getTeamMembership } from '@/lib/identity'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import type { ReviewScope } from './gmail-review-types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

export type ScopeLookups = {
  verifiedTeam: (c: Ctx, candidate: string | undefined) => Promise<string | undefined>
  conversation: (
    sessionId: string,
    userId: string,
    teamId: string | undefined,
  ) => Promise<{ teamId?: string | null; archivedAt?: unknown; userId: string } | null>
  member: (userId: string, teamId: string) => Promise<unknown>
}

const liveLookups: ScopeLookups = {
  verifiedTeam: resolveVerifiedTeamId,
  conversation: getReadableConversation,
  member: getTeamMembership,
}

export async function conversationScopeWith(
  lookups: ScopeLookups,
  c: Ctx,
  userId: string,
  sessionId: string,
): Promise<ReviewScope | null> {
  // A teamId given in the query counts even empty or blank: it never reads as none.
  const given = c.req.query('teamId')

  if (given !== undefined && !given.trim()) return null
  const asked = readTeamIdCandidate(c)
  const teamId = await lookups.verifiedTeam(c, asked)

  // A team asked for that is malformed or not the caller's is not found; it never
  // falls back to the caller's other scopes.
  if (asked && teamId !== asked) return null
  const conversation = await lookups.conversation(sessionId, userId, teamId)

  if (
    !conversation?.teamId ||
    (teamId !== undefined && conversation.teamId !== teamId) ||
    conversation.archivedAt ||
    conversation.userId !== userId ||
    !(await lookups.member(userId, conversation.teamId))
  ) {
    return null
  }

  return { teamId: conversation.teamId, ownerId: userId, sessionId }
}

export const liveConversationScope = (c: Ctx, userId: string, sessionId: string) =>
  conversationScopeWith(liveLookups, c, userId, sessionId)
