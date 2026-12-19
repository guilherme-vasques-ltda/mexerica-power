// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'
import { slackApiGet } from '@/lib/slack/api'

export { resolveSlackUserMapping } from '@/lib/slack/user-mapping'

// In-memory display-name caches for rendering human-readable transcripts —
// raw <@U…>/<#C…> ids only render as names inside Slack itself, so the
// persisted turn text resolves them to real names. Names change rarely; a
// cold miss costs one Tier-4 info call. Lookup failures cache null so a
// broken lookup cannot add an API call per message.
const slackChannelNameCache = new Map<string, { name: string | null; expiresAt: number }>()
const SLACK_NAME_CACHE_TTL_MS = 6 * 60 * 60 * 1000
// Bound the caches for a long-running multi-workspace process: expired
// entries are only skipped on read, so without eviction they pile up forever.
const SLACK_NAME_CACHE_MAX_ENTRIES = 5000

function setNameCacheEntry(
  cache: Map<string, { name: string | null; expiresAt: number }>,
  key: string,
  entry: { name: string | null; expiresAt: number },
): void {
  if (cache.size >= SLACK_NAME_CACHE_MAX_ENTRIES) {
    const now = Date.now()

    for (const [cachedKey, cached] of cache) {
      if (cached.expiresAt <= now) cache.delete(cachedKey)
    }
    // Still full after sweeping expired entries: drop the oldest-inserted.
    while (cache.size >= SLACK_NAME_CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value

      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(key, entry)
}

export async function fetchSlackChannelName(
  botToken: string,
  slackWorkspaceId: string,
  channelId: string,
): Promise<string | null> {
  const key = `${slackWorkspaceId}:${channelId}`
  const cached = slackChannelNameCache.get(key)

  if (cached && cached.expiresAt > Date.now()) return cached.name
  let name: string | null = null

  try {
    const json = await slackApiGet(botToken, 'conversations.info', { channel: channelId })
    const channel = json.channel

    if (channel && typeof channel === 'object' && channel.name?.trim()) {
      name = channel.name.trim()
    }
  } catch (err) {
    logError('slack.agent.conversations_info.error', err, { slack_channel_id: channelId })
  }
  setNameCacheEntry(slackChannelNameCache, key, {
    name,
    expiresAt: Date.now() + SLACK_NAME_CACHE_TTL_MS,
  })

  return name
}
