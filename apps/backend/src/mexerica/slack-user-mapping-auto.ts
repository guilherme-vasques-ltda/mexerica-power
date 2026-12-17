import { isDuplicateKeyError, slackUserMappings } from '@/lib/slack/agent-bot/collections'

import type { SlackUserMapping } from '@/lib/slack/agent-bot/collections'

export type SlackMappingIdentityPair = {
  slackWorkspaceId: string
  teamId: string
  slackUserId: string
  nuphosUserId: string
}

export function slackMappingPairKey(pair: SlackMappingIdentityPair): string {
  return `${pair.slackWorkspaceId}:${pair.teamId}:${pair.slackUserId}:${pair.nuphosUserId}`
}

/**
 * Explicit links (OAuth installer, self-link, admin link) are confirmed; email auto-links are not.
 * Confirmation is bound to the exact `(workspace, team, slackUserId, nuphosUserId)` pair so an
 * inherited `confirmed` flag from another identity can never authorize sensitive actions.
 */
export function isConfirmedSlackUserMapping(
  mapping: SlackUserMapping,
  expectedPair?: SlackMappingIdentityPair,
): boolean {
  if (!mapping.enabled) return false
  const pairKey = slackMappingPairKey(mapping)

  if (expectedPair && slackMappingPairKey(expectedPair) !== pairKey) return false
  if (mapping.confirmed === false) return false
  if (mapping.confirmedFor !== undefined && mapping.confirmedFor !== pairKey) return false
  if (mapping.confirmed === true) {
    return !mapping.createdBy.startsWith('auto:') || mapping.confirmedFor === pairKey
  }

  return !mapping.createdBy.startsWith('auto:')
}

/**
 * Atomically creates an email auto-link only when no row exists for `(workspace, team, slackUserId)`.
 * Uses `$setOnInsert` alone so a concurrently disabled (`enabled: false`) or reassigned mapping
 * is never modified, reactivated, or allowed to inherit another user's `confirmed` flag.
 */
export async function insertAutoSlackUserMapping(data: {
  slackWorkspaceId: string
  slackUserId: string
  teamId: string
  nuphosUserId: string
  createdBy: string
}): Promise<SlackUserMapping | null> {
  const now = new Date()

  try {
    const mapping = await slackUserMappings().findOneAndUpdate(
      {
        slackWorkspaceId: data.slackWorkspaceId,
        teamId: data.teamId,
        slackUserId: data.slackUserId,
      },
      {
        $setOnInsert: {
          slackWorkspaceId: data.slackWorkspaceId,
          slackUserId: data.slackUserId,
          teamId: data.teamId,
          nuphosUserId: data.nuphosUserId,
          enabled: true,
          confirmed: false,
          createdAt: now,
          createdBy: data.createdBy,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )

    if (!mapping || !mapping.enabled || mapping.nuphosUserId !== data.nuphosUserId) return null

    return mapping
  } catch (err) {
    if (isDuplicateKeyError(err)) return null
    throw err
  }
}
