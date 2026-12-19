// The simulated Calendly's answers to what a Bot changes (MEP-1288): book, cancel, no-show.
import { CALENDLY_API } from './api'

export function actionState() {
  return {
    booked: [] as { event: string; body: unknown }[],
    canceled: new Set<string>(),
    noShows: new Map<string, string>(),
    limit: { bookingsLeft: Number.POSITIVE_INFINITY, endlessInvitees: false },
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

type Request = {
  path: string
  method: string
  body: unknown
  slug: string
  respond: (scope: string, make: () => Response) => Promise<Response>
  next: () => number
}

/** The answer to one of the action calls, or null when the call is something else. */
export function actionResponse(
  { path, method, body, slug, respond, next }: Request,
  { booked, canceled, noShows, limit }: ReturnType<typeof actionState>,
): Promise<Response> | null {
  if (/^\/scheduled_events\/[^/]+\/cancellation$/u.test(path) && method === 'POST') {
    return respond('scheduled_events:write', () => {
      canceled.add(path.split('/')[2]!)

      return json(201, {
        resource: { canceler_type: 'host', reason: (body as { reason: string }).reason },
      })
    })
  }
  if (path === '/invitees' && method === 'POST') {
    return respond('scheduled_events:write', () => {
      if (limit.bookingsLeft <= 0) return json(429, { title: 'Too Many Requests' })
      limit.bookingsLeft -= 1
      const n = next()
      const id = `B${String(n)}-${slug}`

      booked.push({ event: id, body })

      return json(201, {
        resource: {
          uri: `${CALENDLY_API}/scheduled_events/${id}/invitees/I${String(n)}`,
          event: `${CALENDLY_API}/scheduled_events/${id}`,
          cancel_url: `https://calendly.com/cancellations/I${String(n)}`,
          reschedule_url: `https://calendly.com/reschedulings/I${String(n)}`,
        },
      })
    })
  }
  if (path === '/invitee_no_shows' && method === 'POST') {
    return respond('scheduled_events:write', () => {
      const uri = `${CALENDLY_API}/invitee_no_shows/N${String(next())}`

      noShows.set((body as { invitee: string }).invitee, uri)

      return json(201, { resource: { uri, invitee: (body as { invitee: string }).invitee } })
    })
  }
  if (/^\/invitee_no_shows\/[^/]+$/u.test(path) && method === 'DELETE') {
    return respond('scheduled_events:write', () => {
      for (const [invitee, uri] of noShows) if (uri.endsWith(path)) noShows.delete(invitee)

      return new Response(null, { status: 204 })
    })
  }

  return null
}
