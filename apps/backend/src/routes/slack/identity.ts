// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'
import { slackApiGet } from '@/lib/slack/api'
import {
  cacheSlackName,
  SLACK_NAME_TTL_MS,
  SLACK_USER_NAME_FAILURE_TTL_MS,
} from '@/lib/slack/user-profile'

import type { SlackNameCache } from '@/lib/slack/user-profile'

export { resolveSlackUserMapping } from '@/lib/slack/user-mapping'

// In-memory display-name caches for rendering human-readable transcripts —
// raw <@U…>/<#C…> ids only render as names inside Slack itself, so the
// persisted turn text resolves them to real names. Names change rarely; a
// cold miss costs one Tier-4 info call. A failed lookup caches null briefly, so
// a broken one cannot add an API call per message.
const slackChannelNameCache: SlackNameCache = new Map()

export async function fetchSlackChannelName(
  botToken: string,
  slackWorkspaceId: string,
  channelId: string,
): Promise<string | null> {
  const key = `${slackWorkspaceId}:${channelId}`
  const cached = slackChannelNameCache.get(key)

  if (cached && cached.expiresAt > Date.now()) return cached.name
  let name: string | null = null
  let ttl = SLACK_NAME_TTL_MS

  try {
    const json = await slackApiGet(botToken, 'conversations.info', { channel: channelId })
    const channel = json.channel

    if (channel && typeof channel === 'object' && channel.name?.trim()) {
      name = channel.name.trim()
    }
  } catch (err) {
    ttl = SLACK_USER_NAME_FAILURE_TTL_MS
    logError('slack.agent.conversations_info.error', err, { slack_channel_id: channelId })
  }
  const now = Date.now()

  cacheSlackName(slackChannelNameCache, key, { name, expiresAt: now + ttl }, now)

  return name
}
