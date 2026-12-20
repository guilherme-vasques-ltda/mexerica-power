// The person's event types and what is booked through them: open times and single-use links. Only
// the account's own event types are reached, never another person's in the organization.
import { AppError } from '@/lib/errors'

import { allows, calendlyId, checkWindow, MAX_TIMES_DAYS, usableAccount, withKey } from './access'
import { calendlyCall, calendlyList, idOf, uriOf } from './api'
import { accountsOf } from './connections'

import type { CalendlyActor } from './access'
import type { CalendlyAvailableTime, CalendlyEventType, CalendlyFetch } from './api'
import type { CalendlyDeps, Owner } from './connections'
import type { CalendlyConnection } from './store'

export type CalendlyEventTypeView = {
  id: string
  accountId: string
  name: string
  duration: number
  schedulingUrl: string
  kind: string | null
  secret: boolean
}

/** The account's own active event types with their public booking links. */
export async function eventTypesFor(
  owner: Owner,
  input: { accountId?: string },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ accountId: string; accountName: string; eventTypes: CalendlyEventTypeView[] }[]> {
  const rows = input.accountId
    ? [await usableAccount(owner, input.accountId, actor, ['read'])]
    : (await accountsOf(owner)).filter(
        (row) => row.status === 'active' && allows(row, actor, ['read']),
      )
  const out = []

  for (const row of rows) {
    const { items } = await withKey(row, (token) =>
      calendlyList<CalendlyEventType>(
        token,
        '/event_types',
        { user: row.calendlyUser, active: 'true', count: 100 },
        deps.fetch,
      ),
    )

    out.push({
      accountId: row._id.toHexString(),
      accountName: row.name,
      eventTypes: items.flatMap((type) => {
        const id = idOf(type.uri, 'event_types')

        return id
          ? [
              {
                id,
                accountId: row._id.toHexString(),
                name: type.name ?? '',
                duration: type.duration,
                schedulingUrl: type.scheduling_url,
                kind: type.kind ?? null,
                secret: type.secret === true,
              },
            ]
          : []
      }),
    })
  }

  return out
}

/** An event type of the account's own user, never another person's of the organization. */
export async function ownEventType(
  row: CalendlyConnection,
  token: string,
  id: string,
  fetchImpl?: CalendlyFetch,
) {
  const json = (await calendlyCall(token, 'GET', `/event_types/${calendlyId(id)}`, {
    fetch: fetchImpl,
  })) as { resource?: CalendlyEventType & { profile?: { owner?: string } } } | null
  const type = json?.resource

  if (!type || type.profile?.owner !== row.calendlyUser) {
    throw new AppError(404, 'calendly_item_not_found', 'This was not found in Calendly')
  }

  return type
}

/** Times open for booking on one event type, at most 31 days ahead per ask. */
export async function availableTimesFor(
  owner: Owner,
  input: { accountId: string; eventTypeId: string; from: string; to: string },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ times: { start: string; schedulingUrl: string }[] }> {
  const range = checkWindow(input.from, input.to, MAX_TIMES_DAYS)
  const row = await usableAccount(owner, input.accountId, actor, ['read'])

  return withKey(row, async (token) => {
    const type = await ownEventType(row, token, input.eventTypeId, deps.fetch)
    const json = (await calendlyCall(token, 'GET', '/event_type_available_times', {
      query: { event_type: type.uri, start_time: range.from, end_time: range.to },
      fetch: deps.fetch,
    })) as { collection?: CalendlyAvailableTime[] } | null

    return {
      times: (json?.collection ?? [])
        .filter((time) => time.status === 'available')
        .slice(0, 500)
        .map((time) => ({ start: time.start_time, schedulingUrl: time.scheduling_url })),
    }
  })
}

/** A booking link that works for one booking and expires in 90 days if unused. */
export async function createSingleUseLink(
  owner: Owner,
  input: { accountId: string; eventTypeId: string },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ bookingUrl: string; eventTypeName: string }> {
  const row = await usableAccount(owner, input.accountId, actor, ['create'])

  return withKey(row, async (token) => {
    const type = await ownEventType(row, token, input.eventTypeId, deps.fetch)
    const json = (await calendlyCall(token, 'POST', '/scheduling_links', {
      body: {
        max_event_count: 1,
        owner: uriOf('event_types', calendlyId(input.eventTypeId)),
        owner_type: 'EventType',
      },
      fetch: deps.fetch,
    })) as { resource?: { booking_url?: string } } | null
    const bookingUrl = json?.resource?.booking_url

    if (typeof bookingUrl !== 'string' || !bookingUrl.startsWith('https://')) {
      throw new AppError(502, 'calendly_failed', 'Calendly did not answer')
    }

    return { bookingUrl, eventTypeName: type.name ?? '' }
  })
}
