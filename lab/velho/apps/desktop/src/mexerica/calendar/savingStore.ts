// The changes to Google events of this session, kept in memory for each team and person, so they
// outlive the dialog and the screen. A change is written once: without an answer, the calendar is
// read, never written again.
import { lookFor } from './savingLook.ts'
import { laterReading } from './savingObserve.ts'
import { inputOver, judge, nextMoment, sameEvent, saveKey } from './savingState.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
} from '../../../shared/mexerica/google-calendar.ts'
import type { SaveDeps, SaveScope } from './savingDeps.ts'
import type { CalendarReading, SaveEntry } from './savingState.ts'

export type { SaveDeps, SaveFailure, SaveScope } from './savingDeps.ts'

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
  function lose(scope: SaveScope, key: string, op: number) {
    if (entries(scope).get(key)?.op !== op) return
    put(scope, key, null)
    deps.gone()
    deps.settled(scope.teamId)
  }

  async function check(scope: SaveScope, key: string, op: number, attempt: number, missed = false) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return
    const found = await look(scope.teamId, entry)

    if (entries(scope).get(key)?.op !== op) return
    const last = attempt === AGAIN_AFTER_MS.length

    // The write may still be moving the event: it is gone only when two reads in a row say so.
    if (found === null && last && missed) return lose(scope, key, op)
    const verdict = judge(entry, found ?? undefined)

    if (verdict === 'saved') finish(scope, key, op, found!)
    else if (verdict === 'changed') leave(scope, key, op, 'changed', found!)
    else if (!last) {
      if (found) move(scope, key, op, { server: found })
      const next = () => void check(scope, key, op, attempt + 1, found === null)

      timers.set(op, deps.later(next, AGAIN_AFTER_MS[attempt]))
    } else leave(scope, key, op, 'unconfirmed', found ?? undefined)
    if (verdict === 'saved' || verdict === 'changed') deps.settled(scope.teamId)
  }

  /**
   * A refusal for a newer version wrote nothing. When what the person saw did not change (a guest
   * answered, say), the change is written once over the version the server sent with the refusal;
   * a new description never is, as it could replace someone else's. Without that event, the
   * calendar is read only to show it.
   */
  async function conflict(
    scope: SaveScope,
    key: string,
    op: number,
    again: boolean,
    current?: GoogleCalendarEvent,
  ) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return
    if (!current) {
      const found = await look(scope.teamId, entry)

      if (entries(scope).get(key)?.op !== op) return
      if (found === null) return lose(scope, key, op)

      return leave(scope, key, op, 'changed', found)
    }
    const { original, input } = entry
    const newWords = input.description !== undefined

    // Already as asked, as when an earlier write of it arrived late.
    if (!newWords && judge(entry, current) === 'saved') finish(scope, key, op, current)
    else if (again && !newWords && current.version && sameEvent(current, original)) {
      if (move(scope, key, op, { original: current })) await write(scope, key, op, false)
    } else leave(scope, key, op, 'changed', current)
  }

  async function write(scope: SaveScope, key: string, op: number, mayRebase: boolean) {
    const entry = entries(scope).get(key)

    if (entry?.op !== op) return
    const { original, input } = entry
    const ref: GoogleCalendarEventRef = {
      accountId: original.accountId ?? '',
      calendarId: original.calendarId ?? '',
      eventId: original.id,
      ...(original.version && { version: original.version }),
    }

    try {
      finish(scope, key, op, await deps.write(scope.teamId, ref, input))
    } catch (error) {
      if (entries(scope).get(key)?.op !== op) return
      const { code, refused, event } = deps.failure(error)

      if (code === 'google_calendar_event_not_found') lose(scope, key, op)
      else if (code === 'google_calendar_event_changed')
        await conflict(scope, key, op, mayRebase, event)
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
      let found = await look(scope.teamId, before)

      // The write had no answer and may still be moving the event: read again before giving up.
      if (found === null && before.phase === 'unconfirmed') found = await look(scope.teamId, before)
      if (entries(scope).get(key)?.op !== op) return
      if (found === null) return lose(scope, key, op)
      if (!found) {
        if (move(scope, key, op, { phase: before.phase })) deps.unread()

        return
      }
      const { original, input } = before
      // A description is only taken as written when the write may have arrived.
      const arrived =
        judge(before, found) === 'saved' &&
        (input.description === undefined || before.phase === 'unconfirmed')
      // What the card showed as changed elsewhere, with the version that came with it: the list
      // may lag behind or name versions another way.
      const card = before.phase === 'changed' ? before.server : undefined
      const seen = sameEvent(found, original) || (card && sameEvent(found, card))

      if (arrived) {
        finish(scope, key, op, found)
        deps.settled(scope.teamId)
      } else if (seen) {
        const current = card ?? found
        const over = { original: current, input: inputOver(original, input, current) }

        if (move(scope, key, op, over)) await write(scope, key, op, true)
      } else leave(scope, key, op, 'changed', found)
    },
    /** The event was deleted here: nothing of its change is left to show. */
    forget(scope: SaveScope, key: string) {
      put(scope, key, null)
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
     * A whole read of `window` without the event takes a change left for the person off the grid.
     */
    observe(scope: SaveScope, reading: CalendarReading, window?: { from: string; to: string }) {
      for (const [key, entry] of entries(scope)) {
        if (busy(entry)) continue
        const says = laterReading(entry, reading, window)

        if (says?.kind === 'gone') lose(scope, key, entry.op)
        else if (says?.kind === 'saved') finish(scope, key, entry.op, says.event)
        else if (says?.kind === 'changed') leave(scope, key, entry.op, 'changed', says.event)
        else if (says?.kind === 'seen') move(scope, key, entry.op, says.change)
      }
    },
    /** Drops the changes of accounts that are gone or must be connected again. */
    keepAccounts(scope: SaveScope, accountIds: ReadonlySet<string>) {
      for (const [key, entry] of entries(scope))
        if (!accountIds.has(entry.original.accountId ?? '')) put(scope, key, null)
    },
  }
}
