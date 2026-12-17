// Freezes the client date/timezone anchor in the system prompt prefix per session or compaction
// epoch so midnight rollovers preserve KV/Prompt Cache, while delivering date/timezone changes
// incrementally in the user turn only when they actually occur.
import { ObjectId } from 'mongodb'

import { liveAttachment } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { localDay } from '@/mexerica/berga/brief-policy'
import { clientTimeBlockForDate } from '@/mexerica/language-prompt'

import {
  buildFreshAnchor,
  clientTimeUpdateBlock,
  isValidAnchor,
  promptCacheTimeEpoch,
  renderAnchorSystemBlock,
  selectReusableAnchor,
} from './prompt-cache-time-policy'
import {
  getCachedAnchor,
  readConversation,
  readUserTimeZone,
  rememberAnchor,
  tryPersistAnchor,
} from './prompt-cache-time-store'

import type { PromptCacheTimeAnchor, PromptCacheTimeConversation } from './prompt-cache-time-policy'
import type { ConversationRead, TimeZoneRead } from './prompt-cache-time-store'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

export {
  anchorMatchesSession,
  buildWriteGuardFilter,
  clientTimeUpdateBlock,
  promptCacheEpochFilter,
  promptCacheManualEpoch,
  promptCacheTimeEpoch,
  renderAnchorSystemBlock,
  withPromptCacheTimeReset,
} from './prompt-cache-time-policy'
export type { PromptCacheTimeAnchor, PromptCacheTimeConversation } from './prompt-cache-time-policy'
export {
  clearPromptCacheTimeMemory,
  readPromptCacheManualEpoch,
  renewPromptCacheTimeAnchor,
} from './prompt-cache-time-store'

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
  /** Set when a caller's pre-fetch of the conversation failed, so absence is not assumed. */
  conversationReadFailed?: boolean
  epoch?: string | number
  renew?: boolean
  now?: Date
}

export class PromptCacheTimeReadError extends AppError {
  constructor(sessionId: string) {
    super(
      503,
      'prompt_cache_time_unavailable',
      `Could not read prompt-cache time anchor for session ${sessionId}`,
    )
    this.name = 'PromptCacheTimeReadError'
  }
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

const MAX_CAS_ATTEMPTS = 2

const formatResolved = (
  anchor: PromptCacheTimeAnchor,
  currentTimeZone: string | null,
  now: Date,
): ResolvedPromptCacheTime => ({
  anchor,
  currentTimeZone,
  systemBlock: renderAnchorSystemBlock(anchor),
  turnUpdate: clientTimeUpdateBlock(anchor, currentTimeZone, now),
})

async function loadAuthoritativeConversation(
  scope: PromptCacheTimeScope,
  teamId: string,
): Promise<ConversationRead> {
  if (!scope.sessionId) return { ok: true, conversation: scope.conversation ?? null }
  // Always read Mongo authoritatively so a stale pre-loaded snapshot (even with a bound anchor)
  // never hides a newer compaction, renewal, or replacement session.
  const fresh = await readConversation(scope.sessionId, teamId)

  if (!fresh.ok) return fresh
  if (fresh.conversation) return fresh
  if (scope.conversationReadFailed) return { ok: false, conversation: null }

  return { ok: true, conversation: scope.conversation ?? null }
}

function fallbackOnReadError(
  teamId: string,
  sessionId: string,
  tz: TimeZoneRead,
  renew: boolean,
  now: Date,
): ResolvedPromptCacheTime {
  const cached = renew ? undefined : getCachedAnchor(teamId, sessionId)

  if (cached && isValidAnchor(cached)) return formatResolved(cached, tz.timeZone, now)

  // Cold replica with no known cached anchor: never fabricate today's date into the prefix.
  throw new PromptCacheTimeReadError(sessionId)
}

type ResolveAnchorInput = {
  teamId: string
  sessionId: string
  conversation: PromptCacheTimeConversation | null
  tz: TimeZoneRead
  explicitEpoch?: string | number
  renew: boolean
  now: Date
}

type AttemptOutcome =
  | { done: true; result: ResolvedPromptCacheTime }
  | { done: false; conversation: PromptCacheTimeConversation; lastAnchor: PromptCacheTimeAnchor }

async function runAnchorAttempt(input: ResolveAnchorInput): Promise<AttemptOutcome> {
  const { teamId, sessionId, conversation, tz, explicitEpoch, renew, now } = input
  const match = {
    epoch: promptCacheTimeEpoch(conversation, explicitEpoch),
    openabSessionId: liveAttachment(conversation)?.openabSessionId,
  }
  const reused = selectReusableAnchor({
    conversation,
    cached: getCachedAnchor(teamId, sessionId),
    match,
    renew,
  })

  if (!reused && !tz.ok) return { done: true, result: EMPTY_PROMPT_CACHE_TIME }
  const anchor = reused?.anchor ?? buildFreshAnchor(match, tz.timeZone, now)

  if (reused && !reused.needsPersist) {
    rememberAnchor(teamId, sessionId, anchor)

    return { done: true, result: formatResolved(anchor, tz.timeZone, now) }
  }
  const write = await tryPersistAnchor({
    sessionId,
    teamId,
    conversation,
    openabSessionId: match.openabSessionId,
    anchor,
  })

  if (write !== 'conflict') {
    rememberAnchor(teamId, sessionId, anchor)

    return { done: true, result: formatResolved(anchor, tz.timeZone, now) }
  }
  const latest = await readConversation(sessionId, teamId)

  if (!latest.ok) {
    return { done: true, result: fallbackOnReadError(teamId, sessionId, tz, renew, now) }
  }
  if (!latest.conversation) {
    rememberAnchor(teamId, sessionId, anchor)

    return { done: true, result: formatResolved(anchor, tz.timeZone, now) }
  }

  return { done: false, conversation: latest.conversation, lastAnchor: anchor }
}

async function resolveSessionAnchor(input: ResolveAnchorInput): Promise<ResolvedPromptCacheTime> {
  let conversation = input.conversation
  let lastAnchor: PromptCacheTimeAnchor | null = null

  for (let attempt = 0; attempt <= MAX_CAS_ATTEMPTS; attempt++) {
    const outcome = await runAnchorAttempt({
      ...input,
      conversation,
      renew: input.renew && attempt === 0,
    })

    if (outcome.done) return outcome.result
    conversation = outcome.conversation
    lastAnchor = outcome.lastAnchor
  }
  const winner = conversation?.mexericaPromptCacheTime
  const adopted = winner && isValidAnchor(winner) ? winner : lastAnchor

  if (!adopted) return EMPTY_PROMPT_CACHE_TIME
  rememberAnchor(input.teamId, input.sessionId, adopted)

  return formatResolved(adopted, input.tz.timeZone, input.now)
}

/** Resolves the frozen system-prompt client time anchor and any incremental turn update. */
export async function resolvePromptCacheTime(
  scope: PromptCacheTimeScope,
): Promise<ResolvedPromptCacheTime> {
  const { teamId, userId, sessionId, now = new Date(), renew = false } = scope

  if (!teamId || !userId || !ObjectId.isValid(teamId) || !ObjectId.isValid(userId)) {
    return EMPTY_PROMPT_CACHE_TIME
  }
  const [tz, convRead] = await Promise.all([
    readUserTimeZone(teamId, userId),
    loadAuthoritativeConversation(scope, teamId),
  ])

  if (!sessionId) {
    const systemBlock = tz.timeZone
      ? clientTimeBlockForDate(tz.timeZone, localDay(now, tz.timeZone))
      : ''

    return { anchor: null, currentTimeZone: tz.timeZone, systemBlock, turnUpdate: '' }
  }
  if (!convRead.ok) return fallbackOnReadError(teamId, sessionId, tz, renew, now)

  return resolveSessionAnchor({
    teamId,
    sessionId,
    conversation: convRead.conversation,
    tz,
    explicitEpoch: scope.epoch,
    renew,
    now,
  })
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
