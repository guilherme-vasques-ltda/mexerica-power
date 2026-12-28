import { getTeamMembership } from '@/lib/identity'
import { personalCredentials } from '@/models/personal-credentials'

import { anyAccountBlocked } from '../account-standing'

import type { AgentConversation } from '@/lib/agent/db'

export type VerifiedActorLookup = {
  provider: 'github' | 'linear'
  providerUserId: string
  teamId: string
  workspaceId?: string
}

/**
 * Resolve an external provider's stable immutable user ID to an active member
 * of `teamId` via verified personal OAuth credentials. Fail closed on missing,
 * unlinked, or ambiguous mappings, and on an account the operators blocked.
 */
export async function resolveVerifiedActorUserId(
  input: VerifiedActorLookup,
): Promise<string | null> {
  const providerUserId = input.providerUserId.trim()

  if (!providerUserId) return null
  const filter: Record<string, unknown> = {
    provider: input.provider,
    providerUserId,
    ...(input.provider === 'linear' && input.workspaceId ? { workspaceId: input.workspaceId } : {}),
  }
  const matches = await personalCredentials()
    .find(filter, { projection: { userId: 1 } })
    .limit(5)
    .toArray()
  const memberIds: string[] = []

  for (const row of matches) {
    if (memberIds.includes(row.userId)) continue
    if (await getTeamMembership(row.userId, input.teamId)) memberIds.push(row.userId)
  }

  const [memberId] = memberIds

  // Asked only once the match is known to be the one: leaving a blocked account out of the count
  // would make somebody else's shared link the only one.
  return memberIds.length === 1 && !(await anyAccountBlocked([memberId]))
    ? (memberId ?? null)
    : null
}

/**
 * Explicit authorization rule per Bot (applied identically across webhook
 * dispatchers and resource wakeups):
 * - Every external actor MUST resolve to a verified active Mexerica team member
 *   (`verifiedActorUserId`). Never fall back silently to the Bot owner's allowlist.
 * - A Bot may ONLY be dispatched by its verified owner or an explicit participant,
 *   public or not: a dispatched turn runs with its owner's tools and accounts, while
 *   a teammate reaches a public Bot only as a guest that replies and reacts (MEP-207).
 */
export function canActorDispatchBot(input: {
  bot: Pick<AgentConversation, 'userId' | 'participantIds'>
  verifiedActorUserId: string | null
}): boolean {
  const { bot, verifiedActorUserId } = input

  if (!verifiedActorUserId) return false

  return (
    bot.userId === verifiedActorUserId || Boolean(bot.participantIds?.includes(verifiedActorUserId))
  )
}
