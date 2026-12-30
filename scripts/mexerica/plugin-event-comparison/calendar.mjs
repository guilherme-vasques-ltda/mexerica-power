// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { eventRecord, ProviderError, readPages } from './pages.mjs'

async function fetchCalendar(source, calendarId, syncToken) {
  const { items, last } = await readPages(
    (pageToken) =>
      source.events({ calendarId, syncToken, pageToken, singleEvents: true, showDeleted: true }),
    'items',
  )

  if (!last.nextSyncToken) throw new Error('Calendar response is missing its final sync token')

  return { changes: new Map(items.map((event) => [event.id, event])), cursor: last.nextSyncToken }
}

async function calendarChanges(source, calendarId, checkpoint) {
  try {
    return { ...(await fetchCalendar(source, calendarId, checkpoint?.cursor)), recovered: false }
  } catch (error) {
    if (!checkpoint || !(error instanceof ProviderError) || error.status !== 410) throw error
    const snapshot = await fetchCalendar(source, calendarId)

    for (const id of checkpoint.items.keys()) {
      if (!snapshot.changes.has(id)) snapshot.changes.set(id, { id, status: 'cancelled' })
    }

    return { ...snapshot, recovered: true }
  }
}

const changesKind = (next, before) => {
  if (next.status === 'cancelled') return before ? 'event_canceled' : undefined
  if (!before) return 'event_created'
  if (next.etag !== before.etag) return 'event_updated'
}

function checkCalendar(checkpoint, account, calendarId) {
  if (checkpoint && (checkpoint.account !== account || checkpoint.calendarId !== calendarId))
    throw new Error('Calendar checkpoint account or calendar differs')
}

export async function pollCalendar(source, { account, calendarId, observedAt, checkpoint }) {
  checkCalendar(checkpoint, account, calendarId)
  const { changes, cursor, recovered } = await calendarChanges(source, calendarId, checkpoint)
  const items = new Map(checkpoint?.items)
  const events = []

  for (const [id, event] of changes) {
    const change = changesKind(event, items.get(id))

    if (event.status === 'cancelled') items.delete(id)
    else items.set(id, event)
    if (!checkpoint || !change) continue
    events.push(
      eventRecord({
        kind: `google-calendar.${change}`,
        account,
        scope: calendarId,
        id,
        observedAt,
        deliveryId: JSON.stringify([change, id, event.etag ?? event.status, cursor]),
      }),
    )
  }

  return {
    checkpoint: { account, calendarId, cursor, items, reminded: new Set(checkpoint?.reminded) },
    events,
    recovered,
  }
}

export function calendarReminders(checkpoint, { account, calendarId, now, minutesBeforeStart }) {
  checkCalendar(checkpoint, account, calendarId)
  const reminded = new Set(checkpoint.reminded)
  const events = []

  for (const [id, event] of checkpoint.items) {
    const startsAt = Date.parse(event.start?.dateTime)
    const deliveryId = JSON.stringify([calendarId, id, minutesBeforeStart])

    if (!(now < startsAt && now >= startsAt - minutesBeforeStart * 60_000)) continue
    if (reminded.has(deliveryId)) continue
    reminded.add(deliveryId)
    events.push(
      eventRecord({
        kind: 'google-calendar.event_starting_soon',
        account,
        scope: calendarId,
        id,
        observedAt: now,
        deliveryId,
      }),
    )
  }

  return { checkpoint: { ...checkpoint, reminded }, events }
}
