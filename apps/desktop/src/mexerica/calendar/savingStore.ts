// The changes to Google events of this session, kept in memory for each team and person, so they
// outlive the dialog and the screen. A change is written once: without an answer, the calendar is
// read, never written again.
import { lookFor } from './savingLook.ts'
import { inputOver, judge, nextMoment, sameEvent, saveKey, sourceRead } from './savingState.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarEvents,
} from '../../../shared/mexerica/google-calendar.ts'
import type { CalendarReading, SaveEntry } from './savingState.ts'

export type SaveFailure = { code?: string; refused: boolean }

export type SaveDeps = {
  write: (
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ) => Promise<GoogleCalendarEvent>
  read: (teamId: string, from: string, to: string) => Promise<GoogleCalendarEvents>
  failure: (error: unknown) => SaveFailure
  /** Runs `work` after `ms` and returns how to call it off. */
  later: (work: () => void, ms: number) => () => void
  saved: () => void
  refused: (error: unknown) => void
  unread: () => void
  /** The event is no longer where it could be saved: deleted or moved to another day. */
  gone: () => void
  /** A change left as changed elsewhere or not confirmed, maybe out of sight. */
  attention: (phase: 'changed' | 'unconfirmed', event: GoogleCalendarEvent) => void
  /** The write is over, whatever came of it: the calendar is worth reading again. */
  settled: (teamId: string) => void
}

export type SaveScope = { teamId: string; userId: string }

/** After the first reading, two more while the event still shows as it was: at 15 s and 45 s. */
const AGAIN_AFTER_MS = [15_000, 30_000]

const NONE: ReadonlyMap<string, SaveEntry> = new Map()

const scopeKey = ({ teamId, userId }: SaveScope) => `${teamId}\n${userId}`

export function createSaveStore(deps: SaveDeps) {
  const scopes = new Map<string, ReadonlyMap<string, SaveEntry>>()
  const timers = new Map<number, () => void>()
  const listeners = new Set<() => void>()
  const warned = new Set<number>()
  let operations = 0

  const entries = (scope: SaveScope) => scopes.get(scopeKey(scope)) ?? NONE

  function put(scope: SaveScope, key: string, entry: SaveEntry | null) {
    const next = new Map(entries(scope))
    const before = next.get(key)

    if (before && before.op !== entry?.op) {
      timers.get(before.op)?.()
      timers.delete(before.op)
    }
    if (entry) next.set(key, entry)
    else next.delete(key)
    scopes.set(scopeKey(scope), next)
    for (const listener of listeners) listener()
  }

  /** Moves a change on, unless a newer one or a discard took its place. */
  function move(scope: SaveScope, key: string, op: number, change: Partial<SaveEntry>) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return false
    put(scope, key, { ...entry, since: nextMoment(), ...change })

    return true
  }

  function finish(scope: SaveScope, key: string, op: number, server: GoogleCalendarEvent) {
    if (move(scope, key, op, { phase: 'saved', server })) deps.saved()
  }

  const look = (teamId: string, entry: SaveEntry) =>
    lookFor((from, to) => deps.read(teamId, from, to), entry)

  /** Leaves a change for the person to decide, telling them once for each operation. */
  function leave(
    scope: SaveScope,
    key: string,
    op: number,
    phase: 'changed' | 'unconfirmed',
    server?: GoogleCalendarEvent,
  ) {
    if (!move(scope, key, op, { phase, ...(server && { server }) })) return
    if (warned.has(op)) return
    warned.add(op)
    deps.attention(phase, entries(scope).get(key)!.original)
  }

  /** The grid follows the reading again: there is no event left to show a change on. */
  function forget(scope: SaveScope, key: string, op: number) {
    if (entries(scope).get(key)?.op !== op) return
    put(scope, key, null)
    deps.gone()
    deps.settled(scope.teamId)
  }

  async function check(scope: SaveScope, key: string, op: number, attempt: number) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return
    const found = await look(scope.teamId, entry)

    if (entries(scope).get(key)?.op !== op) return
    if (found === null) return forget(scope, key, op)
    const verdict = judge(entry, found)

    if (verdict === 'saved') finish(scope, key, op, found!)
    else if (verdict === 'changed') leave(scope, key, op, 'changed', found)
    else if (attempt < AGAIN_AFTER_MS.length) {
      if (found) move(scope, key, op, { server: found })
      timers.set(
        op,
        deps.later(() => void check(scope, key, op, attempt + 1), AGAIN_AFTER_MS[attempt]),
      )
    } else leave(scope, key, op, 'unconfirmed', found)
    if (verdict === 'saved' || verdict === 'changed') deps.settled(scope.teamId)
  }

  /**
   * A refusal for a newer version wrote nothing. When what the person saw did not change (a guest
   * answered, say), the change is written once over the new version; a new description never is,
   * as it could replace someone else's. The same version in the reading means nobody changed it and
   * the list names versions differently: written once without one.
   */
  async function rebase(scope: SaveScope, key: string, op: number, again: boolean) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return
    const found = await look(scope.teamId, entry)

    if (entries(scope).get(key)?.op !== op) return
    if (found === null) return forget(scope, key, op)
    const { original, input } = entry
    const same = found?.version !== undefined && found.version === original.version
    const newWords = input.description !== undefined

    // Already as asked, as when an earlier write of it arrived late.
    if (!newWords && judge(entry, found) === 'saved') finish(scope, key, op, found!)
    else if (again && found?.version && sameEvent(found, original) && (same || !newWords)) {
      if (move(scope, key, op, { original: found })) await write(scope, key, op, false, same)
    } else leave(scope, key, op, 'changed', found)
  }

  async function write(
    scope: SaveScope,
    key: string,
    op: number,
    mayRebase: boolean,
    unversioned = false,
  ) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return
    const { original, input } = entry
    const ref: GoogleCalendarEventRef = {
      accountId: original.accountId ?? '',
      calendarId: original.calendarId ?? '',
      eventId: original.id,
      ...(original.version && !unversioned && { version: original.version }),
    }

    try {
      finish(scope, key, op, await deps.write(scope.teamId, ref, input))
    } catch (error) {
      if (entries(scope).get(key)?.op !== op) return
      const { code, refused } = deps.failure(error)

      if (code === 'google_calendar_event_not_found') forget(scope, key, op)
      else if (code === 'google_calendar_event_changed') await rebase(scope, key, op, mayRebase)
      else if (refused) {
        if (move(scope, key, op, { phase: 'refused' })) deps.refused(error)
      } else if (move(scope, key, op, { phase: 'checking' })) await check(scope, key, op, 0)
    } finally {
      deps.settled(scope.teamId)
    }
  }

  function begin(
    scope: SaveScope,
    original: GoogleCalendarEvent,
    input: GoogleCalendarEventInput,
    server?: GoogleCalendarEvent,
  ) {
    const key = saveKey(original)
    const op = ++operations

    put(scope, key, { op, phase: 'saving', original, input, server, since: nextMoment() })

    return { key, op }
  }

  const busy = (entry: SaveEntry | undefined) =>
    entry?.phase === 'saving' || entry?.phase === 'checking'

  return {
    entries,
    subscribe: (listener: () => void) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    /** A new change to an event the person may edit. */
    async save(scope: SaveScope, event: GoogleCalendarEvent, input: GoogleCalendarEventInput) {
      if (event.source !== 'google' || !event.canEdit) return
      if (busy(entries(scope).get(saveKey(event)))) return
      const { key, op } = begin(scope, event, input)

      await write(scope, key, op, true)
    },
    /** "Try again": the calendar is read first, and written only over what the person saw. */
    async retry(scope: SaveScope, key: string) {
      const before = entries(scope).get(key)

      if (!before || busy(before)) return
      const { op } = begin(scope, before.original, before.input, before.server)
      const found = await look(scope.teamId, before)

      if (entries(scope).get(key)?.op !== op) return
      if (found === null) return forget(scope, key, op)
      if (!found) {
        if (move(scope, key, op, { phase: before.phase })) deps.unread()

        return
      }
      const { original, input } = before
      // A description is only taken as written when the write may have arrived.
      const arrived =
        judge(before, found) === 'saved' &&
        (input.description === undefined || before.phase === 'unconfirmed')
      const seen =
        sameEvent(found, original) ||
        (before.phase === 'changed' && before.server && sameEvent(found, before.server))

      if (arrived) {
        finish(scope, key, op, found)
        deps.settled(scope.teamId)
      } else if (seen) {
        const over = { original: found, input: inputOver(original, input, found) }

        if (move(scope, key, op, over)) await write(scope, key, op, true)
      } else leave(scope, key, op, 'changed', found)
    },
    /**
     * Forgets a change; whatever is still on its way is ignored. What was seen on Google since
     * holds until a later reading.
     */
    discard(scope: SaveScope, key: string) {
      const entry = entries(scope).get(key)

      if (!entry) return
      put(scope, key, entry.server ? { ...entry, op: ++operations, phase: 'saved' } : null)
    },
    /**
     * A later read of the calendar is what Google has now: it is kept, so another window that
     * fails does not bring an older time back, and it may settle what was left without an answer.
     */
    observe(scope: SaveScope, reading: CalendarReading) {
      for (const [key, entry] of entries(scope)) {
        const read = sourceRead(reading, entry.original.accountId)
        const found = reading.events.find((event) => saveKey(event) === key)

        if (busy(entry) || !found || !read || read.at <= entry.since) continue
        const verdict = entry.phase === 'unconfirmed' ? judge(entry, found) : null

        if (verdict === 'saved') finish(scope, key, entry.op, found)
        else if (verdict === 'changed') leave(scope, key, entry.op, 'changed', found)
        else move(scope, key, entry.op, { server: found, since: read.at })
      }
    },
    /** Drops the changes of accounts that are gone or must be connected again. */
    keepAccounts(scope: SaveScope, accountIds: ReadonlySet<string>) {
      for (const [key, entry] of entries(scope))
        if (!accountIds.has(entry.original.accountId ?? '')) put(scope, key, null)
    },
  }
}
