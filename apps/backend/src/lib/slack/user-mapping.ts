// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getTeamMembers } from '@/lib/identity'
import { logError, logEvent } from '@/lib/observability'
import { getSlackUserMapping, insertAutoSlackUserMapping } from '@/lib/slack/agent-bot'
import { slackApiGet } from '@/lib/slack/api'
import { anyAccountBlocked } from '@/mexerica/account-standing'

import type { SlackUserMapping } from '@/lib/slack/agent-bot'

async function fetchSlackUserEmail(botToken: string, slackUserId: string): Promise<string | null> {
  try {
    const json = await slackApiGet(botToken, 'users.info', { user: slackUserId })
    const user = json.user
    const email =
      user && typeof user === 'object' && user.profile?.email ? user.profile.email : undefined

    return email ? email.trim().toLowerCase() : null
  } catch (err) {
    logError('slack.agent.users_info.error', err, { slack_user_id: slackUserId })

    return null
  }
}

export async function resolveSlackUserMapping(
  slackWorkspaceId: string,
  teamId: string,
  slackUserId: string,
  botToken: string,
): Promise<{ mapping: SlackUserMapping | null; email: string | null }> {
  const existing = await getSlackUserMapping(slackWorkspaceId, teamId, slackUserId)

  // A blocked account's link stays, and is as good as none until the block is lifted.
  if (existing)
    return {
      mapping: (await anyAccountBlocked([existing.nuphosUserId])) ? null : existing,
      email: null,
    }

  const email = await fetchSlackUserEmail(botToken, slackUserId)

  if (!email) return { mapping: null, email: null }

  const members = await getTeamMembers(teamId)
  const match = members.find((member) => member.email.trim().toLowerCase() === email)

  if (!match) return { mapping: null, email }
  if (await anyAccountBlocked([match.id])) return { mapping: null, email: null }

  const mapping = await insertAutoSlackUserMapping({
    slackWorkspaceId,
    slackUserId,
    teamId,
    nuphosUserId: match.id,
    createdBy: 'auto:slack-email',
  })

  if (!mapping) return { mapping: null, email }

  logEvent('info', 'slack.agent.user_mapping.auto_link', {
    team_id: teamId,
    slack_workspace_id: slackWorkspaceId,
    slack_user_id: slackUserId,
    nuphos_user_id: match.id,
  })

  return { mapping, email }
}
