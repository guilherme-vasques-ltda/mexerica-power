// How current each calendar on the grid is: the new answer, the last good one of the same window
// and team, and the accounts as the server lists them. A calendar that was not read never looks
// free.
import type {
  GoogleCalendarEvent,
  GoogleCalendarEvents,
  GoogleCalendarSource,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar.ts'

export type FreshState = 'complete' | 'partial' | 'stale' | 'unread' | 'reconnect' | 'reading'

export type FreshSource = Pick<GoogleCalendarSource, 'kind' | 'id' | 'name'> & {
  state: FreshState
  readAt?: string
}

export type Reading = { events: GoogleCalendarEvent[]; sources: FreshSource[] }

type Accounts = GoogleCalendarState | null | undefined

export const freshKey = (source: Pick<FreshSource, 'kind' | 'id'>) => `${source.kind}:${source.id}`

const eventKey = (event: GoogleCalendarEvent) =>
  event.source === 'google' ? `google:${event.accountId ?? ''}` : `feed:${event.feedId ?? ''}`

const wasRead = (source: FreshSource | undefined) =>
  source?.state === 'complete' || source?.state === 'partial' || source?.state === 'stale'

/** Every calendar the person has, and whether its account must be connected again. */
function expected(accounts: GoogleCalendarState): FreshSource[] {
  return [
    ...accounts.accounts.map(({ id, label, email, status }) => ({
      kind: 'google' as const,
      id,
      name: label ?? email,
      state: status === 'reconnect' ? ('reconnect' as const) : ('unread' as const),
    })),
    ...(accounts.feeds.available ? accounts.feedList : []).map(({ id, name }) => ({
      kind: 'feed' as const,
      id,
      name,
      state: 'unread' as const,
    })),
  ]
}

/** What is kept for a window after a new answer to it; `previous` is that same window's. */
export function mergeReading(previous: Reading | undefined, fresh: GoogleCalendarEvents): Reading {
  const before = new Map(previous?.sources.map((source) => [freshKey(source), source]))
  const carried = new Set<string>()
  const failed = new Set<string>()
  const sources = fresh.sources.map(({ kind, id, name, status, readAt, reason }): FreshSource => {
    const source = { kind, id, name }
    const key = freshKey(source)

    // A reason says nothing was read, even on a source the server calls partial.
    if (status !== 'unavailable' && !reason)
      return { ...source, state: status, ...(readAt && { readAt }) }
    failed.add(key)
    if (reason === 'reconnect') return { ...source, state: 'reconnect' }
    const last = before.get(key)

    if (!wasRead(last)) return { ...source, state: 'unread' }
    carried.add(key)

    return { ...source, state: 'stale', ...(last?.readAt && { readAt: last.readAt }) }
  })
  const events = [
    ...fresh.events.filter((event) => !failed.has(eventKey(event))),
    ...(previous?.events.filter((event) => carried.has(eventKey(event))) ?? []),
  ].sort((a, b) => a.start.localeCompare(b.start))

  return { events, sources }
}

/**
 * The reading without what belongs to an account or link that is gone or must be connected again;
 * null when there is nothing to remove.
 */
export function pruneReading(reading: Reading, accounts: Accounts): Reading | null {
  if (!accounts) return null
  const kept = new Set(
    expected(accounts)
      .filter((source) => source.state !== 'reconnect')
      .map(freshKey),
  )
  const events = reading.events.filter((event) => kept.has(eventKey(event)))
  const sources = reading.sources.filter((source) => kept.has(freshKey(source)))

  return events.length === reading.events.length && sources.length === reading.sources.length
    ? null
    : { events, sources }
}

/**
 * What the screen shows. `reading` is this window's answer (undefined while there is none),
 * `waiting` that one is on its way, and `failed` that the whole last read got no answer.
 */
export function viewReading(
  reading: Reading | undefined,
  accounts: Accounts,
  { waiting, failed }: { waiting: boolean; failed: boolean },
): Reading {
  const listed = accounts ? expected(accounts) : []
  const gone = new Set(listed.filter(({ state }) => state === 'reconnect').map(freshKey))
  const known = new Map(reading?.sources.map((source) => [freshKey(source), source]))
  const missing: FreshState = waiting && !failed ? 'reading' : 'unread'
  const read = (reading?.sources ?? []).map((source): FreshSource => {
    if (gone.has(freshKey(source))) return { ...source, state: 'reconnect', readAt: undefined }
    if (failed && (source.state === 'complete' || source.state === 'partial'))
      return { ...source, state: 'stale' }

    return source
  })
  const added = listed
    .filter((source) => !known.has(freshKey(source)))
    .map((source) => (source.state === 'unread' ? { ...source, state: missing } : source))

  return {
    events: (reading?.events ?? []).filter((event) => !gone.has(eventKey(event))),
    sources: [...read, ...added],
  }
}
