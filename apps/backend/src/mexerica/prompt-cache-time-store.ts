// Persistence and bounded process-local cache for prompt-cache time anchors.
import { db } from '@/lib/db'
import { validTimeZone } from '@/mexerica/berga/brief-policy'
import { briefPreferences } from '@/mexerica/berga/brief-store'

import { buildWriteGuardFilter, promptCacheManualEpoch } from './prompt-cache-time-policy'

import type { PromptCacheTimeAnchor, PromptCacheTimeConversation } from './prompt-cache-time-policy'

export type TimeZoneRead = { ok: true; timeZone: string | null } | { ok: false; timeZone: null }
export type ConversationRead =
  { ok: true; conversation: PromptCacheTimeConversation | null } | { ok: false; conversation: null }

const MAX_CACHED_ANCHORS = 2_000
const PROJECTION = {
  sessionHomeEpoch: 1,
  compactionMessageCount: 1,
  claudeCodePreview: 1,
  mexericaPromptCacheTime: 1,
  mexericaPromptCacheEpoch: 1,
} as const
const anchorCache = new Map<string, PromptCacheTimeAnchor>()

const cacheKey = (teamId: string, sessionId: string) => `${teamId}:${sessionId}`
const conversations = () =>
  db().collection<PromptCacheTimeConversation & { sessionId: string; teamId?: string }>(
    'agent_conversations',
  )

export function getCachedAnchor(
  teamId: string,
  sessionId: string,
): PromptCacheTimeAnchor | undefined {
  return anchorCache.get(cacheKey(teamId, sessionId))
}

export function rememberAnchor(
  teamId: string,
  sessionId: string,
  anchor: PromptCacheTimeAnchor,
): void {
  const key = cacheKey(teamId, sessionId)

  anchorCache.delete(key)
  anchorCache.set(key, anchor)
  while (anchorCache.size > MAX_CACHED_ANCHORS) {
    const oldest = anchorCache.keys().next().value

    if (oldest === undefined) break
    anchorCache.delete(oldest)
  }
}

/** Clears process-local prompt-cache time anchors (for tests or explicit resets). */
export function clearPromptCacheTimeMemory(sessionId?: string, teamId?: string): void {
  if (!sessionId) {
    anchorCache.clear()

    return
  }
  if (teamId) {
    anchorCache.delete(cacheKey(teamId, sessionId))

    return
  }
  for (const key of anchorCache.keys()) {
    if (key.endsWith(`:${sessionId}`)) anchorCache.delete(key)
  }
}

export async function readUserTimeZone(teamId: string, userId: string): Promise<TimeZoneRead> {
  try {
    const doc = await briefPreferences().findOne(
      { teamId, userId },
      { projection: { timeZone: 1 } },
    )
    const zone = typeof doc?.timeZone === 'string' ? doc.timeZone.trim() : ''

    return { ok: true, timeZone: zone && validTimeZone(zone) ? zone : null }
  } catch {
    return { ok: false, timeZone: null }
  }
}

export async function readConversation(
  sessionId: string,
  teamId: string,
): Promise<ConversationRead> {
  try {
    const doc = await conversations().findOne({ sessionId, teamId }, { projection: PROJECTION })

    return { ok: true, conversation: doc }
  } catch {
    return { ok: false, conversation: null }
  }
}

/** Reads the conversation's current manual prompt-cache generation before a session/load call. */
export async function readPromptCacheManualEpoch(
  sessionId: string,
  teamId: string,
): Promise<number | undefined> {
  const result = await readConversation(sessionId, teamId)

  return result.ok ? promptCacheManualEpoch(result.conversation) : undefined
}

export async function tryPersistAnchor(args: {
  sessionId: string
  teamId: string
  conversation: PromptCacheTimeConversation | null
  openabSessionId?: string
  anchor: PromptCacheTimeAnchor
}): Promise<'written' | 'conflict' | 'error'> {
  try {
    const result = await conversations().updateOne(buildWriteGuardFilter(args), {
      $set: { mexericaPromptCacheTime: args.anchor },
    })

    return result.matchedCount > 0 ? 'written' : 'conflict'
  } catch {
    return 'error'
  }
}

/** Explicitly renews the anchor for a fresh session or post-compaction epoch across replicas. */
export async function renewPromptCacheTimeAnchor(args: {
  sessionId: string
  teamId?: string | null
  openabSessionId?: string
}): Promise<void> {
  const filter: Record<string, unknown> = {
    sessionId: args.sessionId,
    ...(args.teamId ? { teamId: args.teamId } : {}),
    ...(args.openabSessionId ? { 'claudeCodePreview.openabSessionId': args.openabSessionId } : {}),
  }

  try {
    const result = await conversations().updateOne(filter, {
      $unset: { mexericaPromptCacheTime: '' },
      $inc: { mexericaPromptCacheEpoch: 1 },
    })

    if (!args.openabSessionId || result.matchedCount > 0) {
      clearPromptCacheTimeMemory(args.sessionId, args.teamId ?? undefined)
    }
  } catch {
    if (!args.openabSessionId) clearPromptCacheTimeMemory(args.sessionId, args.teamId ?? undefined)
  }
}
