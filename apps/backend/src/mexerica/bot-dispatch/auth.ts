import { getTeamMembership } from '@/lib/identity'
import { isPublicBot } from '@/mexerica/public-bots'
import { personalCredentials } from '@/models/personal-credentials'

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
 * unlinked, or ambiguous mappings.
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

  return memberIds.length === 1 ? (memberIds[0] ?? null) : null
}

/**
 * Explicit authorization rule per Bot:
 * - Private Bots (`!isPublicBot(bot)`) may ONLY be dispatched by their verified
 *   owner (or explicit participant) in the same team — never by unlinked external
 *   collaborators or other teammates.
 * - Shared/public Bots (`isPublicBot(bot)`) may be dispatched when the provider
 *   actor passed channel authorization (and if `requireVerifiedActor` is true, as
 *   in Linear, still requires a verified Mexerica team member).
 */
export function canActorDispatchBot(input: {
  bot: Pick<AgentConversation, 'userId' | 'public' | 'participantIds'>
  verifiedActorUserId: string | null
  requireVerifiedActor: boolean
}): boolean {
  const { bot, verifiedActorUserId, requireVerifiedActor } = input

  if (requireVerifiedActor && !verifiedActorUserId) return false
  if (isPublicBot(bot)) return true
  if (!verifiedActorUserId) return false

  return (
    bot.userId === verifiedActorUserId || Boolean(bot.participantIds?.includes(verifiedActorUserId))
  )
}
