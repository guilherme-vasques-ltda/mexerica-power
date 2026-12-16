// Freezes the client date/timezone anchor in the system prompt prefix per session or compaction
// epoch so midnight rollovers preserve KV/Prompt Cache, while delivering date/timezone changes
// incrementally in the user turn only when they actually occur.
import { ObjectId } from 'mongodb'

import { liveAttachment } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { localDay, validTimeZone } from '@/mexerica/berga/brief-policy'
import { briefPreferences } from '@/mexerica/berga/brief-store'
import { clientTimeBlockForDate } from '@/mexerica/language-prompt'

import {
  anchorMatchesSession,
  clientTimeUpdateBlock,
  promptCacheTimeEpoch,
} from './prompt-cache-time-policy'

import type { PromptCacheTimeAnchor, PromptCacheTimeConversation } from './prompt-cache-time-policy'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

export {
  anchorMatchesSession,
  clientTimeUpdateBlock,
  promptCacheTimeEpoch,
} from './prompt-cache-time-policy'
export type { PromptCacheTimeAnchor, PromptCacheTimeConversation } from './prompt-cache-time-policy'

export type ResolvedPromptCacheTime = {
  anchor: PromptCacheTimeAnchor | null
  currentTimeZone: string | null
  systemBlock: string
  turnUpdate: string
}

export type PromptCacheTimeScope = {
  teamId: string | null | undefined
  userId: string | null | undefined
  sessionId?: string | null
  conversation?: PromptCacheTimeConversation | null
  epoch?: string | number
  renew?: boolean
  now?: Date
}

export type PromptCacheTimeOptions = Pick<
  PromptCacheTimeScope,
  'conversation' | 'epoch' | 'renew' | 'now'
> & { resolved?: ResolvedPromptCacheTime | Promise<ResolvedPromptCacheTime> }

type PromptCacheTimeArgs = {
  teamId?: string | null
  userId?: string | null
  sessionId?: string | null
  provider?: OpenAbProvider
  promptCacheTime?: PromptCacheTimeOptions
}

export const EMPTY_PROMPT_CACHE_TIME: ResolvedPromptCacheTime = {
  anchor: null,
  currentTimeZone: null,
  systemBlock: '',
  turnUpdate: '',
}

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

function rememberAnchor(teamId: string, sessionId: string, anchor: PromptCacheTimeAnchor): void {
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

async function readUserTimeZone(teamId: string, userId: string): Promise<string | null> {
  try {
    const doc = await briefPreferences().findOne(
      { teamId, userId },
      { projection: { timeZone: 1 } },
    )
    const zone = typeof doc?.timeZone === 'string' ? doc.timeZone.trim() : ''

    return zone && validTimeZone(zone) ? zone : null
  } catch {
    return null
  }
}

async function loadConversation(
  scope: PromptCacheTimeScope,
  teamId: string,
): Promise<PromptCacheTimeConversation | null> {
  if (scope.conversation !== undefined) return scope.conversation
  if (!scope.sessionId) return null

  return conversations()
    .findOne({ sessionId: scope.sessionId, teamId }, { projection: PROJECTION })
    .catch(() => null)
}

function bindOpenabSession(anchor: PromptCacheTimeAnchor, openabSessionId?: string) {
  return !anchor.openabSessionId && openabSessionId
    ? { anchor: { ...anchor, openabSessionId }, bound: true }
    : { anchor, bound: false }
}

function selectReusableAnchor(
  teamId: string,
  sessionId: string,
  conversation: PromptCacheTimeConversation | null,
  match: { epoch: string; userId: string; openabSessionId?: string },
  renew: boolean,
): { anchor: PromptCacheTimeAnchor; needsPersist: boolean } | null {
  if (renew) return null
  const stored = conversation?.mexericaPromptCacheTime

  if (stored && anchorMatchesSession(stored, match)) {
    const { anchor, bound } = bindOpenabSession(stored, match.openabSessionId)

    return { anchor, needsPersist: bound }
  }
  // Never revive a stale in-memory copy after DB already held an invalidated anchor.
  if (stored !== undefined) return null
  const cached = anchorCache.get(cacheKey(teamId, sessionId))

  if (!cached || !anchorMatchesSession(cached, match)) return null
  const { anchor } = bindOpenabSession(cached, match.openabSessionId)

  return { anchor, needsPersist: Boolean(conversation) }
}

function buildFreshAnchor(
  match: { epoch: string; userId: string; openabSessionId?: string },
  timeZone: string | null,
  now: Date,
): PromptCacheTimeAnchor | null {
  if (!timeZone) return null

  return {
    epoch: match.epoch,
    userId: match.userId,
    ...(match.openabSessionId ? { openabSessionId: match.openabSessionId } : {}),
    timeZone,
    date: localDay(now, timeZone),
  }
}

/** Resolves the frozen system-prompt client time anchor and any incremental turn update. */
export async function resolvePromptCacheTime(
  scope: PromptCacheTimeScope,
): Promise<ResolvedPromptCacheTime> {
  const { teamId, userId, sessionId, now = new Date(), renew = false } = scope

  if (!teamId || !userId || !ObjectId.isValid(teamId) || !ObjectId.isValid(userId)) {
    return EMPTY_PROMPT_CACHE_TIME
  }
  const [currentTimeZone, conversation] = await Promise.all([
    readUserTimeZone(teamId, userId),
    loadConversation(scope, teamId),
  ])

  if (!sessionId) {
    const systemBlock = currentTimeZone
      ? clientTimeBlockForDate(currentTimeZone, localDay(now, currentTimeZone))
      : ''

    return { anchor: null, currentTimeZone, systemBlock, turnUpdate: '' }
  }
  const match = {
    epoch: promptCacheTimeEpoch(conversation, scope.epoch),
    userId,
    openabSessionId: liveAttachment(conversation)?.openabSessionId,
  }
  const reused = selectReusableAnchor(teamId, sessionId, conversation, match, renew)
  const anchor = reused?.anchor ?? buildFreshAnchor(match, currentTimeZone, now)

  if (!anchor) return EMPTY_PROMPT_CACHE_TIME
  rememberAnchor(teamId, sessionId, anchor)
  if (!reused || reused.needsPersist) {
    await conversations()
      .updateOne({ sessionId, teamId }, { $set: { mexericaPromptCacheTime: anchor } })
      .catch(() => null)
  }

  return {
    anchor,
    currentTimeZone,
    systemBlock: clientTimeBlockForDate(anchor.timeZone, anchor.date),
    turnUpdate: clientTimeUpdateBlock(anchor, currentTimeZone, now),
  }
}

function resolveFromArgs(args: PromptCacheTimeArgs): Promise<ResolvedPromptCacheTime> {
  if (args.promptCacheTime?.resolved) return Promise.resolve(args.promptCacheTime.resolved)

  return resolvePromptCacheTime({
    teamId: args.teamId,
    userId: args.userId,
    sessionId: args.sessionId,
    ...args.promptCacheTime,
  })
}

/** Stable `<mexerica_client_time>` system-prompt block anchored to the conversation epoch. */
export async function sessionClientTimeBlockFor(args: PromptCacheTimeArgs): Promise<string> {
  return (await resolveFromArgs(args)).systemBlock
}

/** Appends `<mexerica_client_time_update>` to turn context ONLY when local date/zone changed. */
export async function withClientTimeUpdate(
  args: PromptCacheTimeArgs,
  turnContext: string | undefined,
): Promise<string | undefined> {
  if (args.provider === 'mexerica-engine') return turnContext
  const { turnUpdate } = await resolveFromArgs(args).catch(() => EMPTY_PROMPT_CACHE_TIME)

  return turnUpdate ? [turnContext, turnUpdate].filter(Boolean).join('\n\n') : turnContext
}

/** Explicitly renews the anchor for a fresh session or post-compaction epoch across replicas. */
export async function renewPromptCacheTimeAnchor(args: {
  sessionId: string
  teamId?: string | null
}): Promise<void> {
  clearPromptCacheTimeMemory(args.sessionId, args.teamId ?? undefined)
  const filter = args.teamId
    ? { sessionId: args.sessionId, teamId: args.teamId }
    : { sessionId: args.sessionId }

  await conversations()
    .updateOne(filter, {
      $unset: { mexericaPromptCacheTime: '' },
      $inc: { mexericaPromptCacheEpoch: 1 },
    })
    .catch(() => null)
}
