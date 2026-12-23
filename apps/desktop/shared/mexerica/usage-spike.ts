// A day far above the person's own normal use (MEP-1775). The server decides and says it once a
// day; an old server does not announce it and the app shows nothing.

export type UsageSpikeNotice = {
  /** `cost` is an estimate at list prices, never a charge; `tokens` when a price was missing. */
  unit: 'cost' | 'tokens'
  multiple: number
  average: number
  today: number
  day: string
  /** An app already told the person. */
  shown: boolean
  /** The one that weighed most, when this person may see its name. */
  conversation: { sessionId: string; title: string } | null
}

export type UsageSpike = { enabled: boolean; notice: UsageSpikeNotice | null }

export type UsageSpikeWindowApi = {
  /** Null on a server without it. */
  mexericaReadUsageSpike(teamId: string, timeZone: string): Promise<UsageSpike | null>
  mexericaSaveUsageSpike(teamId: string, enabled: boolean): Promise<boolean>
  /** True for the one app that gets to show the day's notice. */
  mexericaClaimUsageSpike(teamId: string, day: string): Promise<boolean>
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const amount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

function parseNotice(value: unknown): UsageSpikeNotice | null {
  const notice = record(value)

  if (
    !notice ||
    (notice.unit !== 'cost' && notice.unit !== 'tokens') ||
    !amount(notice.multiple) ||
    !amount(notice.average) ||
    !amount(notice.today) ||
    typeof notice.day !== 'string' ||
    typeof notice.shown !== 'boolean'
  )
    return null
  const conversation = record(notice.conversation)

  return {
    unit: notice.unit,
    multiple: notice.multiple,
    average: notice.average,
    today: notice.today,
    day: notice.day,
    shown: notice.shown,
    conversation:
      typeof conversation?.sessionId === 'string' && typeof conversation.title === 'string'
        ? { sessionId: conversation.sessionId, title: conversation.title }
        : null,
  }
}

/** A notice this app cannot read is left out; the switch still works. */
export function parseUsageSpike(value: unknown): UsageSpike | null {
  const spike = record(value)

  return typeof spike?.enabled === 'boolean'
    ? { enabled: spike.enabled, notice: parseNotice(spike.notice) }
    : null
}

export const usageSpikePath = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/usage-spike`

export async function fetchUsageSpike(
  teamId: string,
  timeZone: string,
  read: (path: string) => Promise<unknown>,
): Promise<UsageSpike | null> {
  if (record(await read('/agent/bots/capabilities'))?.usageSpike !== 1) return null

  return parseUsageSpike(
    await read(`${usageSpikePath(teamId)}?timeZone=${encodeURIComponent(timeZone)}`),
  )
}
