// The one HTTP door to Calendly's API: a fixed host, the person's key only in the header, a
// timeout, no redirects. Every call takes the fetch to use, so tests run against a simulated one.
export type CalendlyFetch = (url: string, init: RequestInit) => Promise<Response>

export const CALENDLY_API = 'https://api.calendly.com'
const TIMEOUT_MS = 15_000
const MAX_PAGES = 3

export const defaultFetch: CalendlyFetch = (url, init) => fetch(url, init)

/** Calendly refused or did not answer. `requiredScopes` names what a 403 for scope lacked. */
export class CalendlyApiError extends Error {
  constructor(
    readonly status: number,
    readonly requiredScopes: string[] = [],
  ) {
    super(`Calendly answered ${String(status)}`)
    this.name = 'CalendlyApiError'
  }
}

/** A Calendly id inside a URL path: letters, digits and dashes only. */
const ID = /^[A-Za-z0-9-]{1,64}$/u

export const isCalendlyId = (value: string) => ID.test(value)

/** The id at the end of one of Calendly's resource URIs; null when it is not one of theirs. */
export function idOf(uri: string | null | undefined, kind: string): string | null {
  const prefix = `${CALENDLY_API}/${kind}/`

  if (!uri?.startsWith(prefix)) return null
  const id = uri.slice(prefix.length)

  return isCalendlyId(id) ? id : null
}

export const uriOf = (kind: string, id: string) => `${CALENDLY_API}/${kind}/${id}`

type Query = Record<string, string | number | undefined>

export async function calendlyCall(
  token: string,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  options: { query?: Query; body?: unknown; fetch?: CalendlyFetch } = {},
): Promise<unknown> {
  const url = new URL(path, CALENDLY_API)

  if (url.origin !== CALENDLY_API) throw new CalendlyApiError(0)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value))
  }
  let res: Response

  try {
    res = await (options.fetch ?? defaultFetch)(url.toString(), {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new CalendlyApiError(0)
  }
  if (res.status === 204) return null
  const json = (await res.json().catch(() => null)) as { required_scopes?: unknown } | null

  if (!res.ok) {
    const scopes = Array.isArray(json?.required_scopes)
      ? json.required_scopes.filter((each): each is string => typeof each === 'string').slice(0, 10)
      : []

    throw new CalendlyApiError(res.status, scopes)
  }

  return json
}

type Page<T> = { collection?: T[]; pagination?: { next_page_token?: string | null } }

/** Up to three pages of a list, newest Calendly pagination token first. */
export async function calendlyList<T>(
  token: string,
  path: string,
  query: Query,
  fetchImpl?: CalendlyFetch,
): Promise<{ items: T[]; more: boolean }> {
  const items: T[] = []
  let pageToken: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const json = (await calendlyCall(token, 'GET', path, {
      query: { ...query, page_token: pageToken },
      fetch: fetchImpl,
    })) as Page<T> | null

    items.push(...(json?.collection ?? []))
    pageToken = json?.pagination?.next_page_token ?? undefined
    if (!pageToken) return { items, more: false }
  }

  return { items, more: true }
}

export type CalendlyUser = {
  uri: string
  name?: string
  email?: string
  timezone?: string
  scheduling_url?: string
  current_organization?: string
}

export type CalendlyEventType = {
  uri: string
  name?: string
  active: boolean
  slug?: string | null
  scheduling_url: string
  duration: number
  kind?: string
  pooling_type?: string | null
  secret?: boolean
}

export type CalendlyScheduledEvent = {
  uri: string
  name?: string
  status: 'active' | 'canceled'
  start_time: string
  end_time: string
  event_type?: string
  location?: { type?: string; location?: string | null; join_url?: string | null } | null
  invitees_counter?: { total: number; active: number; limit: number }
  created_at?: string
  updated_at?: string
}

export type CalendlyInvitee = {
  uri: string
  name?: string
  email?: string
  status: 'active' | 'canceled'
  timezone?: string | null
  cancel_url?: string
  reschedule_url?: string
  rescheduled?: boolean
  no_show?: { uri: string } | null
  questions_and_answers?: { question?: string; answer?: string }[]
}

export type CalendlyAvailableTime = {
  status: string
  start_time: string
  scheduling_url: string
  invitees_remaining: number
}

export async function currentUser(token: string, fetchImpl?: CalendlyFetch) {
  return (
    (await calendlyCall(token, 'GET', '/users/me', { fetch: fetchImpl })) as {
      resource: CalendlyUser
    }
  ).resource
}

/** Whether the person is an administrator or owner of their Calendly organization; null if unknown. */
export async function organizationAdmin(
  token: string,
  user: CalendlyUser,
  fetchImpl?: CalendlyFetch,
): Promise<boolean | null> {
  if (!user.current_organization) return null
  try {
    const { items } = await calendlyList<{ role?: string }>(
      token,
      '/organization_memberships',
      { user: user.uri, organization: user.current_organization, count: 1 },
      fetchImpl,
    )

    return items.some((row) => row.role === 'admin' || row.role === 'owner')
  } catch {
    return null
  }
}
