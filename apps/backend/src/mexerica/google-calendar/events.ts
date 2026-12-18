// What the app and the Bots read from a person's Google calendars, through one service.
import {
  account,
  accountsOf,
  allowBot,
  calendarsOfAccount,
  checkWindow,
  eventView,
  MAX_CALENDARS,
  MAX_EVENTS,
} from './events-model'
import { listEvents } from './google'

import type {
  CalendarActor,
  CalendarDeps,
  CalendarEventView,
  CalendarView,
  Owner,
} from './events-model'

export async function calendarsFor(
  owner: Owner,
  accountId: string,
  deps: CalendarDeps = {},
): Promise<CalendarView[]> {
  return (await calendarsOfAccount(await account(owner, accountId), deps)).calendars
}

export type SourceStatus = {
  kind: 'google'
  id: string
  name: string
  status: 'complete' | 'partial' | 'unavailable'
}

/**
 * The person's events in a window from every Google account they connected. A Bot sees only the
 * calendars the person did not hide from Bots, and only accounts its permissions let it read. A
 * source that fails is reported, never silently left out.
 */
export async function eventsFor(
  owner: Owner,
  window: { from: string; to: string },
  actor: CalendarActor,
  deps: CalendarDeps = {},
): Promise<{ events: CalendarEventView[]; sources: SourceStatus[] }> {
  const range = checkWindow(window.from, window.to)
  const events: CalendarEventView[] = []
  const sources: SourceStatus[] = []

  for (const connection of await accountsOf(owner)) {
    const name = connection.label ?? connection.email

    try {
      await allowBot(owner, actor, connection, ['read'])
    } catch {
      continue
    }
    try {
      const { token, calendars } = await calendarsOfAccount(connection, deps)
      const visible = calendars
        .filter((calendar) => actor.kind === 'person' || !calendar.hidden)
        .slice(0, MAX_CALENDARS)
      let partial = calendars.length > visible.length && actor.kind === 'person'

      for (const calendar of visible) {
        try {
          const page = await listEvents(
            token,
            calendar.id,
            { ...range, limit: MAX_EVENTS - events.length },
            deps.fetch,
          )

          partial ||= page.truncated
          events.push(...page.items.map((event) => eventView(event, connection, calendar)))
        } catch {
          partial = true
        }
        if (events.length >= MAX_EVENTS) {
          partial = true
          break
        }
      }
      sources.push({
        kind: 'google',
        id: connection._id.toHexString(),
        name,
        status: partial ? 'partial' : 'complete',
      })
    } catch {
      sources.push({
        kind: 'google',
        id: connection._id.toHexString(),
        name,
        status: 'unavailable',
      })
    }
  }
  events.sort((a, b) => a.start.localeCompare(b.start))

  return { events, sources }
}

/** The person's accounts and the calendars a Bot may use in them, for the Bot to choose from. */
export async function sourcesFor(owner: Owner, actor: CalendarActor, deps: CalendarDeps = {}) {
  const out: {
    accountId: string
    name: string
    status: 'ok' | 'unavailable'
    calendars: Omit<CalendarView, 'hidden' | 'color'>[]
  }[] = []

  for (const connection of await accountsOf(owner)) {
    try {
      await allowBot(owner, actor, connection, ['read'])
    } catch {
      continue
    }
    const name = connection.label ? `${connection.label} (${connection.email})` : connection.email

    try {
      const { calendars } = await calendarsOfAccount(connection, deps)

      out.push({
        accountId: connection._id.toHexString(),
        name,
        status: 'ok',
        calendars: calendars
          .filter((calendar) => actor.kind === 'person' || !calendar.hidden)
          .map(({ id, name: calendarName, primary, accessRole }) => ({
            id,
            name: calendarName,
            primary,
            accessRole,
          })),
      })
    } catch {
      out.push({
        accountId: connection._id.toHexString(),
        name,
        status: 'unavailable',
        calendars: [],
      })
    }
  }

  return out
}
