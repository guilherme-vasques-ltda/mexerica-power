// Pure rules for prompt-cache time anchoring: epoch computation, session matching, and
// incremental turn-level date/timezone updates. Zero I/O.
import { localDay, validTimeZone } from '@/mexerica/berga/brief-policy'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type PromptCacheTimeAnchor = {
  epoch: string
  userId: string
  openabSessionId?: string
  timeZone: string
  date: string
}

export type PromptCacheTimeConversation = Pick<
  AgentConversation,
  'sessionHomeEpoch' | 'compactionMessageCount' | 'claudeCodePreview'
> & {
  mexericaPromptCacheTime?: PromptCacheTimeAnchor
  mexericaPromptCacheEpoch?: number
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u

function isValidAnchor(value: unknown): value is PromptCacheTimeAnchor {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<PromptCacheTimeAnchor>

  return (
    typeof candidate.epoch === 'string' &&
    candidate.epoch.length > 0 &&
    typeof candidate.userId === 'string' &&
    candidate.userId.length > 0 &&
    typeof candidate.timeZone === 'string' &&
    validTimeZone(candidate.timeZone) &&
    typeof candidate.date === 'string' &&
    DATE_PATTERN.test(candidate.date)
  )
}

/** Builds the stable epoch identifier for one conversation generation / compaction epoch. */
export function promptCacheTimeEpoch(
  conversation: PromptCacheTimeConversation | null | undefined,
  explicitEpoch?: string | number,
): string {
  const home = conversation?.sessionHomeEpoch ?? 0
  const compaction = conversation?.compactionMessageCount ?? 0
  const manual = conversation?.mexericaPromptCacheEpoch ?? 0
  const base = `${String(home)}:${String(compaction)}:${String(manual)}`

  return explicitEpoch !== undefined ? `${base}:${String(explicitEpoch)}` : base
}

/** Whether a stored anchor still belongs to this session epoch, actor, and runtime session. */
export function anchorMatchesSession(
  anchor: PromptCacheTimeAnchor | null | undefined,
  params: { epoch: string; userId: string; openabSessionId?: string },
): boolean {
  if (!isValidAnchor(anchor)) return false
  if (anchor.epoch !== params.epoch || anchor.userId !== params.userId) return false

  // Turn 1 anchors before OpenAB issues an id; turn 2 binds it without mutating the prefix.
  return !anchor.openabSessionId || anchor.openabSessionId === params.openabSessionId
}

function describeTimeChange(
  anchor: Pick<PromptCacheTimeAnchor, 'timeZone' | 'date'>,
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

/** Renders the incremental turn-level date update ONLY when local date or timezone changed. */
export function clientTimeUpdateBlock(
  anchor: Pick<PromptCacheTimeAnchor, 'timeZone' | 'date'> | null | undefined,
  currentTimeZone: string | null | undefined,
  now = new Date(),
): string {
  if (!anchor || !validTimeZone(anchor.timeZone)) return ''
  const trimmed = typeof currentTimeZone === 'string' ? currentTimeZone.trim() : ''
  const effectiveZone = trimmed && validTimeZone(trimmed) ? trimmed : anchor.timeZone
  const currentDate = localDay(now, effectiveZone)

  if (currentDate === anchor.date && effectiveZone === anchor.timeZone) return ''
  const changed = describeTimeChange(anchor, effectiveZone, currentDate)

  return [
    '<mexerica_client_time_update>',
    `<timezone>${effectiveZone}</timezone>`,
    `<current_date>${currentDate}</current_date>`,
    `${changed} Use ${currentDate} in ${effectiveZone} as the current local date and timezone from this turn onward, superseding <mexerica_client_time> in the system prompt.`,
    '</mexerica_client_time_update>',
  ].join('\n')
}
