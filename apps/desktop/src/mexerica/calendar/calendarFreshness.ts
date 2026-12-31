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
  /** The read its events came from, on this computer's order, kept while a later one fails. */
  read?: { at: number; complete: boolean }
}

export type Reading = { events: GoogleCalendarEvent[]; sources: FreshSource[] }

type Accounts = GoogleCalendarState | null | undefined

/** Two refreshes missed, with a little room for a calendar link's own five-minute copy. */
const OLD_MS = 10.5 * 60_000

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

/** The accounts and links whose events may be shown. */
const active = (accounts: GoogleCalendarState) =>
  new Set(
    expected(accounts)
      .filter((source) => source.state !== 'reconnect')
      .map(freshKey),
  )

export function shownEvents(events: GoogleCalendarEvent[], accounts: Accounts) {
  if (!accounts) return events
  const kept = active(accounts)

  return events.filter((event) => kept.has(eventKey(event)))
}

/** An account failed, or the answer brings one the list does not have yet. */
export function outdatesAccounts(fresh: GoogleCalendarEvents, accounts: Accounts): boolean {
  const listed = accounts && new Set(expected(accounts).map(freshKey))

  return fresh.sources.some(
    (source) =>
      source.status === 'unavailable' ||
      source.reason !== undefined ||
      (listed && !listed.has(freshKey(source))),
  )
}

/** A read this old no longer counts as up to date while the next one is on its way. */
export function aged(sources: readonly FreshSource[], now: number, answeredAt: number) {
  return sources.map((source): FreshSource => {
    const readAt = source.readAt ? Date.parse(source.readAt) : answeredAt

    return source.state === 'complete' && now - readAt > OLD_MS
      ? { ...source, state: 'stale' }
      : source
  })
}

/** What is kept for a window after a new answer to it; `previous` is that same window's. */
export function mergeReading(
  previous: Reading | undefined,
  fresh: GoogleCalendarEvents,
  startedAt?: number,
): Reading {
  const before = new Map(previous?.sources.map((source) => [freshKey(source), source]))
  const carried = new Set<string>()
  const failed = new Set<string>()
  const sources = fresh.sources.map(({ kind, id, name, status, readAt, reason }): FreshSource => {
    const source = { kind, id, name }
    const key = freshKey(source)

    // A reason says nothing was read, even on a source the server calls partial.
    if (status !== 'unavailable' && !reason) {
      const read = startedAt ? { at: startedAt, complete: status === 'complete' } : undefined

      return { ...source, state: status, ...(readAt && { readAt }), ...(read && { read }) }
    }
    failed.add(key)
    if (reason === 'reconnect') return { ...source, state: 'reconnect' }
    const last = before.get(key)

    if (!wasRead(last)) return { ...source, state: 'unread' }
    carried.add(key)

    return {
      ...source,
      state: 'stale',
      ...(last?.readAt && { readAt: last.readAt }),
      ...(last?.read && { read: last.read }),
    }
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
  const kept = active(accounts)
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
  const states = new Map(listed.map((source) => [freshKey(source), source.state]))
  const known = new Set(reading?.sources.map(freshKey))
  const missing: FreshState = waiting && !failed ? 'reading' : 'unread'
  // An answer asked before an account was removed still names it: the list has the last word.
  const read = (reading?.sources ?? []).flatMap((source): FreshSource[] => {
    const state = states.get(freshKey(source))

    if (accounts && !state) return []
    if (state === 'reconnect') return [{ ...source, state, readAt: undefined }]
    if (failed && (source.state === 'complete' || source.state === 'partial'))
      return [{ ...source, state: 'stale' }]

    return [source]
  })
  const added = listed
    .filter((source) => !known.has(freshKey(source)))
    .map((source) => (source.state === 'unread' ? { ...source, state: missing } : source))

  return { events: shownEvents(reading?.events ?? [], accounts), sources: [...read, ...added] }
}
