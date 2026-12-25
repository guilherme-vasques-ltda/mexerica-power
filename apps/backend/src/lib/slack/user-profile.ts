import { logError } from '@/lib/observability'

import { slackApiGet } from './api'

type CacheEntry = { name: string | null; expiresAt: number }
export type SlackNameCache = Map<string, CacheEntry>

const userNameCache: SlackNameCache = new Map()

export const SLACK_NAME_TTL_MS = 6 * 60 * 60 * 1000

// A missing scope or a transient Slack failure can be repaired by reinstalling
// the app. Do not pin that failure for the six-hour success TTL.
export const SLACK_USER_NAME_FAILURE_TTL_MS = 30_000
// Bounds each cache for a long-running multi-workspace process: expired
// entries are only skipped on read, so without eviction they pile up forever.
const MAX_ENTRIES = 5000

export function cacheSlackName(
  cache: SlackNameCache,
  key: string,
  entry: CacheEntry,
  now: number,
): void {
  if (cache.size >= MAX_ENTRIES) {
    for (const [cachedKey, cached] of cache) {
      if (cached.expiresAt <= now) cache.delete(cachedKey)
    }
    while (cache.size >= MAX_ENTRIES) {
      const oldest = cache.keys().next().value

      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(key, entry)
}

export async function fetchSlackUserName(
  botToken: string,
  slackWorkspaceId: string,
  slackUserId: string,
  dependencies: { apiGet?: typeof slackApiGet; now?: () => number } = {},
): Promise<string | null> {
  const now = dependencies.now?.() ?? Date.now()
  const key = `${slackWorkspaceId}:${slackUserId}`
  const cached = userNameCache.get(key)

  if (cached && cached.expiresAt > now) return cached.name

  let name: string | null = null

  try {
    const json = await (dependencies.apiGet ?? slackApiGet)(botToken, 'users.info', {
      user: slackUserId,
    })
    const user = json.user

    if (user && typeof user === 'object') {
      name =
        user.profile?.display_name?.trim() ||
        user.profile?.real_name?.trim() ||
        user.real_name?.trim() ||
        user.name?.trim() ||
        null
    }
  } catch (err) {
    logError('slack.agent.users_info.error', err, { slack_user_id: slackUserId })
  }

  cacheSlackName(
    userNameCache,
    key,
    {
      name,
      expiresAt: now + (name ? SLACK_NAME_TTL_MS : SLACK_USER_NAME_FAILURE_TTL_MS),
    },
    now,
  )

  return name
}

/** Test-only cache reset; exported to keep time-based tests deterministic. */
export function clearSlackUserNameCache(): void {
  userNameCache.clear()
}
