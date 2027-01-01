// The one door to Linear's GraphQL API: a fixed host, the token only in the Authorization header,
// no redirects, and the fetch injectable so tests never touch the network. A personal key goes raw
// (Linear API keys carry no "Bearer"); an OAuth grant goes as a bearer token.
import { LINEAR_GRAPHQL_URL, linearFetch } from '@/lib/byos/linear-http'

export type LinearFetch = (url: string, init: RequestInit) => Promise<Response>

export const LINEAR_API = LINEAR_GRAPHQL_URL

export const defaultFetch: LinearFetch = (url, init) => linearFetch(url, init)

/** Linear refused or did not answer. The message never repeats the token. */
export class LinearApiError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: number | null = null,
    readonly planLimit = false,
    readonly alreadyExists = false,
    readonly notFound = false,
    /** Set when Linear turned the request down: its message for people, or empty. */
    readonly refusal: string | null = null,
  ) {
    super(planLimit ? 'Linear plan limit reached' : `Linear answered ${String(status)}`)
    this.name = 'LinearApiError'
  }
}

export type LinearAuth = { kind: 'key' | 'oauth'; token: string }

function retryAfterSeconds(header: string | null): number | null {
  if (!header) return null
  const seconds = Number(header.trim())

  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds)
  const at = Date.parse(header)

  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : null
}

const authorization = (auth: LinearAuth) =>
  auth.kind === 'key' ? auth.token : `Bearer ${auth.token}`

export async function linearQuery<T>(
  auth: LinearAuth,
  query: string,
  variables?: Record<string, unknown>,
  options: { fetch?: LinearFetch } = {},
): Promise<T> {
  let res: Response

  try {
    res = await (options.fetch ?? defaultFetch)(LINEAR_API, {
      method: 'POST',
      headers: {
        Authorization: authorization(auth),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables: variables ?? {} }),
      redirect: 'manual',
    })
  } catch (error) {
    if (error instanceof LinearApiError) throw error
    throw new LinearApiError(502)
  }
  const payload = (await res.json().catch(() => null)) as {
    data?: T
    errors?: { extensions?: { code?: string; userPresentableMessage?: string } }[]
  } | null
  const errors = Array.isArray(payload?.errors) ? payload.errors : []

  if (!res.ok && !(res.status === 400 && errors.length > 0)) {
    throw new LinearApiError(
      res.status,
      res.status === 429 ? retryAfterSeconds(res.headers.get('retry-after')) : null,
    )
  }
  if (errors.length > 0) {
    const message = JSON.stringify(errors).toLowerCase()
    const planLimit =
      /plan|limit|upgrade|paid|seat|quota/u.test(message) && !/rate.?limit/u.test(message)
    const alreadyExists = /already exists|already been taken|conflict on insert|duplicate/u.test(
      message,
    )
    const notFound = /not found|does not exist|could not find/u.test(message)

    const limited = errors.some((each) => each.extensions?.code === 'RATELIMITED')
    const refusal = limited ? null : (errors[0]?.extensions?.userPresentableMessage ?? '')

    throw new LinearApiError(limited ? 429 : 400, null, planLimit, alreadyExists, notFound, refusal)
  }
  if (payload?.data == null) throw new LinearApiError(502)

  return payload.data
}

export type LinearViewer = { id: string; name: string | null }

export type LinearOrganization = { id: string; name: string; urlKey: string | null }

export type LinearViewerInfo = {
  viewer: LinearViewer
  organization: LinearOrganization
}

const VIEWER_QUERY = 'query { viewer { id name } organization { id name urlKey } }'

/** Who the token belongs to and which organization it reaches, as Linear confirms it. */
export async function fetchViewer(
  auth: LinearAuth,
  fetchImpl?: LinearFetch,
): Promise<LinearViewerInfo> {
  const data = await linearQuery<{
    viewer: LinearViewer | null
    organization: LinearOrganization | null
  }>(auth, VIEWER_QUERY, undefined, { fetch: fetchImpl })

  if (!data.viewer?.id || !data.organization?.id || !data.organization.name) {
    throw new LinearApiError(502)
  }

  return { viewer: data.viewer, organization: data.organization }
}
