// A simulated Google (OAuth and Calendar v3) for tests: in memory, with fictitious data only.
import { CALENDAR_EVENTS_SCOPE, codeChallenge } from './google-oauth'

import type { GoogleCalendarListEntry, GoogleEvent } from './google'
import type { GoogleFetch } from './google-http'

type Account = {
  sub: string
  email: string
  calendars: GoogleCalendarListEntry[]
  events: Map<string, GoogleEvent[]>
}

type Consent = { sub: string; clientId: string; scopes: string[] }

export function fakeGoogle() {
  const accounts = new Map<string, Account>()
  const codes = new Map<string, Consent & { challenge: string; redirectUri: string }>()
  const tokens = new Map<string, Consent>()
  const revoked: string[] = []
  const calls: {
    method: string
    url: string
    sendUpdates?: string | null
    ifMatch?: string | null
  }[] = []
  let seq = 0
  let revokeFails = false
  let grantedScopes: string[] | undefined

  const account = (sub: string, email: string) => {
    const row: Account = {
      sub,
      email,
      calendars: [
        { id: `${sub}-main`, summary: 'Agenda principal', primary: true, accessRole: 'owner' },
        { id: `${sub}-family`, summary: 'Família', accessRole: 'writer' },
        { id: `${sub}-holidays`, summary: 'Feriados', accessRole: 'reader' },
      ],
      events: new Map(),
    }

    for (const calendar of row.calendars) row.events.set(calendar.id, [])
    accounts.set(sub, row)

    return row
  }

  /** Google's consent screen: the person picks `sub` and returns with a code. */
  const approve = (authorizeUrl: string, sub: string) => {
    const url = new URL(authorizeUrl)
    const code = `code-${String(++seq)}`

    codes.set(code, {
      sub,
      clientId: url.searchParams.get('client_id') ?? '',
      redirectUri: url.searchParams.get('redirect_uri') ?? '',
      challenge: url.searchParams.get('code_challenge') ?? '',
      scopes: grantedScopes ?? (url.searchParams.get('scope') ?? '').split(' ').filter(Boolean),
    })

    return { code, state: url.searchParams.get('state') ?? '' }
  }

  const json = (status: number, body: unknown) =>
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  const error = (status: number, reason: string) =>
    json(status, { error: { errors: [{ reason }], status: reason } })

  const issue = (consent: Consent) => {
    const access = `access-${String(++seq)}`
    const refresh = `refresh-${String(++seq)}`

    tokens.set(access, consent)
    tokens.set(refresh, consent)

    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: 3600,
      scope: consent.scopes.join(' '),
    }
  }

  const fetch: GoogleFetch = async (raw, init) => {
    const url = new URL(raw)
    const method = (init.method ?? 'GET').toUpperCase()
    const headers = new Headers(init.headers)

    calls.push({
      method,
      url: `${url.origin}${url.pathname}`,
      sendUpdates: url.searchParams.get('sendUpdates'),
      ifMatch: headers.get('if-match'),
    })
    if (url.href === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(init.body as string)

      if (form.get('grant_type') === 'authorization_code') {
        const entry = codes.get(form.get('code') ?? '')

        codes.delete(form.get('code') ?? '')
        if (
          !entry ||
          form.get('client_id') !== entry.clientId ||
          form.get('redirect_uri') !== entry.redirectUri ||
          codeChallenge(form.get('code_verifier') ?? '') !== entry.challenge
        ) {
          return json(400, { error: 'invalid_grant' })
        }

        return json(200, issue(entry))
      }
      const consent = tokens.get(form.get('refresh_token') ?? '')

      if (!consent || form.get('client_id') !== consent.clientId)
        return json(400, { error: 'invalid_grant' })
      const access = `access-${String(++seq)}`

      tokens.set(access, consent)

      return json(200, {
        access_token: access,
        expires_in: 3600,
        scope: (grantedScopes ?? consent.scopes).join(' '),
      })
    }
    if (url.href === 'https://oauth2.googleapis.com/revoke') {
      if (revokeFails) return json(503, {})
      const token = new URLSearchParams(init.body as string).get('token') ?? ''

      const consent = tokens.get(token)

      if (!consent) return json(400, { error: 'invalid_token' })
      for (const [key, value] of tokens) {
        if (value.sub === consent.sub && value.clientId === consent.clientId) tokens.delete(key)
      }
      revoked.push(token)

      return json(200, {})
    }
    const consent = tokens.get((headers.get('authorization') ?? '').replace(/^Bearer /u, ''))
    const row = consent ? accounts.get(consent.sub) : undefined

    if (!row || !consent) return error(401, 'authError')
    if (url.href === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return json(200, { sub: row.sub, email: row.email })
    }
    const path = url.pathname.replace('/calendar/v3', '')

    if (path === '/users/me/calendarList') return json(200, { items: row.calendars })
    const match = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/u.exec(path)

    if (!match) return error(404, 'notFound')
    const calendarId = decodeURIComponent(match[1]!)
    const eventId = match[2] ? decodeURIComponent(match[2]) : null
    const list = row.events.get(calendarId)

    if (!list) return error(404, 'notFound')
    const calendar = row.calendars.find((item) => item.id === calendarId)!
    const writable = calendar.accessRole === 'owner' || calendar.accessRole === 'writer'

    if (method !== 'GET' && !consent.scopes.includes(CALENDAR_EVENTS_SCOPE))
      return error(403, 'forbidden')
    if (!eventId && method === 'GET') {
      const from = url.searchParams.get('timeMin') ?? ''
      const to = url.searchParams.get('timeMax') ?? ''

      return json(200, {
        items: list.filter((event) => {
          const start = event.start?.dateTime ?? event.start?.date ?? ''

          return start < to && start >= (start.length === 10 ? from.slice(0, 10) : from)
        }),
      })
    }
    if (!eventId && method === 'POST') {
      if (!writable) return error(403, 'forbidden')
      const body = JSON.parse(init.body as string) as Partial<GoogleEvent>

      if (body.id !== undefined && !/^[a-v0-9]{5,1024}$/u.test(body.id))
        return error(400, 'invalid')
      // Google keeps a deleted event's id taken too.
      if (list.some((event) => event.id === body.id)) return error(409, 'duplicate')
      const event: GoogleEvent = {
        ...body,
        id: body.id ?? `evt${String(++seq)}`,
        etag: `"${String(seq)}"`,
        organizer: { email: row.email, self: true },
        status: 'confirmed',
      }

      list.push(event)

      return json(200, event)
    }
    const index = list.findIndex((event) => event.id === eventId)

    if (index < 0) return error(404, 'notFound')
    const current = list[index]!

    if (method === 'GET') return json(200, current)
    if (!writable) return error(403, 'forbidden')
    const ifMatch = headers.get('if-match')

    if (ifMatch && ifMatch !== current.etag) return error(412, 'conditionNotMet')
    if (method === 'PATCH') {
      const next = {
        ...current,
        ...(JSON.parse(init.body as string) as object),
        etag: `"${String(++seq)}"`,
      }

      list[index] = next

      return json(200, next)
    }
    if (method === 'DELETE') {
      list[index] = { ...current, status: 'cancelled' }

      return json(204, null)
    }

    return error(405, 'notAllowed')
  }

  return {
    fetch,
    account,
    approve,
    revoked,
    calls,
    accounts,
    setRevokeFails: (fails: boolean) => {
      revokeFails = fails
    },
    grantScopes: (scopes?: string[]) => {
      grantedScopes = scopes
    },
    addEvent: (
      sub: string,
      calendarId: string,
      event: Omit<GoogleEvent, 'id' | 'etag'> & { id?: string },
    ) => {
      const full = {
        etag: `"${String(++seq)}"`,
        ...event,
        id: event.id ?? `evt${String(++seq)}`,
      } as GoogleEvent

      accounts.get(sub)!.events.get(calendarId)!.push(full)

      return full
    },
  }
}
