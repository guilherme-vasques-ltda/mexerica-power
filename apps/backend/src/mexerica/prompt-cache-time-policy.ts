// Pure rules for prompt-cache time anchoring: epoch computation, session matching,
// conditional write guards, and incremental turn-level date/timezone updates. Zero I/O.
import { localDay, validTimeZone } from '@/mexerica/berga/brief-policy'
import { clientTimeBlockForDate } from '@/mexerica/language-prompt'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UpdateFilter } from 'mongodb'

export type PromptCacheTimeAnchor = {
  epoch: string
  openabSessionId?: string
  /** Frozen IANA timezone in `<mexerica_client_time>`, or `null` when opened with none. */
  timeZone: string | null
  /** Frozen local calendar date (`YYYY-MM-DD`), or `null` when `timeZone` is `null`. */
  date: string | null
}

export type PromptCacheTimeConversation = Pick<
  AgentConversation,
  'sessionHomeEpoch' | 'compactionMessageCount' | 'claudeCodePreview'
> & {
  mexericaPromptCacheTime?: PromptCacheTimeAnchor
  mexericaPromptCacheEpoch?: number
}

export type SessionAnchorMatch = { epoch: string; openabSessionId?: string }

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u

export function isValidAnchor(value: unknown): value is PromptCacheTimeAnchor {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<PromptCacheTimeAnchor>

  if (typeof candidate.epoch !== 'string' || candidate.epoch.length === 0) return false
  if (candidate.timeZone === null && candidate.date === null) return true

  return (
    typeof candidate.timeZone === 'string' &&
    validTimeZone(candidate.timeZone) &&
    typeof candidate.date === 'string' &&
    DATE_PATTERN.test(candidate.date)
  )
}

/** Returns the non-negative manual prompt-cache generation for a conversation (0 when absent). */
export function promptCacheManualEpoch(
  conversation?:
    Pick<PromptCacheTimeConversation, 'mexericaPromptCacheEpoch'> | AgentConversation | null,
): number {
  const value = (
    conversation as Pick<PromptCacheTimeConversation, 'mexericaPromptCacheEpoch'> | null | undefined
  )?.mexericaPromptCacheEpoch

  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

/** Builds a Mongo filter matching one observed manual prompt-cache generation. */
export function promptCacheEpochFilter(expectedEpoch: number): Record<string, unknown> {
  return expectedEpoch === 0
    ? {
        $or: [{ mexericaPromptCacheEpoch: { $exists: false } }, { mexericaPromptCacheEpoch: 0 }],
      }
    : { mexericaPromptCacheEpoch: expectedEpoch }
}

/** Builds the stable epoch identifier for one conversation generation / compaction epoch. */
export function promptCacheTimeEpoch(
  conversation: PromptCacheTimeConversation | null | undefined,
  explicitEpoch?: string | number,
): string {
  const home = conversation?.sessionHomeEpoch ?? 0
  const compaction = conversation?.compactionMessageCount ?? 0
  const manual = promptCacheManualEpoch(conversation)
  const base = `${String(home)}:${String(compaction)}:${String(manual)}`

  return explicitEpoch !== undefined ? `${base}:${String(explicitEpoch)}` : base
}

/**
 * Whether a stored anchor still belongs to this session epoch and runtime session.
 * Intentionally independent of `userId` so shared conversations and owner-scoped
 * config restores keep the exact same frozen system-prompt prefix.
 */
export function anchorMatchesSession(
  anchor: PromptCacheTimeAnchor | null | undefined,
  params: SessionAnchorMatch,
): boolean {
  if (!isValidAnchor(anchor)) return false
  if (anchor.epoch !== params.epoch) return false

  // Turn 1 anchors before OpenAB issues an id; turn 2 binds it without mutating the prefix.
  return !anchor.openabSessionId || anchor.openabSessionId === params.openabSessionId
}

function bindOpenabSession(anchor: PromptCacheTimeAnchor, openabSessionId?: string) {
  return !anchor.openabSessionId && openabSessionId
    ? { anchor: { ...anchor, openabSessionId }, bound: true }
    : { anchor, bound: false }
}

/** Selects a reusable anchor from DB or memory cache, binding `openabSessionId` if needed. */
export function selectReusableAnchor(args: {
  conversation: PromptCacheTimeConversation | null
  cached: PromptCacheTimeAnchor | undefined
  match: SessionAnchorMatch
  renew: boolean
}): { anchor: PromptCacheTimeAnchor; needsPersist: boolean } | null {
  if (args.renew) return null
  const stored = args.conversation?.mexericaPromptCacheTime

  if (stored && anchorMatchesSession(stored, args.match)) {
    const { anchor, bound } = bindOpenabSession(stored, args.match.openabSessionId)

    return { anchor, needsPersist: bound }
  }
  // Never revive a stale in-memory copy after DB already held an invalidated anchor.
  if (stored !== undefined) return null
  if (!args.cached || !anchorMatchesSession(args.cached, args.match)) return null
  const { anchor } = bindOpenabSession(args.cached, args.match.openabSessionId)

  return { anchor, needsPersist: Boolean(args.conversation) }
}

/** Builds a fresh anchor for the current epoch, persisting `null` when timezone is absent. */
export function buildFreshAnchor(
  match: SessionAnchorMatch,
  timeZone: string | null,
  now: Date,
): PromptCacheTimeAnchor {
  return {
    epoch: match.epoch,
    ...(match.openabSessionId ? { openabSessionId: match.openabSessionId } : {}),
    timeZone,
    date: timeZone ? localDay(now, timeZone) : null,
  }
}

/** Renders the frozen `<mexerica_client_time>` prefix block for an anchor (empty when absent). */
export function renderAnchorSystemBlock(anchor: PromptCacheTimeAnchor | null | undefined): string {
  if (!anchor?.timeZone || !anchor.date) return ''

  return clientTimeBlockForDate(anchor.timeZone, anchor.date)
}

function describeTimeChange(
  anchor: { timeZone: string; date: string },
  effectiveZone: string,
  currentDate: string,
): string {
  if (effectiveZone !== anchor.timeZone && currentDate !== anchor.date) {
    return `The user's local timezone and calendar date changed since this session opened (was ${anchor.date} in ${anchor.timeZone}).`
  }
  if (effectiveZone !== anchor.timeZone) {
    return `The user's local timezone changed since this session opened (was ${anchor.timeZone}).`
  }

  return `The user's local calendar date changed since this session opened (was ${anchor.date}).`
}

function absentAnchorUpdateBlock(currentZone: string, now: Date): string {
  const currentDate = localDay(now, currentZone)

  return [
    '<mexerica_client_time_update>',
    `<timezone>${currentZone}</timezone>`,
    `<current_date>${currentDate}</current_date>`,
    `The user's local timezone is now configured (${currentZone}) after this session opened without one. Use ${currentDate} in ${currentZone} as the current local date and timezone from this turn onward instead of the execution host's timezone and current date.`,
    '</mexerica_client_time_update>',
  ].join('\n')
}

/** Renders the incremental turn-level date update ONLY when local date or timezone changed. */
export function clientTimeUpdateBlock(
  anchor: Pick<PromptCacheTimeAnchor, 'timeZone' | 'date'> | null | undefined,
  currentTimeZone: string | null | undefined,
  now = new Date(),
): string {
  if (!anchor) return ''
  const trimmed = typeof currentTimeZone === 'string' ? currentTimeZone.trim() : ''
  const validCurrent = trimmed && validTimeZone(trimmed) ? trimmed : null

  if (anchor.timeZone === null || anchor.date === null) {
    return validCurrent ? absentAnchorUpdateBlock(validCurrent, now) : ''
  }
  if (!validTimeZone(anchor.timeZone)) return ''
  const effectiveZone = validCurrent ?? anchor.timeZone
  const currentDate = localDay(now, effectiveZone)

  if (currentDate === anchor.date && effectiveZone === anchor.timeZone) return ''
  const changed = describeTimeChange(
    { timeZone: anchor.timeZone, date: anchor.date },
    effectiveZone,
    currentDate,
  )

  return [
    '<mexerica_client_time_update>',
    `<timezone>${effectiveZone}</timezone>`,
    `<current_date>${currentDate}</current_date>`,
    `${changed} Use ${currentDate} in ${effectiveZone} as the current local date and timezone from this turn onward, superseding <mexerica_client_time> in the system prompt.`,
    '</mexerica_client_time_update>',
  ].join('\n')
}

function addPreviousAnchorGuard(
  filter: Record<string, unknown>,
  previous: PromptCacheTimeAnchor | undefined,
): void {
  if (previous === undefined) {
    filter.mexericaPromptCacheTime = { $exists: false }

    return
  }
  if (!isValidAnchor(previous)) {
    filter.mexericaPromptCacheTime = previous

    return
  }
  filter['mexericaPromptCacheTime.epoch'] = previous.epoch
  filter['mexericaPromptCacheTime.timeZone'] = previous.timeZone
  filter['mexericaPromptCacheTime.date'] = previous.date
  filter['mexericaPromptCacheTime.openabSessionId'] = previous.openabSessionId ?? { $exists: false }
}

/** Conditional filter guarding an atomic anchor write against races and stale snapshots. */
export function buildWriteGuardFilter(args: {
  sessionId: string
  teamId: string
  conversation: PromptCacheTimeConversation | null
  openabSessionId?: string
}): Record<string, unknown> {
  const { sessionId, teamId, conversation, openabSessionId } = args
  const filter: Record<string, unknown> = {
    sessionId,
    teamId,
    sessionHomeEpoch: conversation?.sessionHomeEpoch ?? { $exists: false },
    compactionMessageCount: conversation?.compactionMessageCount ?? { $exists: false },
    mexericaPromptCacheEpoch: conversation?.mexericaPromptCacheEpoch ?? { $exists: false },
  }

  if (openabSessionId) {
    filter['claudeCodePreview.openabSessionId'] = openabSessionId
  } else if (conversation?.claudeCodePreview?.forceNew) {
    filter['claudeCodePreview.forceNew'] = true
  } else {
    filter['claudeCodePreview.openabSessionId'] = { $exists: false }
  }
  addPreviousAnchorGuard(filter, conversation?.mexericaPromptCacheTime)

  return filter
}

/** Folds an atomic prompt-cache time anchor reset into a conversation UpdateFilter. */
export function withPromptCacheTimeReset(
  update: UpdateFilter<AgentConversation>,
): UpdateFilter<AgentConversation> {
  return {
    ...update,
    $unset: {
      ...(update.$unset as Record<string, unknown> | undefined),
      mexericaPromptCacheTime: '',
    },
    $inc: {
      ...(update.$inc as Record<string, number> | undefined),
      mexericaPromptCacheEpoch: 1,
    },
  }
}
