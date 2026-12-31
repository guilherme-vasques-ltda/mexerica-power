// What the app and the Bots read from a person's calendars (Google and by link), through one
// service.
import { agentAccessTokenFor, agentCalendarEnabled } from './agent-auth'
import * as agentMcp from './agent-mcp'
import { googleCalendarAvailable } from './availability'
import {
  account,
  accountsOf,
  allowBot,
  allowSource,
  calendarsOfAccount,
  checkWindow,
  eventView,
  googleFailure,
  guarded,
  MAX_CALENDARS,
  MAX_EVENTS,
  refused,
} from './events-model'
import { readFailure, withoutReading } from './freshness'
import { feedEvents, feedsAvailable, listFeeds } from './feeds/feeds'
import { listEvents } from './google'
import { notFound } from './tokens'

import type { AgentCalendarConfirmation } from './agent-mcp-elicitation'
import type {
  CalendarActor,
  CalendarDeps,
  CalendarEventView,
  CalendarView,
  Owner,
} from './events-model'
import type { FeedEventView, FeedSource } from './feeds/feeds'
import type { SourceReading } from './freshness'
import type { GoogleCalendarConnection } from './store'

/** Calendars of one account read from Google at the same time. */
const CALENDARS_AT_ONCE = 5

type ReadCalendar = Pick<CalendarView, 'id' | 'name' | 'hidden'> &
  Partial<Pick<CalendarView, 'accessRole' | 'primary'>>

type ListEventsForCalendar = (
  id: string,
  range: Parameters<typeof listEvents>[2],
) => ReturnType<typeof listEvents>

export type CalendarReadDeps = CalendarDeps & {
  confirmRead?: Omit<AgentCalendarConfirmation, 'reauthorize'> & {
    sameTurn: () => Promise<boolean>
  }
}

async function calendarReader(
  connection: GoogleCalendarConnection,
  deps: CalendarReadDeps,
  agent?: { owner: Owner; actor: Extract<CalendarActor, { kind: 'bot' }> },
): Promise<{ calendars: ReadCalendar[]; events: ListEventsForCalendar }> {
  if (agent) {
    let current = connection
    let token = await agentAccessTokenFor(current, deps)
    const hidden = (id: string) => id === 'primary' || current.hiddenCalendarIds.includes(id)
    const confirmation = (calendarId?: string): AgentCalendarConfirmation | undefined => {
      if (!deps.confirmRead) return undefined
      const { sameTurn, ...scope } = deps.confirmRead

      if (
        scope.userId !== agent.owner.userId ||
        scope.teamId !== agent.owner.teamId ||
        scope.sessionId !== agent.actor.botId
      ) {
        return undefined
      }

      return {
        ...scope,
        reauthorize: async () => {
          if (!agentCalendarEnabled() || !(await sameTurn())) {
            throw refused(
              'google_calendar_forbidden',
              'Google does not allow this on that calendar',
            )
          }
          const latest = await account(agent.owner, connection._id.toHexString())

          if (
            latest.subject !== connection.subject ||
            latest.agent?.phase !== 'active' ||
            latest.agent.stateHash !== connection.agent?.stateHash
          ) {
            throw notFound()
          }
          await allowBot(agent.owner, agent.actor, latest, ['read'])
          current = latest
          if (calendarId !== undefined && hidden(calendarId)) throw notFound()
          token = await agentAccessTokenFor(current, deps)

          return token
        },
      }
    }
    const entries = await guarded(() => agentMcp.listCalendars(token, deps.fetch, confirmation()))
    const calendars = entries.map(({ id, summary, summaryOverride, hidden: providerHidden }) => ({
      id,
      name: summaryOverride ?? summary ?? id,
      hidden: hidden(id) || providerHidden === true,
    }))

    return {
      calendars,
      events: async (id, range) => {
        if (hidden(id)) throw notFound()

        return agentMcp.listEvents(token, id, range, deps.fetch, confirmation(id))
      },
    }
  }
  const { token, calendars } = await calendarsOfAccount(connection, deps)

  return { calendars, events: (id, range) => listEvents(token, id, range, deps.fetch) }
}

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
} & SourceReading

/**
 * The person's events in a window from every Google account they connected. A Bot sees only the
 * calendars the person did not hide from Bots, and only accounts its permissions let it read. A
 * source that fails is reported, never silently left out.
 */
export async function eventsFor(
  owner: Owner,
  window: { from: string; to: string },
  actor: CalendarActor,
  deps: CalendarReadDeps = {},
): Promise<{
  events: (CalendarEventView | FeedEventView)[]
  sources: (SourceStatus | FeedSource)[]
}> {
  const range = checkWindow(window.from, window.to)
  const events: (CalendarEventView | FeedEventView)[] = []
  const sources: (SourceStatus | FeedSource)[] = []
  const agent = actor.kind === 'bot' && agentCalendarEnabled() ? { owner, actor } : undefined
  // A Bot's own consent may ask the person to confirm a read, so those stay one at a time.
  const atOnce = agent ? 1 : CALENDARS_AT_ONCE

  for (const connection of agent || googleCalendarAvailable() ? await accountsOf(owner) : []) {
    const name = connection.label ?? connection.email

    try {
      await allowBot(owner, actor, connection, ['read'])
    } catch {
      continue
    }
    const readAt = new Date(deps.now?.() ?? Date.now()).toISOString()

    try {
      const { calendars, events: readEvents } = await calendarReader(connection, deps, agent)
      const allowed = calendars.filter((calendar) => actor.kind === 'person' || !calendar.hidden)
      const visible = allowed.slice(0, MAX_CALENDARS)
      let partial = agent !== undefined || allowed.length > visible.length
      let answered = false
      let failure: unknown

      for (let at = 0; at < visible.length; at += atOnce) {
        const limit = MAX_EVENTS - events.length
        const pages = await Promise.allSettled(
          visible.slice(at, at + atOnce).map(async (calendar) => {
            const page = await readEvents(calendar.id, { ...range, limit })

            return {
              truncated: page.truncated,
              events: page.items.map((event) => eventView(event, connection, calendar, actor)),
            }
          }),
        )

        // In the calendars' order, whichever answered first; each was read up to `limit`, so
        // together they can bring more than fits.
        for (const page of pages) {
          if (page.status === 'rejected') failure ??= page.reason
          else answered = true
          const { truncated, events: found } =
            page.status === 'fulfilled' ? page.value : { truncated: true, events: [] }

          partial ||= truncated
          events.push(...found.slice(0, MAX_EVENTS - events.length))
        }
        if (events.length >= MAX_EVENTS) {
          partial = true
          break
        }
      }
      const none = actor.kind === 'person' && failure !== undefined && !answered

      sources.push({
        kind: 'google',
        id: connection._id.toHexString(),
        name,
        status: partial ? 'partial' : 'complete',
        // With a status of partial, a reason says nothing of this account was read.
        ...(none ? { reason: readFailure(googleFailure(failure)) } : { readAt }),
      })
    } catch (error) {
      sources.push({
        kind: 'google',
        id: connection._id.toHexString(),
        name,
        status: 'unavailable',
        reason: readFailure(error),
      })
    }
  }
  const linked = await feedEvents(owner, range, {}, (feed) =>
    feedReadable(owner, actor, feed._id.toHexString()),
  )

  events.push(...linked.events)
  sources.push(...linked.sources)
  events.sort((a, b) => a.start.localeCompare(b.start))

  return { events, sources: actor.kind === 'person' ? sources : sources.map(withoutReading) }
}

/** The person's accounts and the calendars a Bot may use in them, for the Bot to choose from. */
export async function sourcesFor(owner: Owner, actor: CalendarActor, deps: CalendarReadDeps = {}) {
  const out: {
    accountId: string
    name: string
    status: 'ok' | 'unavailable'
    calendars: (Omit<ReadCalendar, 'hidden'> & { readOnly?: true })[]
  }[] = []
  const agent = actor.kind === 'bot' && agentCalendarEnabled() ? { owner, actor } : undefined

  for (const connection of agent || googleCalendarAvailable() ? await accountsOf(owner) : []) {
    try {
      await allowBot(owner, actor, connection, ['read'])
    } catch {
      continue
    }
    const name = connection.label ? `${connection.label} (${connection.email})` : connection.email

    try {
      const { calendars } = await calendarReader(connection, deps, agent)

      out.push({
        accountId: connection._id.toHexString(),
        name,
        status: 'ok',
        calendars: calendars
          .filter((calendar) => actor.kind === 'person' || !calendar.hidden)
          .map(({ id, name: calendarName, primary, accessRole }) =>
            agent
              ? { id, name: calendarName, readOnly: true }
              : { id, name: calendarName, primary, accessRole },
          ),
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

/** A linked calendar a Bot may read under its saved permissions; the person always may. */
async function feedReadable(owner: Owner, actor: CalendarActor, id: string): Promise<boolean> {
  return allowSource(owner, actor, `calendar-feed:${id}`, ['read']).then(
    () => true,
    () => false,
  )
}

/** The calendars followed by link that this actor may read: read only, by name. */
export async function linkedSourcesFor(owner: Owner, actor: CalendarActor) {
  if (!feedsAvailable()) return []
  const feeds = await listFeeds(owner)
  const readable = await Promise.all(feeds.map((feed) => feedReadable(owner, actor, feed.id)))

  return feeds
    .filter((_feed, at) => readable[at])
    .map((feed) => ({ id: feed.id, name: feed.name, readOnly: true as const }))
}
