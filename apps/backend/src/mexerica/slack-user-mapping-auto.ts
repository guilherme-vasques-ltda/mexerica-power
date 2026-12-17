import { isDuplicateKeyError, slackUserMappings } from '@/lib/slack/agent-bot/collections'

import type { SlackUserMapping } from '@/lib/slack/agent-bot/collections'

/**
 * Explicit links (OAuth installer, self-link, admin link) are confirmed; email auto-links are not.
 * Legacy rows without `confirmed` fall back to checking `createdBy`.
 */
export function isConfirmedSlackUserMapping(mapping: SlackUserMapping): boolean {
  if (typeof mapping.confirmed === 'boolean') return mapping.confirmed

  return !mapping.createdBy.startsWith('auto:')
}

/**
 * Atomically creates an email auto-link only when no row exists for `(workspace, team, slackUserId)`.
 * Uses `$setOnInsert` alone so a concurrently disabled (`enabled: false`) or reassigned mapping
 * is never modified or reactivated.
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
