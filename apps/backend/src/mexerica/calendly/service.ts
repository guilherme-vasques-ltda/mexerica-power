// What the app and the Bots read and do on the person's Calendly accounts, through one service:
// each call opens the account's key on the server, checks the Bot's permission on that account and
// keeps to the person's own Calendly user, even when the key could see a whole organization.
import { AppError } from '@/lib/errors'

import {
  allows,
  calendlyId,
  checkWindow,
  MAX_TIMES_DAYS,
  MAX_WINDOW_DAYS,
  usableAccount,
  withKey,
} from './access'
import { calendlyCall, calendlyList, idOf, uriOf } from './api'
import { accountsOf } from './connections'

import type { CalendlyActor } from './access'
import type {
  CalendlyAvailableTime,
  CalendlyEventType,
  CalendlyFetch,
  CalendlyInvitee,
  CalendlyScheduledEvent,
} from './api'
import type { CalendlyDeps, Owner } from './connections'
import type { CalendlyConnection } from './store'

export type CalendlyEventView = {
  id: string
  source: 'calendly'
  accountId: string
  accountName: string
  name: string
  status: 'active' | 'canceled'
  start: string
  end: string
  location: string | null
  joinUrl: string | null
  invitees: { active: number; total: number; limit: number }
  eventTypeId: string | null
}

export const eventView = (
  row: CalendlyConnection,
  event: CalendlyScheduledEvent,
): CalendlyEventView => ({
  id: idOf(event.uri, 'scheduled_events') ?? '',
  source: 'calendly',
  accountId: row._id.toHexString(),
  accountName: row.name,
  name: event.name ?? '',
  status: event.status === 'canceled' ? 'canceled' : 'active',
  start: event.start_time,
  end: event.end_time,
  location: event.location?.location ?? null,
  joinUrl: event.location?.join_url ?? null,
  invitees: {
    active: event.invitees_counter?.active ?? 0,
    total: event.invitees_counter?.total ?? 0,
    limit: event.invitees_counter?.limit ?? 0,
  },
  eventTypeId: idOf(event.event_type, 'event_types'),
})

export type CalendlySourceStatus = {
  kind: 'calendly'
  id: string
  name: string
  status: 'complete' | 'partial' | 'unavailable'
}

/**
 * The person's own Calendly meetings in a window, from every account this actor may read. An
 * account that fails is reported, never silently left out.
 */
export async function eventsFor(
  owner: Owner,
  window: { from: string; to: string; status?: 'active' | 'canceled' },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ events: CalendlyEventView[]; sources: CalendlySourceStatus[] }> {
  const range = checkWindow(window.from, window.to, MAX_WINDOW_DAYS)
  const events: CalendlyEventView[] = []
  const sources: CalendlySourceStatus[] = []

  for (const row of await accountsOf(owner)) {
    if (!allows(row, actor, ['read'])) continue
    const source = { kind: 'calendly' as const, id: row._id.toHexString(), name: row.name }

    try {
      const page = await withKey(row, (token) =>
        calendlyList<CalendlyScheduledEvent>(
          token,
          '/scheduled_events',
          {
            user: row.calendlyUser,
            min_start_time: range.from,
            max_start_time: range.to,
            sort: 'start_time:asc',
            count: 100,
            status: window.status,
          },
          deps.fetch,
        ),
      )

      events.push(...page.items.map((event) => eventView(row, event)).filter((event) => event.id))
      sources.push({ ...source, status: page.more ? 'partial' : 'complete' })
    } catch {
      sources.push({ ...source, status: 'unavailable' })
    }
  }
  events.sort((a, b) => a.start.localeCompare(b.start))

  return { events, sources }
}

/** One meeting of the account's own user; another person's meeting in the organization is not. */
export async function ownEvent(
  row: CalendlyConnection,
  token: string,
  id: string,
  fetchImpl?: CalendlyFetch,
) {
  const json = (await calendlyCall(token, 'GET', `/scheduled_events/${calendlyId(id)}`, {
    fetch: fetchImpl,
  })) as { resource?: CalendlyScheduledEvent & { event_memberships?: { user?: string }[] } } | null
  const event = json?.resource

  if (!event || !(event.event_memberships ?? []).some((each) => each.user === row.calendlyUser)) {
    throw new AppError(404, 'calendly_item_not_found', 'This was not found in Calendly')
  }

  return event
}

export type CalendlyInviteeView = {
  id: string
  name: string
  email: string
  status: 'active' | 'canceled'
  timezone: string | null
  rescheduleUrl: string | null
  cancelUrl: string | null
  rescheduled: boolean
  noShow: boolean
  answers: { question: string; answer: string }[]
}

export const inviteeView = (invitee: CalendlyInvitee): CalendlyInviteeView => ({
  id: invitee.uri.split('/').pop() ?? '',
  name: invitee.name ?? '',
  email: invitee.email ?? '',
  status: invitee.status === 'canceled' ? 'canceled' : 'active',
  timezone: invitee.timezone ?? null,
  rescheduleUrl: invitee.reschedule_url ?? null,
  cancelUrl: invitee.cancel_url ?? null,
  rescheduled: invitee.rescheduled === true,
  noShow: Boolean(invitee.no_show),
  answers: (invitee.questions_and_answers ?? []).slice(0, 20).map(({ question, answer }) => ({
    question: (question ?? '').slice(0, 500),
    answer: (answer ?? '').slice(0, 2000),
  })),
})

/** One meeting with its guests, read now and never stored. */
export async function meetingFor(
  owner: Owner,
  input: { accountId: string; eventId: string },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ event: CalendlyEventView; invitees: CalendlyInviteeView[] }> {
  const row = await usableAccount(owner, input.accountId, actor, ['read'])

  return withKey(row, async (token) => {
    const event = await ownEvent(row, token, input.eventId, deps.fetch)
    const { items } = await calendlyList<CalendlyInvitee>(
      token,
      `/scheduled_events/${calendlyId(input.eventId)}/invitees`,
      { count: 100 },
      deps.fetch,
    )

    return { event: eventView(row, event), invitees: items.map(inviteeView) }
  })
}

export type { CalendlyActor } from './access'
export { allows } from './access'
